"use strict";

const http = require("http");
const net = require("net");
const crypto = require("crypto");

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/**
 * 从本地 Chrome DevTools Protocol 端口获取当前调试目标列表
 */
let blocked = false;
function blockConnections() { blocked = true; }
async function fetchTargets(port, timeoutMs = 1500) {
  if (blocked || !Number.isInteger(port) || port<1024 || port>65535) throw Error("连接已禁用");
  await require("./client-safety").verifyPort(port);
  if (blocked) throw Error("连接已禁用");
  return readTargets(port,timeoutMs);
}
function readTargets(port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        hostname: "127.0.0.1",
        port: Number(port),
        path: "/json/list",
        timeout: timeoutMs
      },
      (res) => {
        let raw = "";
        res.on("error", reject);
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          if (raw.length + chunk.length > 2097152) {
            res.destroy(new Error("CDP target list too large"));
            return;
          }
          raw += chunk;
        });
        res.on("end", () => {
          if (res.statusCode !== 200) {
            reject(new Error(`CDP /json/list returned HTTP ${res.statusCode}`));
            return;
          }
          try {
            const parsed = JSON.parse(raw);
            resolve(Array.isArray(parsed) ? parsed.filter(target => {
              try {
                const endpoint = new URL(target.webSocketDebuggerUrl);
                return isLocalEndpoint(endpoint) && Number(endpoint.port) === Number(port)
                  && /^\/devtools\/page\/[a-zA-Z0-9_-]+$/.test(endpoint.pathname);
              } catch { return false; }
            }) : []);
          } catch (err) {
            reject(new Error(`Invalid JSON from CDP: ${err.message}`));
          }
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("CDP /json/list request timed out"));
    });
    req.on("error", (err) => {
      reject(err);
    });
  });
}

function isLocalEndpoint(endpoint) {
  return endpoint.protocol === "ws:" && ["127.0.0.1", "localhost"].includes(endpoint.hostname)
    && !endpoint.username && !endpoint.password && !endpoint.hash && !endpoint.search;
}

function isEligiblePageTarget(target) {
  if (!target || target.type !== "page" || !target.webSocketDebuggerUrl) {
    return false;
  }
  const url = String(target.url || "");
  if (
    url.startsWith("devtools://") ||
    url.startsWith("chrome-devtools://") ||
    url.startsWith("chrome-extension://")
  ) {
    return false;
  }
  return true;
}

/**
 * 编码客户端发往服务端的 RFC 6455 WebSocket 帧（必须带 4 字节随机掩码）
 */
function encodeWsFrame(payloadText, opcode = 0x1) {
  const payload = Buffer.isBuffer(payloadText)
    ? payloadText
    : Buffer.from(String(payloadText), "utf8");
  const len = payload.length;
  const maskKey = crypto.randomBytes(4);

  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payload[i] ^ maskKey[i & 3];
  }

  return Buffer.concat([header, maskKey, masked]);
}

/**
 * 轻量零依赖 WebSocket CDP 会话客户端
 */
class CdpSession {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;

    socket.on("data", (chunk) => this._onData(chunk));
    socket.on("close", () => this._cleanup(new Error("CDP WebSocket closed")));
    socket.on("error", (err) => this._cleanup(err));
  }

  static connect(wsUrl, timeoutMs = 4000) {
    return new Promise((resolve, reject) => {
      let parsed;
      try {
        parsed = new URL(wsUrl);
      } catch (err) {
        reject(new Error(`Invalid WebSocket URL: ${wsUrl}`));
        return;
      }

      if (!isLocalEndpoint(parsed)) return reject(new Error("Only local CDP endpoints are allowed"));
      const host = "127.0.0.1";
      const port = Number(parsed.port || 80);
      const path = `${parsed.pathname || "/"}${parsed.search || ""}`;
      const wsKey = crypto.randomBytes(16).toString("base64");
      const expectedAccept = crypto
        .createHash("sha1")
        .update(wsKey + WS_GUID)
        .digest("base64");

      const socket = net.createConnection({ host, port });
      let settled = false;
      let handshakeBuf = Buffer.alloc(0);

      const cleanupHandshake = () => {
        clearTimeout(timer);
        socket.removeListener("error", onHandshakeError);
        socket.removeListener("close", onHandshakeClose);
        socket.removeListener("end", onHandshakeClose);
        socket.removeListener("data", onHandshakeData);
      };

      const failHandshake = (err) => {
        if (settled) return;
        settled = true;
        cleanupHandshake();
        socket.destroy();
        reject(err);
      };

      const timer = setTimeout(() => {
        failHandshake(new Error(`CDP WebSocket connect timeout (${wsUrl})`));
      }, timeoutMs);

      const onHandshakeError = (err) => {
        failHandshake(err);
      };

      const onHandshakeClose = () => {
        failHandshake(new Error(`CDP WebSocket closed during handshake (${wsUrl})`));
      };

      socket.on("error", onHandshakeError);
      socket.on("close", onHandshakeClose);
      socket.on("end", onHandshakeClose);

      socket.on("connect", () => {
        const reqLines = [
          `GET ${path} HTTP/1.1`,
          `Host: ${host}:${port}`,
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Key: ${wsKey}`,
          "Sec-WebSocket-Version: 13",
          "\r\n"
        ];
        socket.write(reqLines.join("\r\n"));
      });

      const onHandshakeData = (chunk) => {
        handshakeBuf = Buffer.concat([handshakeBuf, chunk]);
        const sepIdx = handshakeBuf.indexOf("\r\n\r\n");
        if (sepIdx === -1) return;

        const headerText = handshakeBuf.slice(0, sepIdx).toString("utf8");
        const remainder = handshakeBuf.slice(sepIdx + 4);
        const lines = headerText.split("\r\n");
        const statusLine = lines[0] || "";

        if (!statusLine.includes("101")) {
          failHandshake(new Error(`WebSocket upgrade failed: ${statusLine}`));
          return;
        }

        const acceptLine = lines.find((line) =>
          line.toLowerCase().startsWith("sec-websocket-accept:")
        );
        const actualAccept = acceptLine ? acceptLine.split(":")[1].trim() : "";
        if (actualAccept !== expectedAccept) {
          failHandshake(new Error("WebSocket handshake Sec-WebSocket-Accept mismatch"));
          return;
        }

        settled = true;
        cleanupHandshake();
        const session = new CdpSession(socket);
        if (remainder.length > 0) {
          session._onData(remainder);
        }
        resolve(session);
      };

      socket.on("data", onHandshakeData);
    });
  }

  _onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        payloadLen = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + payloadLen) return;

      let payload = this.buffer.slice(
        offset + maskLen,
        offset + maskLen + payloadLen
      );
      if (masked) {
        const maskKey = this.buffer.slice(offset, offset + 4);
        const unmasked = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          unmasked[i] = payload[i] ^ maskKey[i & 3];
        }
        payload = unmasked;
      }

      this.buffer = this.buffer.slice(offset + maskLen + payloadLen);

      if (opcode === 0x8) {
        this.close();
        return;
      }
      if (opcode === 0x9) {
        // 响应服务器 Ping
        if (!this.closed) {
          this.socket.write(encodeWsFrame(payload, 0xA));
        }
        continue;
      }
      if (opcode === 0xA) {
        continue;
      }

      if (opcode === 0x1 || opcode === 0x0) {
        this.fragments.push(payload);
        if (fin) {
          const text = Buffer.concat(this.fragments).toString("utf8");
          this.fragments = [];
          this._handleMessage(text);
        }
      }
    }
  }

  _handleMessage(rawText) {
    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch (_err) {
      return;
    }
    if (msg.id && this.pending.has(msg.id)) {
      const entry = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) {
        entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      } else {
        entry.resolve(msg.result);
      }
    }
  }

  send(method, params = {}, timeoutMs = 5000) {
    if (this.closed) {
      return Promise.reject(new Error("CDP session already closed"));
    }
    const id = this.nextId++;
    const payload = JSON.stringify({ id, method, params });

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP command timed out: ${method}`));
        }
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      this.socket.write(encodeWsFrame(payload, 0x1));
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.socket.write(encodeWsFrame(Buffer.alloc(0), 0x8));
      this.socket.end();
    } catch (_err) {
      this.socket.destroy();
    }
    this._cleanup(new Error("CDP session closed"));
  }

  _cleanup(err) {
    this.closed = true;
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  }
}

async function setBypassCSPOnPort(port, enabled) {
  const targets = (await fetchTargets(port)).filter(isEligiblePageTarget);
  const results = [];

  for (const target of targets) {
    let session = null;
    try {
      session = await CdpSession.connect(target.webSocketDebuggerUrl);
      await session.send("Page.enable");
      await session.send("Page.setBypassCSP", { enabled: Boolean(enabled) });
      results.push({ targetId: target.id, ok: true });
    } catch (err) {
      results.push({ targetId: target.id, ok: false, error: err.message });
    } finally {
      if (session) session.close();
    }
  }

  return results;
}

/**
 * 向指定 CDP 端口所有符合条件的页面目标注入脚本（同时注册新文档持久化注入）
 */
async function injectScriptOnPort(port, expression, registeredScripts = new Map()) {
  const targets = await fetchTargets(port);
  const eligible = targets.filter(isEligiblePageTarget);
  const results = [];

  for (const target of eligible) {
    let session = null;
    try {
      session = await CdpSession.connect(target.webSocketDebuggerUrl);
      await session.send("Page.enable");
      await session.send("Runtime.enable");

      // 若此前注册过旧的 onNewDocument 脚本，先尝试清理以免重复叠层
      const prevId = registeredScripts.get(target.id);
      if (prevId) {
        await session
          .send("Page.removeScriptToEvaluateOnNewDocument", { identifier: prevId })
          .catch(() => {});
      }

      const added = await session.send("Page.addScriptToEvaluateOnNewDocument", {
        source: expression
      });
      if (added && added.identifier) {
        registeredScripts.set(target.id, added.identifier);
      }

      const evalRes = await session.send("Runtime.evaluate", {
        expression,
        returnByValue: true
      });

      results.push({
        targetId: target.id,
        title: target.title || "",
        url: target.url || "",
        ok: !(evalRes && evalRes.exceptionDetails),
        value: evalRes && evalRes.result ? evalRes.result.value : null
      });
    } catch (err) {
      results.push({
        targetId: target.id,
        title: target.title || "",
        url: target.url || "",
        ok: false,
        error: err.message
      });
    } finally {
      if (session) session.close();
    }
  }

  return results;
}

/**
 * 在指定 CDP 端口所有页面目标执行一次性 JS 表达式（用于卸载皮肤等操作）
 */
async function evaluateOnPort(port, expression, scriptsToRemove = null, awaitPromise = false) {
  const targets = await fetchTargets(port);
  const eligible = targets.filter(isEligiblePageTarget);
  const results = [];

  for (const target of eligible) {
    let session = null;
    try {
      session = await CdpSession.connect(target.webSocketDebuggerUrl);
      const scriptId = scriptsToRemove?.get(target.id);
      if (scriptId) {
        await session.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: scriptId })
          .catch(() => {});
        scriptsToRemove.delete(target.id);
      }
      await session.send("Runtime.enable");
      const evalRes = await session.send("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise
      });
      results.push({
        targetId: target.id,
        ok: !(evalRes && evalRes.exceptionDetails),
        value: evalRes && evalRes.result ? evalRes.result.value : null
      });
    } catch (err) {
      results.push({
        targetId: target.id,
        ok: false,
        error: err.message
      });
    } finally {
      if (session) session.close();
    }
  }

  return results;
}

module.exports = {
  blockConnections,
  fetchTargets,
  isEligiblePageTarget,
  encodeWsFrame,
  CdpSession,
  setBypassCSPOnPort,
  injectScriptOnPort,
  evaluateOnPort
};
