"use strict";

const fs = require("fs");
const net = require("net");
const path = require("path");

function defaultProbeTcpPort(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    let settled = false;
    const done = (state) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(state);
    };
    socket.setTimeout(600);
    socket.once("connect", () => done("occupied"));
    socket.once("timeout", () => done("occupied"));
    socket.once("error", (err) => done(err?.code === "ECONNREFUSED" ? "free" : "occupied"));
  });
}

async function runHealthDiagnosis({
  config,
  safeMode,
  pendingClient,
  currentStatus,
  perfMode,
  builtinStartupVideos,
  resolveCodexTarget,
  verifyClient,
  fetchTargets,
  isEligiblePageTarget,
  buildBootOverlayStatus,
  resolveUnpackedPath,
  getVideoDecodeStatus,
  probeTcpPort = defaultProbeTcpPort
}) {
  const items = [];
  const target = await resolveCodexTarget(config, { bypassCache: true }).catch(() => null);
  items.push(target?.exe
    ? {
        id: "client",
        label: "桌面客户端探测",
        status: "ok",
        detail: target.kind === "msix"
          ? "已识别 Microsoft Store (MSIX) 版客户端"
          : "已识别客户端：" + path.basename(target.exe)
      }
    : {
        id: "client",
        label: "桌面客户端探测",
        status: "fail",
        detail: "未检测到 Codex / ChatGPT 桌面客户端，请手动指定客户端路径。",
        fixAction: "pick-client",
        fixLabel: "选择客户端"
      });

  if (safeMode) {
    items.push({
      id: "signature",
      label: "OpenAI 数字签名校验",
      status: "warn",
      detail: "安全模式已跳过签名与连接校验。",
      fixAction: "clear-safe-next",
      fixLabel: "取消下次安全模式"
    });
  } else if (!target?.exe) {
    items.push({
      id: "signature",
      label: "OpenAI 数字签名校验",
      status: "warn",
      detail: "未找到客户端，暂无法核对签名。"
    });
  } else {
    try {
      await verifyClient(target.exe, 0);
      items.push({
        id: "signature",
        label: "OpenAI 数字签名校验",
        status: "ok",
        detail: "OpenAI 数字签名有效，客户端版本核验通过。"
      });
    } catch (err) {
      if (pendingClient) {
        items.push({
          id: "signature",
          label: "OpenAI 数字签名校验",
          status: "warn",
          detail: "检测到客户端版本更新，请在启动配置中确认新版本。",
          fixAction: "goto-launch",
          fixLabel: "前往确认版本"
        });
      } else {
        items.push({
          id: "signature",
          label: "OpenAI 数字签名校验",
          status: "fail",
          detail: err?.message || "无法确认客户端 OpenAI 数字签名。"
        });
      }
    }
  }

  const port = config?.cdpPort || 9229;
  if (safeMode) {
    items.push({
      id: "cdp",
      label: "调试端口与连接状态",
      status: "warn",
      detail: "安全模式已暂停 CDP 连接。"
    });
  } else {
    try {
      const targets = await fetchTargets(port, 800);
      if (targets.some(isEligiblePageTarget)) {
        if (config?.skin?.enabled && !currentStatus?.skinInjected) {
          items.push({
            id: "cdp",
            label: "调试端口与连接状态",
            status: "warn",
            detail: `端口 ${port} 已连接客户端，但皮肤尚未注入。`,
            fixAction: "retry-skin",
            fixLabel: "立即重注皮肤"
          });
        } else {
          items.push({
            id: "cdp",
            label: "调试端口与连接状态",
            status: "ok",
            detail: `端口 ${port} 已连接 Codex 调试会话${currentStatus?.skinInjected ? "，皮肤已生效。" : "。"}`
          });
        }
      } else {
        items.push({
          id: "cdp",
          label: "调试端口与连接状态",
          status: "fail",
          detail: `端口 ${port} 已被其他调试进程占用，建议更换端口。`,
          fixAction: "goto-launch",
          fixLabel: "更换端口"
        });
      }
    } catch {
      const tcpState = await probeTcpPort(port);
      items.push(tcpState === "free"
        ? {
            id: "cdp",
            label: "调试端口与连接状态",
            status: "warn",
            detail: `端口 ${port} 空闲，尚未通过工作台启动客户端。`,
            fixAction: "launch-client",
            fixLabel: "启动并应用"
          }
        : {
            id: "cdp",
            label: "调试端口与连接状态",
            status: "fail",
            detail: `端口 ${port} 已被其他本机程序占用，建议更换端口。`,
            fixAction: "goto-launch",
            fixLabel: "更换端口"
          });
    }
  }

  const ov = buildBootOverlayStatus(config);
  const enabledCount = Array.isArray(ov?.allApps) ? ov.allApps.filter((a) => a.enabled).length : 0;
  if (!ov?.exeAvailable) {
    items.push({
      id: "overlay",
      label: "原生开屏贴窗守护",
      status: "fail",
      detail: "缺少原生贴窗组件 StarveilBootOverlay.exe，请重新获取完整程序。"
    });
  } else if (ov.daemonCrashNotice) {
    items.push({
      id: "overlay",
      label: "原生开屏贴窗守护",
      status: "warn",
      detail: ov.daemonCrashNotice,
      fixAction: "restart-overlay",
      fixLabel: "重启贴窗守护"
    });
  } else if (ov.daemonRunning) {
    items.push({
      id: "overlay",
      label: "原生开屏贴窗守护",
      status: "ok",
      detail: `守护运行中（已启用 ${enabledCount} 个监听应用）${ov.config?.muted ? " · 当前已静音" : ""}`
    });
  } else if (!ov.config?.enabled) {
    items.push({
      id: "overlay",
      label: "原生开屏贴窗守护",
      status: "warn",
      detail: "后台无感贴窗已暂停。",
      fixAction: "enable-overlay",
      fixLabel: "开启守护"
    });
  } else {
    items.push({
      id: "overlay",
      label: "原生开屏贴窗守护",
      status: "warn",
      detail: "未勾选任何监听应用，守护处于待机状态。",
      fixAction: "goto-overlay",
      fixLabel: "前往设置"
    });
  }

  const resourcesOk = Object.values(builtinStartupVideos || {}).every((name) => {
    try { return fs.statSync(resolveUnpackedPath(path.join("assets", name))).size > 0; }
    catch { return false; }
  });
  const decode = String((typeof getVideoDecodeStatus === "function" ? getVideoDecodeStatus() : "") || "unknown");
  const perfLabel = { auto: "自动", eco: "节能", balanced: "均衡", gpu: "高性能" }[perfMode] || perfMode;
  const decodeLabel = decode === "enabled" ? "硬件加速可用" : "软件/兼容解码";
  if (!resourcesOk) {
    items.push({
      id: "gpu",
      label: "视频解码与素材自检",
      status: "fail",
      detail: "内置开屏视频文件缺失或损坏。"
    });
  } else if (perfMode === "gpu" && /disabled|unavailable/i.test(decode)) {
    items.push({
      id: "gpu",
      label: "视频解码与素材自检",
      status: "warn",
      detail: "当前为高性能模式但硬件解码不可用，建议切回均衡模式以兼容核显。",
      fixAction: "set-balanced",
      fixLabel: "切回均衡模式"
    });
  } else {
    items.push({
      id: "gpu",
      label: "视频解码与素材自检",
      status: "ok",
      detail: `内置开屏视频齐全 · 性能模式：${perfLabel} · 解码：${decodeLabel}`
    });
  }

  const summary = {
    ok: items.filter((item) => item.status === "ok").length,
    warn: items.filter((item) => item.status === "warn").length,
    fail: items.filter((item) => item.status === "fail").length
  };
  return { checkedAt: Date.now(), summary, items };
}

module.exports = { runHealthDiagnosis };
