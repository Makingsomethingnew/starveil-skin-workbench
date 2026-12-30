"use strict";

/**
 * 自动化集成测试：验证零依赖 RFC 6455 CDP WebSocket 客户端与 MOSS 皮肤注入脚本
 * 不依赖外部网络或已安装的 Codex 客户端，可在本地起一个模拟 CDP 调试服务端进行真实握手与脚本执行校验。
 */
const assert = require("assert");
const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const { fetchTargets, injectScriptOnPort, evaluateOnPort } = require("../electron/cdp-client");
const { buildInjectionScript, buildCleanupScript } = require("../skin/codex-moss-inject");

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function encodeServerFrame(text) {
  const buf = Buffer.from(text, "utf8");
  if (buf.length < 126) {
    return Buffer.concat([Buffer.from([0x81, buf.length]), buf]);
  }
  const header = Buffer.alloc(4);
  header[0] = 0x81;
  header[1] = 126;
  header.writeUInt16BE(buf.length, 2);
  return Buffer.concat([header, buf]);
}

function decodeClientFrames(buffer) {
  const messages = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const opcode = buffer[offset] & 0x0f;
    const masked = (buffer[offset + 1] & 0x80) !== 0;
    let len = buffer[offset + 1] & 0x7f;
    let pos = offset + 2;

    if (len === 126) {
      if (pos + 2 > buffer.length) break;
      len = buffer.readUInt16BE(pos);
      pos += 2;
    } else if (len === 127) {
      if (pos + 8 > buffer.length) break;
      len = Number(buffer.readBigUInt64BE(pos));
      pos += 8;
    }

    const maskLen = masked ? 4 : 0;
    if (pos + maskLen + len > buffer.length) break;

    let payload = buffer.slice(pos + maskLen, pos + maskLen + len);
    if (masked) {
      const mask = buffer.slice(pos, pos + 4);
      const out = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) {
        out[i] = payload[i] ^ mask[i & 3];
      }
      payload = out;
    }

    messages.push({ opcode, text: payload.toString("utf8") });
    offset = pos + maskLen + len;
  }

  return { messages, remaining: buffer.slice(offset) };
}

async function run() {
  const receivedCommands = [];
  let serverPort = 0;

  const server = http.createServer((req, res) => {
    if (req.url === "/json/list") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify([
          {
            id: "codex-page-1",
            type: "page",
            title: "Codex",
            url: "app://codex/index.html",
            webSocketDebuggerUrl: `ws://127.0.0.1:${serverPort}/devtools/page/codex-page-1`
          },
          {
            id: "devtools-ignored",
            type: "page",
            title: "DevTools",
            url: "devtools://devtools/bundled/inspector.html",
            webSocketDebuggerUrl: `ws://127.0.0.1:${serverPort}/devtools/page/devtools-ignored`
          }
        ])
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  server.on("upgrade", (req, socket) => {
    const key = req.headers["sec-websocket-key"];
    const accept = crypto.createHash("sha1").update(key + WS_GUID).digest("base64");
    socket.write(
      [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${accept}`,
        "\r\n"
      ].join("\r\n")
    );

    let buf = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const parsed = decodeClientFrames(buf);
      buf = parsed.remaining;

      for (const frame of parsed.messages) {
        if (frame.opcode === 0x8) {
          socket.end();
          return;
        }
        if (frame.opcode === 0x1) {
          const msg = JSON.parse(frame.text);
          receivedCommands.push(msg.method);

          let result = {};
          if (msg.method === "Page.addScriptToEvaluateOnNewDocument") {
            result = { identifier: "mock-script-1" };
          } else if (msg.method === "Runtime.evaluate") {
            assert(
              msg.params.expression.includes("moss-codex-skin-style") ||
                msg.params.expression.includes("__MOSS_SKIN_CLEANUP__"),
              "Unexpected evaluate expression"
            );
            result = { result: { type: "object", value: { ok: true } } };
          }

          socket.write(encodeServerFrame(JSON.stringify({ id: msg.id, result })));
        }
      }
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  serverPort = server.address().port;

  try {
    const targets = await fetchTargets(serverPort);
    assert.strictEqual(targets.length, 2, "Expected 2 targets from mock CDP");

    const css = fs.readFileSync(path.join(__dirname, "..", "skin", "codex-moss-skin.css"), "utf8");
    const injectExpr = buildInjectionScript(css, { scanlines: true, hudBadge: true });

    const registered = new Map();
    const injectRes = await injectScriptOnPort(serverPort, injectExpr, registered);
    assert.strictEqual(injectRes.length, 1, "DevTools target should be filtered out");
    assert.strictEqual(injectRes[0].ok, true, "Injection should succeed");
    assert.strictEqual(registered.get("codex-page-1"), "mock-script-1");

    const cleanupRes = await evaluateOnPort(serverPort, buildCleanupScript());
    assert.strictEqual(cleanupRes.length, 1);
    assert.strictEqual(cleanupRes[0].ok, true);

    assert(receivedCommands.includes("Page.enable"));
    assert(receivedCommands.includes("Runtime.enable"));
    assert(receivedCommands.includes("Page.addScriptToEvaluateOnNewDocument"));
    assert(receivedCommands.includes("Runtime.evaluate"));

    console.log("PASS: CDP handshake, target filtering, skin injection, and cleanup verified.");
  } finally {
    server.close();
  }
}

run().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
