"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const {
  OVERLAY_APPS,
  normalizeBootOverlayConfig,
  listAllOverlayApps,
  isHourInQuietHours,
  hasAnyEnabledOverlayApp,
  isNativeOverlayVideoPath
} = require("./boot-overlay-config");

const BOOT_OVERLAY_MAX_RESTARTS = 3;
const BOOT_OVERLAY_RESTART_WINDOW_MS = 5 * 60 * 1000;
const BOOT_OVERLAY_BACKOFF_MS = [1000, 3000, 8000];

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + "." + crypto.randomUUID() + ".tmp";
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: "utf8", flag: "wx" });
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

function mergeBootOverlayConfig(currentOverlay, payload) {
  const cur = normalizeBootOverlayConfig(currentOverlay);
  const src = payload && typeof payload === "object" ? payload : {};
  const nextAppSettings = { ...cur.appSettings };
  if (src.appSettings && typeof src.appSettings === "object") {
    for (const [appId, patch] of Object.entries(src.appSettings)) {
      if (Object.hasOwn(nextAppSettings, appId) && patch && typeof patch === "object") {
        nextAppSettings[appId] = { ...nextAppSettings[appId], ...patch };
      }
    }
  }
  let nextCustomApps = cur.customApps;
  if (Array.isArray(src.customApps)) {
    nextCustomApps = src.customApps;
  }
  if (src.appPatch && typeof src.appPatch === "object" && typeof src.appPatch.id === "string") {
    const targetId = src.appPatch.id;
    const patch = src.appPatch.patch && typeof src.appPatch.patch === "object" ? src.appPatch.patch : {};
    if (Object.hasOwn(nextAppSettings, targetId)) {
      nextAppSettings[targetId] = { ...nextAppSettings[targetId], ...patch };
    } else {
      nextCustomApps = nextCustomApps.map((item) =>
        item.id === targetId ? { ...item, ...patch } : item
      );
    }
  }
  return normalizeBootOverlayConfig({
    ...cur,
    ...src,
    apps: { ...cur.apps, ...(src.apps && typeof src.apps === "object" ? src.apps : {}) },
    appSettings: nextAppSettings,
    customApps: nextCustomApps,
    quietHours: { ...cur.quietHours, ...(src.quietHours && typeof src.quietHours === "object" ? src.quietHours : {}) }
  });
}

function createBootOverlayDaemonController(deps) {
  const {
    rootDir,
    isPackaged,
    getUserDataPath,
    resolveUnpackedPath,
    builtinStartupVideos,
    builtinStartupId,
    getFileMtimeMs,
    materialPathKey,
    loadConfig,
    shouldSuppressDaemon,
    isPowerPaused
  } = deps;

  let bootOverlayProcess = null;
  let bootOverlayStopping = false;
  let bootOverlayRestartTimer = null;
  let bootOverlayRestartHistory = [];
  let bootOverlayCrashNotice = "";
  // A short-lived gate for an explicit client launch only. This is never
  // persisted in the user's settings or used by the other app profiles.
  let clientWaitUntil = 0;

  function clearRestartTimer() {
    if (!bootOverlayRestartTimer) return;
    clearTimeout(bootOverlayRestartTimer);
    bootOverlayRestartTimer = null;
  }

  function getExePath() {
    return resolveUnpackedPath(path.join("native", "StarveilBootOverlay.exe"));
  }

  function getRuntimePath() {
    return isPackaged()
      ? path.join(getUserDataPath(), "boot-overlay-runtime.json")
      : path.join(rootDir, ".boot-overlay-runtime.json");
  }

  function getLogPath() {
    return isPackaged()
      ? path.join(getUserDataPath(), "boot-overlay-events.jsonl")
      : path.join(rootDir, ".boot-overlay-events.jsonl");
  }

  function resolveOverlayVideoInfo(config = loadConfig()) {
    const builtinRel = path.join("assets", builtinStartupVideos[builtinStartupId(config.builtinStartupVideo)]);
    const builtinPath = resolveUnpackedPath(builtinRel);
    const custom = typeof config.startupVideo === "string" ? config.startupVideo : "";
    if (custom && getFileMtimeMs(custom)) {
      if (isNativeOverlayVideoPath(custom)) {
        return { videoPath: custom, videoFallbackNotice: "" };
      }
      return {
        videoPath: getFileMtimeMs(builtinPath) ? builtinPath : "",
        videoFallbackNotice: "当前自定义视频为 .webm 格式，原生贴窗守护已自动改用内置 MP4 视频。"
      };
    }
    return { videoPath: getFileMtimeMs(builtinPath) ? builtinPath : "", videoFallbackNotice: "" };
  }

  function resolveOverlayAppVideoInfo(config, appEntry, globalVideoPath) {
    const mode = appEntry?.videoMode || "global";
    if (mode === "original" || mode === "alternate") {
      const rel = path.join("assets", builtinStartupVideos[mode]);
      const p = resolveUnpackedPath(rel);
      return getFileMtimeMs(p) ? p : globalVideoPath;
    }
    if (mode === "custom" && appEntry?.videoPath && getFileMtimeMs(appEntry.videoPath)) {
      if (isNativeOverlayVideoPath(appEntry.videoPath)) {
        return appEntry.videoPath;
      }
    }
    return globalVideoPath;
  }

  function readOverlayEvents(limit = 15) {
    const logPath = getLogPath();
    let raw = "";
    try {
      raw = fs.readFileSync(logPath, "utf8");
    } catch {
      return [];
    }
    const rows = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object" && typeof parsed.appId === "string") {
          rows.push({
            ts: Number(parsed.ts) || 0,
            appId: parsed.appId,
            video: typeof parsed.video === "string" ? parsed.video : "",
            durationMs: Number(parsed.durationMs) || 0,
            timing: Array.isArray(parsed.timing) && parsed.timing.length===5 && parsed.timing.every(Number.isSafeInteger) ? parsed.timing : null,
            outcome: typeof parsed.outcome === "string" ? parsed.outcome : "completed",
            muted: Boolean(parsed.muted)
          });
        }
      } catch {}
    }
    return rows.reverse().slice(0, limit);
  }

  function buildVideoPool(config, allApps, globalVideoPath) {
    const seen = new Set();
    const pool = [];
    const push = (candidate) => {
      if (typeof candidate !== "string" || !candidate.trim()) return;
      if (!isNativeOverlayVideoPath(candidate) || !getFileMtimeMs(candidate)) return;
      const key = materialPathKey(candidate);
      if (seen.has(key)) return;
      seen.add(key);
      pool.push(candidate);
    };
    for (const key of Object.keys(builtinStartupVideos)) {
      push(resolveUnpackedPath(path.join("assets", builtinStartupVideos[key])));
    }
    push(globalVideoPath);
    if (typeof config.startupVideo === "string") push(config.startupVideo);
    for (const appEntry of allApps) {
      if (appEntry.videoMode === "custom" && appEntry.videoPath) push(appEntry.videoPath);
    }
    return pool;
  }

  function buildStatus(config = loadConfig()) {
    const normalized = normalizeBootOverlayConfig(config.bootOverlay);
    const exePath = getExePath();
    const exeAvailable = Boolean(getFileMtimeMs(exePath));
    const daemonRunning = Boolean(bootOverlayProcess && !bootOverlayProcess.killed && bootOverlayProcess.exitCode === null);
    const { videoPath, videoFallbackNotice } = resolveOverlayVideoInfo(config);
    const allApps = listAllOverlayApps(normalized);
    return {
      config: normalized,
      apps: OVERLAY_APPS,
      allApps,
      quietActiveNow: isHourInQuietHours(normalized.quietHours, new Date().getHours()),
      recentEvents: readOverlayEvents(15),
      daemonRunning,
      daemonCrashNotice: bootOverlayCrashNotice,
      exeAvailable,
      videoPath,
      videoFallbackNotice
    };
  }

  function stop() {
    clientWaitUntil = 0;
    bootOverlayStopping = true;
    clearRestartTimer();
    const proc = bootOverlayProcess;
    bootOverlayProcess = null;
    if (!proc) return;
    try {
      if (!proc.killed && proc.exitCode === null) proc.kill();
    } catch {}
  }

  function scheduleRestart() {
    if (bootOverlayStopping || shouldSuppressDaemon()) return;
    const latestCfg = loadConfig();
    if (!hasAnyEnabledOverlayApp(normalizeBootOverlayConfig(latestCfg.bootOverlay))) return;
    const now = Date.now();
    bootOverlayRestartHistory = bootOverlayRestartHistory.filter((ts) => now - ts < BOOT_OVERLAY_RESTART_WINDOW_MS);
    if (bootOverlayRestartHistory.length >= BOOT_OVERLAY_MAX_RESTARTS) {
      bootOverlayCrashNotice = "原生贴窗守护连续异常退出，已暂停自动重启，请检查视频文件或重新开关守护。";
      return;
    }
    const attempt = bootOverlayRestartHistory.length;
    bootOverlayRestartHistory.push(now);
    const delayMs = BOOT_OVERLAY_BACKOFF_MS[attempt] || 8000;
    clearRestartTimer();
    bootOverlayRestartTimer = setTimeout(() => {
      bootOverlayRestartTimer = null;
      sync(loadConfig(), { fromAutoRestart: true });
    }, delayMs);
  }

  function finishClientWait() {
    if (!clientWaitUntil) return;
    clientWaitUntil = 0;
    if (!bootOverlayProcess || bootOverlayStopping || shouldSuppressDaemon()) return;
    // A failed runtime write must not turn a successful client launch into an
    // error. The native player also enforces a bounded end-of-video hold.
    try { sync(loadConfig()); } catch {}
  }

  function sync(config = loadConfig(), extra = {}) {
    if (shouldSuppressDaemon()) {
      stop();
      return false;
    }
    if (!extra.fromAutoRestart) {
      bootOverlayCrashNotice = "";
      clearRestartTimer();
    }
    const normalized = normalizeBootOverlayConfig(config.bootOverlay);
    const shouldRun = Boolean(extra.forceStartForPreview) || hasAnyEnabledOverlayApp(normalized);
    const exePath = getExePath();
    const { videoPath } = resolveOverlayVideoInfo(config);
    const allApps = listAllOverlayApps(normalized);
    const appConfigs = {};
    for (const appEntry of allApps) {
      appConfigs[appEntry.id] = {
        videoPath: resolveOverlayAppVideoInfo(config, appEntry, videoPath),
        backdrop:appEntry.backdrop,backdropOpacity:appEntry.backdropOpacity,
        speed: appEntry.speed || normalized.speed,
        usePool: appEntry.videoMode === "global",
        welcomeText: appEntry.welcomeText || "",
        volume: typeof appEntry.volume === "number" ? appEntry.volume : -1
      };
    }
    const videoPool = buildVideoPool(config, allApps, videoPath);
    const customProfiles = normalized.customApps.map((item) => ({
      id: item.id,
      processName: item.processName,
      enabled: Boolean(item.enabled)
    }));
    const runtimePath = getRuntimePath();
    const logPath = getLogPath();
    if (extra.primeOnLaunch && !extra.previewRequest) clientWaitUntil = Date.now() + 45000;
    const runtimePayload = {
      fallbackVideo: resolveUnpackedPath(path.join("assets","startup-video.mp4")),
      alternateVideo: resolveUnpackedPath(path.join("assets","startup-video-alternate.mp4")),
      primeOnLaunch: Boolean(extra.primeOnLaunch || extra.previewRequest),
      ...normalized,
      clientWaitUntil: extra.previewRequest ? 0 : clientWaitUntil,
      powerSaverPaused: Boolean(typeof isPowerPaused === "function" && isPowerPaused()),
      videoPath,
      videoPool,
      appConfigs,
      customProfiles,
      ...(extra.previewRequest ? { previewRequest: extra.previewRequest } : {}),
    };
    try {
      writeJsonAtomic(runtimePath, runtimePayload);
    } catch {}
    if (!shouldRun || !getFileMtimeMs(exePath)) {
      stop();
      return false;
    }
    if (!bootOverlayProcess || bootOverlayProcess.killed || bootOverlayProcess.exitCode !== null) {
      try {
        bootOverlayStopping = false;
        const child = spawn(exePath, ["--config", runtimePath, "--log", logPath, "--parent-pid", String(process.pid)], {
          detached: false,
          stdio: "ignore",
          windowsHide: true
        });
        bootOverlayProcess = child;
        let exitHandled = false;
        const onChildStopped = () => {
          if (bootOverlayProcess === child) bootOverlayProcess = null;
          if (exitHandled) return;
          exitHandled = true;
          scheduleRestart();
        };
        child.once("exit", onChildStopped);
        child.once("error", onChildStopped);
      } catch {
        bootOverlayProcess = null;
        return false;
      }
    }
    return true;
  }

  return {
    getExePath,
    getRuntimePath,
    getLogPath,
    resolveOverlayVideoInfo,
    resolveOverlayAppVideoInfo,
    readOverlayEvents,
    buildVideoPool,
    buildStatus,
    finishClientWait,
    stop,
    sync
  };
}

module.exports = {
  BOOT_OVERLAY_MAX_RESTARTS,
  mergeBootOverlayConfig,
  createBootOverlayDaemonController
};
