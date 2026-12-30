"use strict";

const fs = require("fs");
const net = require("net");
const path = require("path");
const { pathToFileURL } = require("url");
const { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, Tray, nativeImage, nativeTheme, powerMonitor, screen, session, shell } = require("electron");
const {
  OVERLAY_APPS,
  MAX_CUSTOM_OVERLAY_APPS,
  DEFAULT_BOOT_OVERLAY,
  sanitizeCustomProcessName,
  makeCustomAppId,
  normalizeBootOverlayConfig,
  listAllOverlayApps,
  hasAnyEnabledOverlayApp,
  isNativeOverlayVideoPath
} = require("./boot-overlay-config");
const { mergeBootOverlayConfig, createBootOverlayDaemonController } = require("./boot-overlay-daemon");
const studio = require("./studio-profiles");
const scenes = require("./studio-scenes");
const { createUpdateController } = require("./updater");
const { createTrayController } = require("./tray-controller");
const { createCrashLogger } = require("./crash-logger");
const { createMediaManager } = require("./media-manager");
// Load archive readers and community dependencies on their first operation.
const community = () => require("./community-theme");
const backups = () => require("./theme-library-backup");
const { createConfigStore } = require("./config-store");
const {
  normalizeBuiltinStars,
  normalizeQuickBarOrder,
  normalizeLibraryManualOrder,
  encodeQuickBarOrderForBackup,
  remapQuickBarOrderForRestore,
  inferCommunityMediaKind
} = require("./library-store");
const { normalizeAutoRotateMinutes, normalizeAutoRotateScope, pickNextRotationCandidate } = require("./theme-rotation");
const {
  DEFAULT_DAY_NIGHT,
  normalizeDayNightConfig,
  resolveDayNightPeriod,
  resolveThemeRefSkinPatch,
  remapDayNightRefsForRestore
} = require("./day-night-schedule");

const {
  fetchTargets,
  isEligiblePageTarget,
  injectScriptOnPort,
  evaluateOnPort
} = require("./cdp-client");
const {
  resolveCodexTarget,
  isDesktopExecutable,
  launchCodexWithCdp,
  detectRunningCodexProcess,
  waitForCdpPage
} = require("./codex-launcher");
const { buildInjectionScript, buildStyleUpdateScript, buildCleanupScript, skinStyleReady } = require("../skin/codex-moss-inject");

app.commandLine.appendSwitch("disk-cache-size", String(16 * 1024 * 1024));
app.commandLine.appendSwitch("media-cache-size", String(16 * 1024 * 1024));
const perfPath=path.join(app.getPath("userData"),"performance.txt");
let perfMode="balanced";
try {
  const mode=fs.readFileSync(perfPath,"utf8").trim();
  if (["auto","eco","balanced","gpu"].includes(mode)) perfMode=mode;
} catch {}
let recoveryBoot=process.argv.includes("--safe-mode");
try {
  const state=JSON.parse(fs.readFileSync(path.join(app.getPath("userData"),"startup-safety.json"),"utf8"));
  recoveryBoot ||= state.next===true || state.count>=2;
} catch {}
if (recoveryBoot || perfMode==="eco" || (perfMode!=="gpu" && !process.argv.includes("--enable-hardware-acceleration"))) {
  app.disableHardwareAcceleration();
}

const ROOT_DIR = path.resolve(__dirname, "..");
const APP_ICON = path.join(ROOT_DIR, "assets", "starveil-icon.png");
const BUILTIN_STARTUP_VIDEOS = { original: "startup-video.mp4", alternate: "startup-video-alternate.mp4" };
function builtinStartupId(value) {
  return Object.hasOwn(BUILTIN_STARTUP_VIDEOS, value) ? value : "original";
}
const CONFIG_PATH = app.isPackaged
  ? path.join(app.getPath("userData"), "config.json")
  : path.join(ROOT_DIR, "config.json");
const MOSS_SKIN_CSS = path.join(ROOT_DIR, "skin", "codex-moss-skin.css");
const CG_THEMES = [
  ["cg-01-starlit-sakura", "星夜樱花", "#f2afd8"],
  ["cg-02-crimson-lantern", "绯红灯火", "#ff9974"],
  ["cg-03-abyssal-starlight", "深渊星光", "#a9b8ff"],
  ["cg-04-neon-rain", "霓虹雨夜", "#e7a5ff"],
  ["cg-05-aurora-snowfield", "极光雪原", "#89e7d4"],
  ["cg-06-sunset-train", "落日列车", "#ffd095"],
  ["cg-07-arcane-library", "秘法图书馆", "#d9b7ff"],
  ["cg-08-mecha-hangar", "机甲机库", "#a5d8fa"],
  ["cg-09-emerald-forest", "翡翠森林", "#a6e9b1"],
  ["cg-10-starlit-observatory", "星穹观台", "#ffe08a"],
  ["cg-11-wisteria-courtyard", "紫藤庭院", "#c9a6ff"],
  ["cg-12-hydrangea-rain", "紫阳雨窗", "#93c5fd"],
  ["cg-13-golden-ginkgo", "金杏秋宵", "#ffc46b"],
  ["cg-14-cyber-synth", "赛博幻音", "#ff85c8"],
  ["cg-15-bamboo-fireflies", "竹影萤溪", "#7ef2d6"],
  ["cg-16-fireworks-yukata", "夏祭烟华", "#ff9fb8"],
  ["cg-17-prism-cathedral", "虹彩圣殿", "#b7e3ff"],
  ["cg-18-phoenix-festival", "凤凰灯阙", "#ff9e64"],
  ["cg-19-starlight-whale", "云海鲸梦", "#7fd8ff"],
  ["cg-20-crimson-plum-snow", "雪梅红宵", "#ff8896"],
  ["cg-21-solar-valkyrie", "辉光天羽", "#ffd275"],
  ["cg-22-neon-aquarium", "幻彩水族", "#6ff7e4"]
];
const GEMINI_WALLPAPER_NAMES = {
  "191qid191qid191q": "齿轮工坊",
  "5q2ya15q2ya15q2y": "炽翼裁决",
  "71s5p571s5p571s5": "绯夜舞曲",
  aeynttaeynttaeyn: "雾都鸦影",
  dy5c4wdy5c4wdy5c: "星轨秘术",
  fuyjmxfuyjmxfuyj: "沧海琉璃",
  p619pup619pup619: "霓虹夜行",
  q8pg59q8pg59q8pg: "银月冰庭",
  udte3yudte3yudte: "翠林逐风",
  udtlryudtlryudtl: "樱月绯伞",
  vroyaavroyaavroy: "月下影刃"
};
function listBuiltinWallpaperThemes() {
  const folder = path.join(ROOT_DIR, "wallpapers");
  const known = new Map(CG_THEMES.map(([id, label, accent]) => [id, { id, label, accent }]));
  let files;
  try { files = fs.readdirSync(folder, { withFileTypes: true }); }
  catch (error) { if (error.code === "ENOENT") return {}; throw error; }
  return Object.fromEntries(files.filter(file => file.isFile() && /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(file.name))
    .sort((a, b) => a.name.localeCompare(b.name, "en")).map(({ name }, index) => {
      const stem = path.basename(name, path.extname(name));
      const geminiKey = stem.replace(/^Gemini_Generated_Image_/, "");
      const theme = known.get(stem);
      const legacyIdSource = Object.hasOwn(GEMINI_WALLPAPER_NAMES, geminiKey) ? `${stem}.jpg` : name;
      const id = theme?.id || "wallpaper-" + Buffer.from(legacyIdSource).toString("base64url");
      return [id, {
        label: theme?.label || GEMINI_WALLPAPER_NAMES[geminiKey] ||
          `CG 壁纸 ${String(index + 1).padStart(2, "0")}`,
        defaultAccent: theme?.accent || "#c8b7ef",
        cssPath: MOSS_SKIN_CSS, wallpaper: name, wallpaperFolder: "wallpapers", wallpaperX: 50
      }];
    }));
}
// Tiny local previews are optional in source builds. The original file is authoritative.
let builtInPreviews = {};
try { builtInPreviews = require("./previews/index.json"); } catch {}
function builtInPreview(folder, name) {
  const item = builtInPreviews[folder + "/" + name];
  if (!item || !/^[a-f0-9]{18}\.webp$/.test(item.file)) return null;
  return { url: "previews/" + item.file, width: item.width, height: item.height,
    stage:/^[a-f0-9]{18}-1120\.webp$/.test(item.stage) ? "previews/"+item.stage : "",
    dark: !!item.dark, green: !!item.green };
}
const SKIN_THEMES = {
  sakura: {
    label: "樱花夜色 (Sakura)",
    cssPath: path.join(ROOT_DIR, "skin", "codex-sakura-skin.css"),
    defaultAccent: "#f1acd3"
  },
  moss: {
    label: "550W 红黑 (MOSS)",
    cssPath: MOSS_SKIN_CSS,
    defaultAccent: "#e52421"
  },
  elevator: {
    label: "太空电梯 · 冰蓝",
    cssPath: MOSS_SKIN_CSS,
    wallpaper: "space-elevator.webp",
    defaultAccent: "#91c9ed",
    accentRgb: "145, 201, 237",
    shade: "linear-gradient(90deg, #06080dc7, #06080d60 56%, #06080d30 100%)"
  },
  engine: {
    label: "行星发动机 · 极光",
    cssPath: MOSS_SKIN_CSS,
    wallpaper: "planetary-engine.webp",
    defaultAccent: "#53dcff",
    accentRgb: "83, 220, 255",
    shade: "linear-gradient(90deg, #06080dd6, #06080da6 58%, #06080d66 100%)"
  },
  lens: {
    label: "MOSS 镜头 · 深红",
    cssPath: MOSS_SKIN_CSS,
    wallpaper: "moss-lens.webp",
    defaultAccent: "#ff5a62",
    shade: "linear-gradient(90deg, #06080dc7, #06080d73 55%, #06080d24 100%)"
  },
  ...listBuiltinWallpaperThemes()
};
const SKIN_BACKGROUND_PATH = path.join(ROOT_DIR, "skin", "codex-sakura-background.webp");
const WALLPAPER_MIME_BY_EXT = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".gif": "image/gif"
};
const DEFAULT_CONFIG = {
  cdpPort: 9229,
  codexExecutable: "auto",
  windowMode: "remember",
  autoHideToTray: true,
  bootDurationMs: 11000,
  bootOverlay: DEFAULT_BOOT_OVERLAY,
  bootOverlayAudioMigrated: false,
  builtinStars: [],
  quickBarOrder: {},
  libraryManualOrder: [],
  lastCodexBounds: {
    width: 900,
    height: 600,
    isMaximized: false
  },
  audio: {
    sfxEnabled: true,
    musicEnabled: true,
    volume: 0.85
  },
  skin: {
    enabled: true,
    theme: "sakura",
    customBackground: "",
    scanlines: false,
    hudBadge: false,
    accentColor: "#f1acd3"
  }
};

let mainWindow = null;
let themeWindow = null;
let communityWindow = null;
let appliedSkin = null;
let livePreviewDirty = false;
let watcherTimer = null;
let autoRotateTimer = null;
const DEFAULT_KEYS = {
  picker: "Alt+Shift+S",
  toggleSkin: "CommandOrControl+Alt+S",
  randomTheme: "CommandOrControl+Alt+R"
};
const GLOBAL_SHORTCUTS={...DEFAULT_KEYS};
function validatedKeys(value){
  const keys={};
  for(const name of Object.keys(DEFAULT_KEYS)){
    const key=value?.[name];
    if(typeof key!=="string"||!/^(CommandOrControl\+Alt|Alt\+Shift|CommandOrControl\+Shift)\+[A-Z0-9]$/.test(key))return null;
    keys[name]=key;
  }
  return new Set(Object.values(keys)).size===3?keys:null;
}
let globalShortcutState = { enabled: false, toggleSkin: false, randomTheme: false };
let dayNightTimer = null;
let lastDayNightPeriod = null;
let powerScreenLocked = false;
let powerOnBattery = false;
let powerMonitorWired = false;
const registeredScripts = new Map();
const injectedTargets = new Set();
let isSmokeTest = process.argv.includes("--smoke-test");
const smokeChoice = process.argv.includes("--smoke-alternate") ? "alternate" : "original";
const smokeStartupPath = "../assets/" + BUILTIN_STARTUP_VIDEOS[smokeChoice];
let safety, safeMode=false, quitting=false, rollbackPending=false;
let isDemoMode = isSmokeTest || process.argv.includes("--demo");
let currentStatus = {
  mode: isDemoMode ? "demo" : "live",
  codexConnected: false,
  skinInjected: false,
  message: "STANDBY"
};

const configStore = createConfigStore({
  configPath: CONFIG_PATH,
  defaultConfig: DEFAULT_CONFIG,
  onSave: (next) => publishWorkbenchStatus(next)
});

function loadConfig() {
  return configStore.load();
}

function saveConfig(partial) {
  if (["skin","startupVideo","builtinStartupVideo","bootOverlay","startupEnabled"].some(key=>Object.hasOwn(partial,key)) && !partial.studioHistory) {
    partial = studio.recordChange(loadConfig(),partial);
  }
  return configStore.save(partial);
}

function workbenchStatus(config) {
  return {
    recovery: configStore.getRecovery(),
    theme: resolveSkinTheme(config.skin).def.label,
    enabled: config.skin.enabled,
    connected: currentStatus.codexConnected,
    injected: currentStatus.skinInjected,
    startup: hasAnyEnabledOverlayApp(normalizeBootOverlayConfig(config.bootOverlay))
  };
}

function publishWorkbenchStatus(config) {
  if (themeWindow && !themeWindow.isDestroyed()) themeWindow.webContents.send("theme-preview:workbench-status", workbenchStatus(config));
}

function sendStatus(patch) {
  const prevConnected = currentStatus.codexConnected;
  const prevInjected = currentStatus.skinInjected;
  currentStatus = { ...currentStatus, ...patch };
  if (!currentStatus.skinInjected) appliedSkin = null;
  if (!currentStatus.codexConnected) {
    injectedTargets.clear();
    registeredScripts.clear();
  }
  if (Object.hasOwn(patch, "skinInjected") && themeWindow && !themeWindow.isDestroyed()) {
    themeWindow.webContents.send("theme-preview:applied-skin", appliedSkin);
  }
  if (trayController.hasTray() && (prevConnected !== currentStatus.codexConnected || prevInjected !== currentStatus.skinInjected)) {
    updateTrayState();
  }
  if (prevConnected !== currentStatus.codexConnected || prevInjected !== currentStatus.skinInjected) publishWorkbenchStatus(loadConfig());
}

let cachedSkinPayload = { key: "", fullExpression: "", styleExpression: "" };
let cachedSkinPayloadTimer = null;
let flushPendingDrafts = () => {};

function clearCachedSkinPayload() {
  if (cachedSkinPayloadTimer) {
    clearTimeout(cachedSkinPayloadTimer);
    cachedSkinPayloadTimer = null;
  }
  cachedSkinPayload = { key: "", fullExpression: "", styleExpression: "" };
}

function scheduleCachedSkinPayloadRelease() {
  if (cachedSkinPayloadTimer) clearTimeout(cachedSkinPayloadTimer);
  cachedSkinPayloadTimer = setTimeout(() => {
    cachedSkinPayloadTimer = null;
    cachedSkinPayload = { key: "", fullExpression: "", styleExpression: "" };
  }, require("node:os").freemem() < 2 * 1024 ** 3 ? 3000 : 15000);
  cachedSkinPayloadTimer.unref();
}

const crashLogger = createCrashLogger({
  logPath: path.join(path.dirname(CONFIG_PATH), "crash.log")
});

const mediaManager = createMediaManager({
  configPath: CONFIG_PATH,
  wallpaperMimeByExt: WALLPAPER_MIME_BY_EXT,
  nativeImage,
  pathToFileURL,
  normalizeBootOverlayConfig,
  listAllOverlayApps,
  isNativeOverlayVideoPath
});
const {
  getFileMtimeMs,
  getImageDataUrl,
  compressOversizedImageBuffer,
  compressOversizedImageFile,
  copyLocalMedia,
  canDecodeVideo,
  probeVideoCompatibility,
  materialReferences,
  managedMaterialFiles,
  materialPathKey,
  relinkMaterialSettings,
  sameMaterial
} = mediaManager;

function startupHistory(config) {
  const records = Array.isArray(config.startupHistory) ? config.startupHistory : [];
  const seen = new Set();
  return [config.startupDiagnostics, ...records].filter((record) => {
    if (!Number.isFinite(record?.startedAt) || seen.has(record.startedAt)) return false;
    seen.add(record.startedAt);
    return true;
  }).slice(0, 10);
}

function resolveSkinTheme(skinCfg) {
  const id = skinCfg && SKIN_THEMES[skinCfg.theme] ? skinCfg.theme : "sakura";
  return { id, def: SKIN_THEMES[id] };
}

function bounded(value, min, max, fallback) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function normalizePreset(value) {
  if (!value || typeof value.id !== "string" || !Object.hasOwn(SKIN_THEMES, value.id)) return null;
  return {
    id: value.id,
    accent: /^#[\da-f]{6}$/i.test(value.accent) ? value.accent : SKIN_THEMES[value.id].defaultAccent,
    shade: bounded(value.shade, 0, 90, 36),
    x: bounded(value.x, 0, 100, 50),
    y: bounded(value.y, 0, 100, 50),
    sidebar: bounded(value.sidebar, 0, 100, 74),
    composer: bounded(value.composer, 0, 100, 84),
    bubble: bounded(value.bubble, 0, 100, 62),
    blur: bounded(value.blur, 0, 24, 16),
    bgBlur: bounded(value.bgBlur, 0, 12, 0),
    bgBrightness: bounded(value.bgBrightness, 60, 130, 100), zoom:bounded(value.zoom,100,300,100),
    fit: value.fit === "contain" ? "contain" : "cover"
  };
}

function getInjectionPayload(config) {
  const skinCfg = (config && config.skin) || DEFAULT_CONFIG.skin;
  const { id: themeId, def: themeDef } = resolveSkinTheme(skinCfg);
  const customBgPath = skinCfg.customBackground && fs.existsSync(skinCfg.customBackground)
    ? skinCfg.customBackground
    : "";
  const cssMtime = getFileMtimeMs(themeDef.cssPath);
  const defaultBgPath = themeId === "sakura" ? SKIN_BACKGROUND_PATH
    : themeDef.wallpaper ? path.join(ROOT_DIR, themeDef.wallpaperFolder || "skin", themeDef.wallpaper) : "";
  const defaultBgMtime = defaultBgPath ? getFileMtimeMs(defaultBgPath) : 0;
  const customBgMtime = customBgPath ? getFileMtimeMs(customBgPath) : 0;
  const accentColor = /^#[\da-f]{6}$/i.test(skinCfg.accentColor) ? skinCfg.accentColor : themeDef.defaultAccent;
  const activeScene = scenes.resolve(config.workbenchScene,powerOnBattery);
  const framing = activeScene==="daily" ? skinCfg.framing || null :
    scenes.apply(skinCfg.framing || normalizePreset({id:themeId}),activeScene);

  const cacheKey = [
    Boolean(config.focusDim),config.focusStrength,config.focusSeconds,
    themeId,
    cssMtime,
    defaultBgMtime,
    customBgPath,
    customBgMtime,
    Boolean(skinCfg.scanlines),
    Boolean(skinCfg.hudBadge),
    accentColor,
    JSON.stringify(framing)
  ].join("|");

  const videoWallpaper = Boolean(customBgMtime && /\.(mp4|webm)$/i.test(customBgPath)
    && fs.statSync(customBgPath).size <= 12 * 1024 * 1024);
  const videoPowerPaused = videoWallpaper ? isVideoPowerPaused(config) : false;
  const fullCacheKey = cacheKey + "|" + Boolean(videoPowerPaused);
  if (cachedSkinPayload.key === fullCacheKey && cachedSkinPayload.fullExpression) {
    scheduleCachedSkinPayloadRelease();
    return cachedSkinPayload;
  }
  const wallpaperDataUrl = customBgMtime && !/\.(mp4|webm)$/i.test(customBgPath) ? getImageDataUrl(customBgPath)
    : defaultBgMtime ? getImageDataUrl(defaultBgPath) : "";

  const rawCssText = cssMtime ? fs.readFileSync(themeDef.cssPath, "utf8") : "";
  const cssText = require("./skin-builder").buildSkinCss({
    cssText: rawCssText,
    themeId,
    themeDef,
    accentColor,
    wallpaperDataUrl,
    customBgMtime,
    framing,
    videoWallpaper
  });

  const videoKey = videoWallpaper ? customBgPath + ":" + customBgMtime : "";
  const fullExpression = buildInjectionScript(cssText, {
    ...skinCfg,
    focusDim: config.focusDim === true, focusStrength:config.focusStrength,focusSeconds:config.focusSeconds,
    accentColor,
    videoUrl: videoWallpaper ? getImageDataUrl(customBgPath) : "",
    videoKey,
    videoPowerPaused
  });
  const styleExpression = buildStyleUpdateScript(cssText, {
    ...skinCfg,
    accentColor,
    hasVideo: videoWallpaper,
    videoKey,
    videoPowerPaused
  });

  cachedSkinPayload = { key: fullCacheKey, fullExpression, styleExpression };
  scheduleCachedSkinPayloadRelease();
  return cachedSkinPayload;
}

function getInjectionExpression(config) {
  return getInjectionPayload(config).fullExpression;
}

let skinOperation = Promise.resolve();

function queueSkinOperation(operation) {
  const pending = skinOperation.then(operation);
  skinOperation = pending.catch(() => {});
  return pending;
}

function performSkinInjection(forceAll = false) {
  return queueSkinOperation(() => injectConfiguredSkin(forceAll));
}

async function injectConfiguredSkin(forceAll) {
  if (safeMode || quitting || (rollbackPending && !forceAll)) return {waiting:true};
  if (forceAll) rollbackPending=false;
  const config = loadConfig();
  if (!config.skin.enabled) {
    return { ok: true, skipped: true, reason: "skin disabled in config" };
  }

  let targets;
  try {
    targets = await fetchTargets(config.cdpPort, 1200);
  } catch (err) {
    if (err.code !== "ECONNREFUSED") throw err;
    sendStatus({ codexConnected: false, skinInjected: false });
    return { ok: false, waiting: true };
  }
  const eligible = targets.filter(isEligiblePageTarget);
  if (eligible.length === 0) {
    sendStatus({ codexConnected: false, skinInjected: false });
    return { ok: false, waiting: true };
  }

  const needInject = forceAll || eligible.some((t) => !injectedTargets.has(t.id));
  if (!needInject) {
    // 验证页面未发生软刷新导致属性丢失
    try {
      const checks = await evaluateOnPort(config.cdpPort,skinStyleReady);
      if (checks.length > 0 && checks.every((c) => c.ok && c.value === true)) {
        return { ok: true, alreadyInjected: true, count: eligible.length };
      }
    } catch (_err) {}
  }

  const expression = getInjectionExpression(config);
  const results = await injectScriptOnPort(config.cdpPort, expression, registeredScripts);
  for (const item of results) {
    // During document creation the style is installed on DOMContentLoaded.
    // On a populated page an unusable stylesheet is a real compatibility failure.
    if (item.ok && item.value?.hasBody && item.value.styleReady === false) {
      item.ok=false;
      item.error="Skin stylesheet unavailable";
    }
  }
  const successCount = results.filter((r) => r.ok).length;
  if (results.length && results.some(r=>!r.ok)) {
    rollbackPending=true;
    const cleanup=await removeConfiguredSkin();
    crashLogger.record("skin-rollback",cleanup.ok?"restored":"cleanup incomplete");
    sendStatus({skinInjected:false, message:"SKIN PAUSED"});
    return {ok:false,results};
  }

  for (const r of results) {
    if (r.ok) injectedTargets.add(r.targetId);
    else injectedTargets.delete(r.targetId);
  }

  appliedSkin = successCount > 0 && successCount === results.length ? {
    id: resolveSkinTheme(config.skin).id,
    custom: getFileMtimeMs(config.skin.customBackground) ? pathToFileURL(config.skin.customBackground).href : ""
  } : null;
  sendStatus({
    codexConnected: true,
    skinInjected: successCount > 0,
    message: successCount > 0 ? `SKIN INJECTED (${successCount} WINDOW)` : "INJECTION PARTIAL"
  });

  return { ok: successCount > 0, partial: successCount > 0 && successCount < results.length, results };
}

function performSkinRemoval() {
  return queueSkinOperation(removeConfiguredSkin);
}

async function removeConfiguredSkin() {
  if (safeMode) return {waiting:true};
  const config = loadConfig();
  livePreviewDirty = false;
  injectedTargets.clear();
  try {
    const results = await evaluateOnPort(config.cdpPort, buildCleanupScript(), registeredScripts);
    sendStatus({
      skinInjected: false,
      message: "SKIN RESTORED TO STOCK"
    });
    return { ok: results.length>0 && results.every((result) => result.ok), results };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

let watcherBusy = false;
let watcherMisses = 0;
let watcherPausedForLock = false;

function startTargetWatcher() {
  if (safeMode || quitting) return;
  if (watcherTimer && watcherTimer !== "stopped") clearTimeout(watcherTimer);
  watcherTimer = null;
  watcherPausedForLock = false;
  watcherMisses = 0;

  const scheduleNext = () => {
    if (watcherTimer === "stopped" || watcherPausedForLock) return;
    const background=!themeWindow || themeWindow.isDestroyed() || !themeWindow.isVisible() || themeWindow.isMinimized();
    const delay = currentStatus.codexConnected
      ? (background && currentStatus.skinInjected ? 9000 : 4000)
      : watcherMisses <= 2 ? 2500 : watcherMisses <= 6 ? 5000 : background ? 20000 : 10000;
    watcherTimer = setTimeout(runTick, delay);
  };

  const runTick = async () => {
    if (watcherTimer === "stopped") return;
    if (powerScreenLocked) {
      watcherPausedForLock = true;
      watcherTimer = null;
      return;
    }
    if (isDemoMode || watcherBusy) {
      scheduleNext();
      return;
    }
    watcherBusy = true;
    const config = loadConfig();
    try {
      if (config.skin.enabled) {
        await performSkinInjection(false);
      } else {
        try {
          const targets = await fetchTargets(config.cdpPort, 1000);
          const hasEligible = targets.some(isEligiblePageTarget);
          if (hasEligible && !currentStatus.codexConnected) {
            sendStatus({ codexConnected: true, skinInjected: false });
          } else if (!hasEligible && currentStatus.codexConnected) {
            sendStatus({ codexConnected: false, skinInjected: false });
          }
        } catch (_err) {
          if (currentStatus.codexConnected) {
            sendStatus({ codexConnected: false, skinInjected: false });
          }
        }
      }
      if (currentStatus.codexConnected) {
        watcherMisses = 0;
      } else {
        watcherMisses++;
      }
    } catch (_err) {
      if (currentStatus.codexConnected) sendStatus({codexConnected:false,skinInjected:false});
      // Codex 关闭或尚未就绪时静默等待
      if (!currentStatus.codexConnected) watcherMisses++;
    } finally {
      watcherBusy = false;
      scheduleNext();
    }
  };

  scheduleNext();
}

let lastFailureNotice = null;
let directLaunchInProgress = false;
let startupTrace = null;

function beginStartupTrace(options = {}) {
  const { startupVideo } = loadConfig();
  startupTrace = {
    started: performance.now(),
    startedAt: Date.now(),
    mode: "cold",
    directLaunch: Boolean(options.directLaunch),
    clientReadyMs: null,
    clientState: "unavailable",
    skinMs: null,
    skinState: "unavailable",
    fadeMs: null,
    fadeConfirmed: false,
    videoFallback: Boolean(startupVideo && !getFileMtimeMs(startupVideo))
  };
  return startupTrace;
}

async function applyStartupSkin(trace) {
  if (!trace) return performSkinInjection(true);
  const started = performance.now();
  try {
    const result = await performSkinInjection(true);
    trace.skinState = result.skipped ? "disabled" : result.partial ? "partial" : result.ok ? "applied" : "failed";
    if (trace.skinState === "applied") trace.skinAtMs = Math.round(performance.now() - trace.started);
    return result;
  } catch (error) {
    trace.skinState = "failed";
    throw error;
  } finally {
    if (trace.skinState !== "disabled") {
      trace.skinMs = (trace.skinMs || 0) + Math.round(performance.now() - started);
    }
  }
}

function storeStartupTrace(trace, outcome) {
  if (!trace || startupTrace !== trace) return;
  const { started, ...result } = trace;
  const issue = outcome === "kept-current" ? "existing-client"
    : trace.clientState === "hydration-timeout" ? "interface"
    : trace.clientState !== "ready" && outcome === "failed" ? "connection"
    : ["failed", "partial"].includes(trace.skinState) ? "skin"
    : (!trace.directLaunch && !trace.fadeConfirmed) || outcome === "failed" ? "handoff" : null;
  const diagnostics = { ...result, issue, outcome, totalMs: Math.round(performance.now() - started) };
  startupTrace = null;
  try {
    const history = startupHistory({ startupDiagnostics: diagnostics, startupHistory: startupHistory(loadConfig()) });
    saveConfig({ startupDiagnostics: diagnostics, startupHistory: history });
    if (themeWindow && !themeWindow.isDestroyed()) {
      themeWindow.webContents.send("theme-preview:startup-diagnostics", history);
    }
  } catch (error) {
    console.error("Could not save startup diagnostics:", error.message);
  }
}

async function waitForCodexHydrated(port, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let previous=null;
  while (Date.now() < deadline) {
    let current=null;
    try {
      const checks = await evaluateOnPort(
        port,
        `({ hydrated: Boolean(document.querySelector('main.bg-surface, #app-shell-sidebar') || (document.readyState === 'complete' && document.querySelector('main [contenteditable=true], [role=main] textarea, [role=main] [contenteditable=true]'))), skinned: ${skinStyleReady} })`
      );
      const hit = checks.find((c) => c.ok && c.value && c.value.hydrated);
      if (hit && previous===hit.targetId) {
        return { hydrated: true, skinned: Boolean(hit.value.skinned) };
      }
      current=hit?.targetId||null;
    } catch (_err) {}
    previous=current;
    await new Promise((r) => setTimeout(r, 150));
  }
  return { hydrated: false, skinned: false };
}

async function orchestrateCodexConnection(options = {}) {
  const config = loadConfig();
  const trace = options.trace;
  lastFailureNotice = null;

  if (isDemoMode) {
    sendStatus({
      mode: "demo",
      codexConnected: false,
      skinInjected: false,
      message: "DEMO PREVIEW MODE (--demo)"
    });
    return { ok: false, demo: true };
  }

  // 1. 优先检查 Codex 是否已经在指定 CDP 端口运行
  try {
    const existing = await fetchTargets(config.cdpPort, 900);
    if (existing.filter(isEligiblePageTarget).length > 0) {
      if (trace) {
        trace.mode = "warm";
        trace.clientReadyMs = Math.round(performance.now() - trace.started);
        trace.clientState = "ready";
      }
      sendStatus({
        codexConnected: true,
        log: { msg: `CDP PORT ${config.cdpPort} ALREADY ACTIVE`, status: "LINKED", tone: "ok" }
      });
      const initial=await applyStartupSkin(trace);
      if (!initial.ok && rollbackPending) {
        lastFailureNotice="换肤失败，已尝试还原界面并暂停自动换肤。请在工作台重新应用。";
        return {ok:false};
      }
      startTargetWatcher();
      return { ok: true };
    }
  } catch (_err) {
    if (_err.code==="CLIENT_UNTRUSTED") throw _err;
    if (_err.code!=="ECONNREFUSED") throw Error("调试端口未正常响应，已暂停启动。请检查端口占用。");
    // 端口未监听，继续正常拉起 Codex
  }

  // 2. 探测客户端安装信息
  sendStatus({
    log: { msg: "PROBING CODEX DESKTOP PACKAGE", status: "SCAN", tone: "warn" }
  });

  const targetInfo = await resolveCodexTarget(config,{bypassCache:true});

  if (targetInfo && await detectRunningCodexProcess(targetInfo)) {
      if (trace) trace.mode = "existing-no-cdp";
      sendStatus({
        mode: "needs-restart",
        codexConnected: false,
        skinInjected: false,
        log: { msg: "CODEX RUNNING WITHOUT CDP PORT", status: "RESTART?", tone: "warn" },
        message: "CODEX ALREADY RUNNING WITHOUT CDP"
      });
      return { ok: false, needsRestart: true };
  }

  if (!targetInfo) {
    lastFailureNotice = "未找到 ChatGPT 或 Codex 桌面客户端。请在「启动 → 桌面客户端」重新检测或手动选择 EXE。";
    sendStatus({
      mode: "fallback-preview",
      codexConnected: false,
      log: { msg: "CODEX NOT DETECTED", status: "MISSING", tone: "red" },
      message: "CODEX NOT FOUND"
    });
    return { ok: false };
  }

  const cacheTarget = (info) => {
    if (!info || !info.exe || (config.codexExecutable && config.codexExecutable !== "auto")) return;
    saveConfig({
      cachedCodexTarget: {
        kind: info.kind,
        family: info.family || "",
        appId: info.appId || "",
        exe: info.exe,
        version: info.version || ""
      }
    });
  };

  if (!targetInfo.fromCache) {
    cacheTarget(targetInfo);
  }

  sendStatus({
    log: {
      msg: `SPAWNING CODEX (${targetInfo.kind.toUpperCase()})`,
      status: "LAUNCH",
      tone: "ok"
    }
  });

  try {
    if (config.bootOverlay?.enabled) syncBootOverlayDaemon(config, { primeOnLaunch: true });
    await launchCodexWithCdp(targetInfo, config.cdpPort);
  } catch (err) {
    let recovered = false;
    if (targetInfo.fromCache) {
      saveConfig({ cachedCodexTarget: null });
      const freshTarget = await resolveCodexTarget(config, { bypassCache: true });
      if (freshTarget && freshTarget.exe) {
        try {
          await launchCodexWithCdp(freshTarget, config.cdpPort);
          cacheTarget(freshTarget);
          recovered = true;
        } catch (_retryErr) {}
      }
    }
    if (!recovered) {
      lastFailureNotice = `拉起 Codex 失败：${err.message}`;
      sendStatus({
        mode: "fallback-preview",
        codexConnected: false,
        log: { msg: `LAUNCH ERROR: ${err.message}`, status: "FAIL", tone: "red" },
        message: "CODEX LAUNCH FAILED"
      });
      return { ok: false };
    }
  }

  // 3. 等待 Codex CDP 渲染进程就绪、水合完成并注入皮肤
  const targets = await waitForCdpPage(config.cdpPort, 25000);
  if (!targets) {
    if (trace) trace.clientState = "timeout";
    lastFailureNotice = `已尝试拉起 Codex，但等待 ${config.cdpPort} 调试端口超时。请先在托盘或任务管理器中彻底关闭已有 ChatGPT.exe / Codex.exe 后重试。`;
    sendStatus({
      mode: "fallback-preview",
      codexConnected: false,
      log: { msg: `CDP TIMEOUT ON PORT ${config.cdpPort}`, status: "TIMEOUT", tone: "warn" },
      message: "CDP PORT NOT EXPOSED"
    });
    return { ok: false };
  }

  sendStatus({
    codexConnected: true,
    log: { msg: `CDP BRIDGE PORT ${config.cdpPort} READY`, status: "OK", tone: "ok" }
  });

  await applyStartupSkin(trace);
  const hydration = await waitForCodexHydrated(config.cdpPort, 10000);
  if (trace) {
    trace.clientState = hydration.hydrated ? "ready" : "hydration-timeout";
    if (hydration.hydrated) trace.clientReadyMs = Math.round(performance.now() - trace.started);
  }
  if (!hydration.skinned && !rollbackPending && config.skin.enabled) {
    await applyStartupSkin(trace);
  }
  if (rollbackPending) {
    lastFailureNotice="客户端已启动，但换肤失败。已尝试还原界面，请在工作台重新应用。";
    return {ok:false};
  }
  startTargetWatcher();
  return { ok: true };
}

function createWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  const width = Math.min(960, area.width);
  const height = Math.min(540, area.height);
  mainWindow = new BrowserWindow({
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    width,
    height,
    icon: APP_ICON,
    title: "星幕开屏视频预览",
    autoHideMenuBar: true,
    backgroundColor: "#000000",
    show: false,
    webPreferences: {
      autoplayPolicy: "no-user-gesture-required",
      backgroundThrottling: !isSmokeTest,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event) => event.preventDefault());
  mainWindow.loadFile(path.join(__dirname, "smoke-video.html"), {
    query: { video: smokeChoice, muted: isSmokeTest ? "1" : "0" }
  });

  if (isSmokeTest) {
    mainWindow.webContents.once("did-finish-load", async () => {
      try {
        mainWindow.webContents.setAudioMuted(true);
        mainWindow.showInactive();
        const playback = await mainWindow.webContents.executeJavaScript(`new Promise((resolve) => {
          const deadline = performance.now() + 21000;
          let sawVideo = false;
          const timer = setInterval(() => {
            const video = document.getElementById('smoke-video');
            sawVideo ||= Boolean(video && video.currentTime > 0 && !video.paused);
            const complete = sawVideo && video?.ended &&
              video.getAttribute('src') === ${JSON.stringify(smokeStartupPath)} &&
              video.videoWidth === 1920 && video.videoHeight === 1080;
            if (complete || performance.now() >= deadline) {
              clearInterval(timer);
              resolve({
                ok: Boolean(complete),
                sawVideo,
                videoWidth: video?.videoWidth,
                videoHeight: video?.videoHeight,
                videoTime: video?.currentTime,
                videoError: video?.error?.message
              });
            }
          }, 30);
        })`);
        console.log("ELECTRON_SMOKE=" + JSON.stringify(playback));
        app.exit(playback.ok ? 0 : 1);
      } catch (err) {
        console.error("ELECTRON_SMOKE_FAIL:", err);
        app.exit(1);
      }
    });
  } else {
    mainWindow.once("ready-to-show", () => {
      mainWindow.show();
      mainWindow.focus();
    });
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function rotateRandomThemeNow({ onlyIfAuto = false, source = "manual", skipIfSame = false } = {}) {
  const config = loadConfig();
  if (onlyIfAuto && (config.autoRandomTheme !== true || config.skin?.enabled === false)) return null;
  if ((onlyIfAuto || source === "timer") && normalizeDayNightConfig(config.dayNight).mode !== "off") return null;
  if (source === "timer" && (isDemoMode || config.skin?.enabled === false || livePreviewDirty || directLaunchInProgress)) {
    return null;
  }
  const picked = pickNextRotationCandidate({
    skinThemes: SKIN_THEMES,
    themeLibrary: config.themeLibrary,
    scope: config.autoRotateScope,
    currentSkin: { ...config.skin, theme: resolveSkinTheme(config.skin).id },
    isWallpaperAvailable: getFileMtimeMs,
    normalizePreset,
    normalizePathKey: materialPathKey,
    fallbackToBuiltin: source !== "timer",
    skipIfSame: skipIfSame || source === "timer"
  });
  if (!picked.candidate) return null;
  livePreviewDirty = false;
  const nextConfig = saveConfig({
    skin: {
      ...config.skin,
      ...picked.candidate.skinPatch
    },
    skinUndo: null
  });
  updateTrayState(nextConfig);
  notifyExternalSkinChanged(nextConfig);
  if (currentStatus.codexConnected) {
    void queueSkinOperation(() => injectConfiguredSkin(true))
      .then(() => notifyExternalSkinChanged(loadConfig()))
      .catch(() => {});
  }
  return picked.candidate;
}

function maybeRotateRandomThemeOnLaunch() {
  return rotateRandomThemeNow({ onlyIfAuto: true, source: "launch" });
}

function clearAutoRotateTimer() {
  if (autoRotateTimer) {
    clearInterval(autoRotateTimer);
    autoRotateTimer = null;
  }
}

function syncAutoRotateTimer(config = loadConfig()) {
  clearAutoRotateTimer();
  if (safeMode || isSmokeTest || isDemoMode || watcherTimer === "stopped") return;
  const minutes = normalizeAutoRotateMinutes(config.autoRotateMinutes);
  if (minutes <= 0) return;
  autoRotateTimer = setInterval(() => {
    rotateRandomThemeNow({ source: "timer", skipIfSame: true });
  }, minutes * 60 * 1000);
}

function setAutoRotateMinutes(minutes) {
  const normalized = normalizeAutoRotateMinutes(minutes);
  const current = loadConfig();
  const patch = { autoRotateMinutes: normalized };
  if (normalized > 0) {
    const dn = normalizeDayNightConfig(current.dayNight);
    if (dn.mode !== "off") {
      patch.dayNight = { ...dn, mode: "off" };
      clearDayNightWatcher();
    }
  }
  const next = saveConfig(patch);
  syncAutoRotateTimer(next);
  updateTrayState(next);
  publishLaunchPreferences(next);
  return next;
}

function toggleSkinEnabledNow() {
  const config = loadConfig();
  return applyExternalSkinAndSync({ enabled: config.skin?.enabled === false });
}

let quickWindow = null;
function openQuickPicker() {
  if (safeMode || quitting || isDemoMode || livePreviewDirty) return;
  if (quickWindow && !quickWindow.isDestroyed()) { quickWindow.close(); return; }
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width=Math.min(680,area.width), height=Math.min(448,area.height);
  const win = quickWindow = new BrowserWindow({
    width,height,x:area.x+Math.round((area.width-width)/2),y:area.y+Math.round((area.height-height)/2),
    show:false,frame:false,resizable:false,skipTaskbar:true,alwaysOnTop:true,backgroundColor:"#111522",
    webPreferences:{preload:path.join(__dirname,"quick-picker-preload.js"),sandbox:true,contextIsolation:true,nodeIntegration:false}
  });
  win.webContents.setWindowOpenHandler(()=>({action:"deny"}));
  win.webContents.on("will-navigate",event=>event.preventDefault());
  win.once("ready-to-show",()=>{if(!win.isDestroyed())win.show()});
  win.on("blur",()=>{if(!win.isDestroyed())win.close()});
  win.on("closed",()=>{if(quickWindow===win)quickWindow=null});
  win.loadFile(path.join(__dirname,"quick-picker.html")).catch(()=>{if(!win.isDestroyed())win.close()});
}
function unregisterGlobalShortcuts() {
  if (!app.isReady()) return;
  if (quickWindow && !quickWindow.isDestroyed()) quickWindow.close();
  try { globalShortcut.unregister(GLOBAL_SHORTCUTS.picker); } catch {}
  try { globalShortcut.unregister(GLOBAL_SHORTCUTS.toggleSkin); } catch {}
  try { globalShortcut.unregister(GLOBAL_SHORTCUTS.randomTheme); } catch {}
}

function syncGlobalShortcuts(config = loadConfig()) {
  unregisterGlobalShortcuts();
  Object.assign(GLOBAL_SHORTCUTS,validatedKeys(config.shortcutKeys)||DEFAULT_KEYS);
  if (!app.isReady() || safeMode || isSmokeTest || isDemoMode || config.globalShortcutsEnabled !== true) {
    globalShortcutState = { enabled: false, toggleSkin: false, randomTheme: false };
    return globalShortcutState;
  }
  let toggleOk = false;
  let randomOk = false;
  try {
    toggleOk = globalShortcut.register(GLOBAL_SHORTCUTS.toggleSkin, () => {
      void toggleSkinEnabledNow().catch(() => {});
    });
  } catch {}
  try {
    randomOk = globalShortcut.register(GLOBAL_SHORTCUTS.randomTheme, () => {
      rotateRandomThemeNow({ source: "shortcut" });
    });
  } catch {}
  globalShortcutState = { enabled: true, toggleSkin: Boolean(toggleOk), randomTheme: Boolean(randomOk) };
  try { globalShortcutState.picker=globalShortcut.register(GLOBAL_SHORTCUTS.picker,openQuickPicker); } catch { globalShortcutState.picker=false; }
  return globalShortcutState;
}

function applyDayNightIfNeeded({ force = false, config = loadConfig() } = {}) {
  const dn = normalizeDayNightConfig(config.dayNight);
  if (dn.mode === "off" || safeMode || isSmokeTest || isDemoMode) {
    lastDayNightPeriod = null;
    return null;
  }
  if (!force && (config.skin?.enabled === false || livePreviewDirty || directLaunchInProgress)) return null;
  const period = resolveDayNightPeriod({
    mode: dn.mode,
    dayStartHour: dn.dayStartHour,
    nightStartHour: dn.nightStartHour,
    systemDark: nativeTheme.shouldUseDarkColors
  });
  if (!period || (!force && period === lastDayNightPeriod)) return null;
  const resolved = resolveThemeRefSkinPatch(period === "night" ? dn.nightThemeRef : dn.dayThemeRef, {
    skinThemes: SKIN_THEMES,
    themeLibrary: config.themeLibrary,
    isWallpaperAvailable: getFileMtimeMs,
    normalizePreset
  });
  lastDayNightPeriod = period;
  if (!resolved) return null;

  const curSkin = config.skin || {};
  const nextPatch = resolved.skinPatch;
  const curBg = curSkin.customBackground ? materialPathKey(curSkin.customBackground) : "";
  const nextBg = nextPatch.customBackground ? materialPathKey(nextPatch.customBackground) : "";
  const sameFraming = JSON.stringify(curSkin.framing || null) === JSON.stringify(nextPatch.framing || null);
  const alreadyMatches = curSkin.enabled !== false &&
    resolveSkinTheme(curSkin).id === nextPatch.theme &&
    curBg === nextBg &&
    String(curSkin.accentColor || "").toLowerCase() === String(nextPatch.accentColor || "").toLowerCase() &&
    sameFraming;
  if (alreadyMatches) {
    return { period, label: resolved.label, unchanged: true };
  }

  livePreviewDirty = false;
  const nextConfig = saveConfig({
    skin: { ...curSkin, ...nextPatch },
    skinUndo: null
  });
  updateTrayState(nextConfig);
  notifyExternalSkinChanged(nextConfig);
  if (currentStatus.codexConnected) {
    void queueSkinOperation(() => injectConfiguredSkin(true))
      .then(() => notifyExternalSkinChanged(loadConfig()))
      .catch(() => {});
  }
  return { period, label: resolved.label };
}

function onNativeThemeUpdated() {
  applyDayNightIfNeeded({ force: false });
}

function clearDayNightWatcher() {
  if (dayNightTimer) {
    clearInterval(dayNightTimer);
    dayNightTimer = null;
  }
  nativeTheme.removeListener("updated", onNativeThemeUpdated);
}

function syncDayNightWatcher(config = loadConfig(), { applyNow = false } = {}) {
  clearDayNightWatcher();
  if (safeMode || isSmokeTest || isDemoMode || watcherTimer === "stopped") return;
  const dn = normalizeDayNightConfig(config.dayNight);
  if (dn.mode === "off") {
    lastDayNightPeriod = null;
    return;
  }
  if (dn.mode === "system") {
    nativeTheme.on("updated", onNativeThemeUpdated);
  } else if (dn.mode === "schedule") {
    dayNightTimer = setInterval(() => {
      applyDayNightIfNeeded({ force: false });
    }, 60 * 1000);
  }
  if (applyNow) {
    applyDayNightIfNeeded({ force: true, config });
  }
}

let pressureTimer, memoryLow=false;
let lastScene="";
function sceneState(config=loadConfig()) {
  const settings=scenes.options(config.workbenchScene);
  return {settings,active:scenes.resolve(settings,powerOnBattery)};
}
async function syncScene(config=loadConfig(),requested=false){
  const state=sceneState(config);
  const changed=lastScene!==state.active;
  if(!requested && !changed)return state;
  const changePower=(lastScene==="eco")!==(state.active==="eco");
  lastScene=state.active;
  if(themeWindow && !themeWindow.isDestroyed())themeWindow.webContents.send("studio:scene-changed",state);
  if(changed)clearCachedSkinPayload();
  if(changePower&&requested&&!safeMode&&!quitting&&config.bootOverlay?.enabled)syncBootOverlayDaemon(config);
  if(!changed || !config.skin?.enabled || safeMode || quitting || rollbackPending || pendingClient ||
      isDemoMode || isSmokeTest || powerScreenLocked || !currentStatus.codexConnected || !currentStatus.skinInjected) return state;
  if(livePreviewDirty) return {...state,deferred:true};
  try {
    const result=await queueSkinOperation(()=>{
      // A manual restore, update warning or failed operation may have happened
      // while this clock/battery change was waiting its turn.
      if(livePreviewDirty||rollbackPending||pendingClient||powerScreenLocked||!currentStatus.skinInjected||
         sceneState().active!==state.active)return {waiting:true};
      return injectConfiguredSkin(true);
    });
    if(!result?.ok)return {...state,deferred:true};
  }catch{return {...state,deferred:true};}
  return state;
}
function checkScene(){
  if(!powerScreenLocked && !quitting && !safeMode)void syncScene().catch(()=>{});
}
function checkMemoryPressure(){
  const free=require("node:os").freemem();
  const low=perfMode==="auto" && free < (memoryLow ? 1536 : 1024)*1024**2;
  if(low===memoryLow)return;
  memoryLow=low;
  if(low)clearCachedSkinPayload();
  if(powerMonitorWired)syncVideoPowerAcrossTargets();
}
function powerSaverActive(config) {
  if(perfMode==="auto" && (memoryLow || powerScreenLocked || powerOnBattery))return true;
  return config.videoPowerSaver !== false && (powerScreenLocked || powerOnBattery);
}
function isVideoPowerPaused(config = loadConfig()) {
  return scenes.resolve(config.workbenchScene,powerOnBattery)==="eco" || powerSaverActive(config);
}

function pushVideoPowerStateToCodex(config = loadConfig()) {
  if (!currentStatus.codexConnected || isDemoMode || isSmokeTest) return;
  const paused = isVideoPowerPaused(config);
  void evaluateOnPort(
    config.cdpPort,
    `window.__mossVideoPowerPaused = ${paused}; document.dispatchEvent(new Event('moss-video-state'));`
  ).catch(() => {});
}

function syncVideoPowerAcrossTargets(config = loadConfig()) {
  pushVideoPowerStateToCodex(config);
  syncBootOverlayDaemon(config);
}

function onPowerLockOrSuspend() {
  powerScreenLocked = true;
  syncVideoPowerAcrossTargets();
}

function onPowerUnlockOrResume() {
  powerScreenLocked = false;
  checkScene();
  syncVideoPowerAcrossTargets();
  if (watcherPausedForLock && watcherTimer !== "stopped") {
    watcherPausedForLock = false;
    startTargetWatcher();
  }
}

function onPowerBattery() {
  powerOnBattery = true;
  checkScene();
  syncVideoPowerAcrossTargets();
}

function onPowerAc() {
  powerOnBattery = false;
  checkScene();
  syncVideoPowerAcrossTargets();
}

function setupPowerMonitor() {
  if (powerMonitorWired || safeMode || isSmokeTest || isDemoMode || !powerMonitor) return;
  powerMonitorWired = true;
  try {
    powerOnBattery = typeof powerMonitor.isOnBatteryPower === "function" ? powerMonitor.isOnBatteryPower() : false;
  } catch {
    powerOnBattery = false;
  }
  lastScene=sceneState().active;
  pressureTimer=setInterval(()=>{checkMemoryPressure();checkScene();},15000);
  pressureTimer.unref();
  checkMemoryPressure();
  powerMonitor.on("lock-screen", onPowerLockOrSuspend);
  powerMonitor.on("suspend", onPowerLockOrSuspend);
  powerMonitor.on("unlock-screen", onPowerUnlockOrResume);
  powerMonitor.on("resume", onPowerUnlockOrResume);
  powerMonitor.on("on-battery", onPowerBattery);
  powerMonitor.on("on-ac", onPowerAc);
}

function teardownPowerMonitor() {
  clearInterval(pressureTimer);
  if (!powerMonitorWired || !powerMonitor) return;
  powerMonitorWired = false;
  powerMonitor.removeListener("lock-screen", onPowerLockOrSuspend);
  powerMonitor.removeListener("suspend", onPowerLockOrSuspend);
  powerMonitor.removeListener("unlock-screen", onPowerUnlockOrResume);
  powerMonitor.removeListener("resume", onPowerUnlockOrResume);
  powerMonitor.removeListener("on-battery", onPowerBattery);
  powerMonitor.removeListener("on-ac", onPowerAc);
}

async function launchCodexDirectly() {
  if (safeMode || quitting || directLaunchInProgress) return;
  directLaunchInProgress = true;
  if (!isDemoMode) maybeRotateRandomThemeOnLaunch();
  const trace = beginStartupTrace({ directLaunch: true });
  try {
    let result;
    try { result = await orchestrateCodexConnection({ trace }); }
    finally { bootOverlayDaemon.finishClientWait(); }
    if (result && result.needsRestart) {
      const parentWin = themeWindow && !themeWindow.isDestroyed() ? themeWindow : undefined;
      await dialog.showMessageBox(parentWin, {
        type: "info",
        buttons: ["知道了"],
        title: "星幕皮肤工作台",
        message: "检测到 Codex / ChatGPT 已在后台运行，但未开启调试端口。",
        detail: "当前会话将保持运行。请保存工作并自行退出客户端，然后从星幕启动以加载皮肤。"
      });
        storeStartupTrace(trace, "kept-current");
        return;
    }
    if (result && result.ok) {
      storeStartupTrace(trace, "completed");
      return;
    }
    storeStartupTrace(trace, "failed");
    if (lastFailureNotice) {
      await dialog.showMessageBox({
        type: "warning",
        buttons: ["确定"],
        title: "星幕皮肤工作台提示",
        message: lastFailureNotice
      });
    }
  } catch (err) {
    storeStartupTrace(trace, "failed");
    await dialog.showMessageBox({
      type: "warning",
      buttons: ["确定"],
      title: "星幕皮肤工作台提示",
      message: `启动失败：${err.message}`
    });
  } finally {
    directLaunchInProgress = false;
  }
}

function applySkinConfigAndSync(skinPatch, action, profile = {}) {
  return queueSkinOperation(async () => {
    livePreviewDirty = false;
    const { skin: before, skinUndo } = loadConfig();
    if (action === "undo") {
      if (!skinUndo || JSON.stringify(before) !== skinUndo.after) return "stale";
      if (skinUndo.before.customBackground && !getFileMtimeMs(skinUndo.before.customBackground)) return "missing";
      skinPatch = skinUndo.before;
    }
    const after = JSON.stringify({ ...before, ...skinPatch });
    const undo = action === "undo" ? null : JSON.stringify(before) === after ? skinUndo :
      action === "remember" ? { before, after } : null;
    if (action === "remember" && !skinPatch.customBackground && skinPatch.framing) {
      const look = normalizePreset(skinPatch.framing);
      if (look && look.id === skinPatch.theme) {
        profile = { ...profile, builtinLooks: { ...loadConfig().builtinLooks, [look.id]: look } };
      }
    }
    const next = saveConfig({ ...profile, skin: skinPatch, skinUndo: undo });
    if (profile.bootOverlay) { syncBootOverlayDaemon(next); publishLaunchPreferences(next); }
    updateTrayState();
    try {
      const result = next.skin.enabled
        ? await injectConfiguredSkin(true)
        : await removeConfiguredSkin();
      if (result.waiting) return "saved";
      if (result.partial) return "partial";
      return result.ok ? "applied" : "failed";
    } catch (_err) {
      return "failed";
    }
  });
}

function notifyExternalSkinChanged(config = loadConfig()) {
  if (!themeWindow || themeWindow.isDestroyed()) return;
  const { skin, skinUndo } = config;
  const customExists = Boolean(getFileMtimeMs(skin.customBackground));
  themeWindow.webContents.send("theme-preview:external-skin-changed", {
    id: resolveSkinTheme(skin).id,
    enabled: skin.enabled,
    accent: skin.accentColor,
    framing: skin.framing,
    custom: customExists ? pathToFileURL(skin.customBackground).href : "",
    wallpaperMissing: !customExists ? skin.customBackground || "" : "",
    canUndo: skinUndo?.after === JSON.stringify(skin),
    applied: appliedSkin
  });
}

async function applyExternalSkinAndSync(skinPatch) {
  const result = await applySkinConfigAndSync(skinPatch);
  notifyExternalSkinChanged(loadConfig());
  return result;
}

function selectBuiltInSkin(id) {
  const saved = normalizePreset(loadConfig().builtinLooks?.[id]);
  const look = saved?.id === id ? saved : null;
  const theme = SKIN_THEMES[id];
  return applyExternalSkinAndSync({
    enabled: true, theme: id, accentColor: look?.accent || theme.defaultAccent, customBackground: "", framing: look
  });
}

function resolveWindowBounds(saved, fallback, minWidth, minHeight) {
  const primary = screen.getPrimaryDisplay().workArea;
  fallback = { ...fallback, width: Math.min(primary.width, fallback.width), height: Math.min(primary.height, fallback.height) };
  if (!saved || typeof saved !== "object") return fallback;
  const rawW = Number(saved.width);
  const rawH = Number(saved.height);
  if (!Number.isFinite(rawW) || !Number.isFinite(rawH) || rawW < minWidth || rawH < minHeight) {
    return fallback;
  }
  const hasPos = Number.isFinite(saved.x) && Number.isFinite(saved.y);
  const area = hasPos
    ? screen.getDisplayMatching({ x: Math.round(saved.x), y: Math.round(saved.y), width: Math.round(rawW), height: Math.round(rawH) }).workArea
    : screen.getPrimaryDisplay().workArea;
  const width = Math.min(area.width, Math.max(minWidth, Math.round(rawW)));
  const height = Math.min(area.height, Math.max(minHeight, Math.round(rawH)));
  const result = { width, height, isMaximized: saved.isMaximized === true };
  if (hasPos) {
    result.x = Math.min(area.x + area.width - width, Math.max(area.x, Math.round(saved.x)));
    result.y = Math.min(area.y + area.height - height, Math.max(area.y, Math.round(saved.y)));
  }
  return result;
}

function attachWindowBoundsPersistence(win, configKey, minWidth, minHeight) {
  win.webContents.on("will-attach-webview", event => event.preventDefault());
  win.webContents.on("render-process-gone", (_, details) => {
    if (details.reason !== "crashed" && details.reason !== "oom") return;
    if (win.lastRecovery && Date.now() - win.lastRecovery < 60000) return;
    win.lastRecovery = Date.now();
    clearCachedSkinPayload();
    setTimeout(() => {
      if (!win.isDestroyed() && win.webContents.getURL().startsWith("file:")) win.webContents.reload();
    }, 800);
  });
  let boundsSaveTimer = null;
  const persistBounds = () => {
    if (!win || win.isDestroyed() || win.isMinimized()) return;
    const normal = win.getNormalBounds();
    const nextBounds = {
      x: normal.x,
      y: normal.y,
      width: Math.max(minWidth, normal.width),
      height: Math.max(minHeight, normal.height),
      isMaximized: win.isMaximized()
    };
    const prev = loadConfig()[configKey] || {};
    if (
      prev.x === nextBounds.x &&
      prev.y === nextBounds.y &&
      prev.width === nextBounds.width &&
      prev.height === nextBounds.height &&
      prev.isMaximized === nextBounds.isMaximized
    ) {
      return;
    }
    saveConfig({ [configKey]: nextBounds });
  };
  const scheduleBoundsSave = () => {
    clearTimeout(boundsSaveTimer);
    boundsSaveTimer = setTimeout(persistBounds, 250);
  };
  win.on("resize", scheduleBoundsSave);
  win.on("move", scheduleBoundsSave);
  win.on("maximize", scheduleBoundsSave);
  win.on("unmaximize", scheduleBoundsSave);
  win.on("close", () => {
    clearTimeout(boundsSaveTimer);
    persistBounds();
  });
  win.on("closed", () => clearTimeout(boundsSaveTimer));
}

function openThemePreview() {
  if (themeWindow && !themeWindow.isDestroyed()) {
    themeWindow.show();
    themeWindow.focus();
    return;
  }
  const bounds = resolveWindowBounds(loadConfig().workbenchBounds, { width: 1120, height: 760, isMaximized: false }, 760, 600);
  themeWindow = new BrowserWindow({
    title: "星幕皮肤工作台",
    icon: APP_ICON,
    ...(Number.isFinite(bounds.x) && Number.isFinite(bounds.y) ? { x: bounds.x, y: bounds.y } : {}),
    width: bounds.width,
    height: bounds.height,
    minWidth: Math.min(bounds.width, 760),
    minHeight: Math.min(bounds.height, 600),
    autoHideMenuBar: true,
    backgroundColor: "#0e0b16",
    titleBarStyle: "hidden",
    frame:false,
    webPreferences: {
      preload: path.join(__dirname, "theme-preview-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  if (bounds.isMaximized) themeWindow.maximize();
  attachWindowBoundsPersistence(themeWindow, "workbenchBounds", 760, 600);
  themeWindow.on("close", () => {
    flushPendingDrafts();
    void revertLivePreviewIfDirty().catch(() => {});
  });
  themeWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  themeWindow.webContents.on("will-navigate", (event) => event.preventDefault());
  themeWindow.on("closed", () => {
    clearCachedSkinPayload();
    themeWindow = null;
  });
  themeWindow.loadFile(path.join(__dirname, "theme-preview.html"));
}

function openCommunityGallery() {
  if (communityWindow && !communityWindow.isDestroyed()) {
    communityWindow.show();
    communityWindow.focus();
    return;
  }
  const bounds = resolveWindowBounds(loadConfig().communityBounds, { width: 980, height: 720, isMaximized: false }, 540, 480);
  communityWindow = new BrowserWindow({
    title: "星幕社区图库",
    icon: APP_ICON,
    ...(Number.isFinite(bounds.x) && Number.isFinite(bounds.y) ? { x: bounds.x, y: bounds.y } : {}),
    width: bounds.width,
    height: bounds.height,
    minWidth: Math.min(bounds.width, 540),
    minHeight: Math.min(bounds.height, 480),
    autoHideMenuBar: true,
    backgroundColor: "#0e0b16",
    titleBarStyle: "hidden",
    frame:false,
    webPreferences: {
      preload: path.join(__dirname, "community-gallery-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  if (bounds.isMaximized) communityWindow.maximize();
  attachWindowBoundsPersistence(communityWindow, "communityBounds", 540, 480);
  communityWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  communityWindow.webContents.on("will-navigate", (event) => event.preventDefault());
  communityWindow.on("closed", () => { communityWindow = null; });
  communityWindow.loadFile(path.join(__dirname, "community-gallery.html"));
}

function sendGalleryUpdate(channel, payload) {
  for (const win of [communityWindow, themeWindow]) {
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, payload);
  }
}
function notifyCommunityGallerySaved(config = loadConfig()) {
  if (!communityWindow && !themeWindow) return;
  const entries = Array.isArray(config.themeLibrary) ? config.themeLibrary : [];
  const saved = [];
  const missing = [];
  for (const entry of entries) {
    if (!entry?.communityId) continue;
    if (getFileMtimeMs(entry.wallpaper)) saved.push(entry.communityId);
    else missing.push(entry.communityId);
  }
  sendGalleryUpdate("community-gallery:sync-saved", { saved, missing });
}

const loginStart=require("./login-start.cjs")(shell,
  path.join(app.getPath("appData"),"Microsoft","Windows","Start Menu","Programs","Startup"),
  process.env.PORTABLE_EXECUTABLE_FILE||process.execPath);
function loginState(){
  try{
    return {autoStartTray:loginStart.read() || app.getLoginItemSettings({path:process.execPath,args:["--tray"]}).openAtLogin};
  }catch{return {autoStartTray:false,loginError:true};}
}
function applyAutoStartSetting(enabled){
  if(!app.isPackaged||process.platform!=="win32")throw Error("仅支持 Windows 正式版");
  const old={path:process.execPath,args:["--tray"]};
  loginStart.read();
  if(app.getLoginItemSettings(old).openAtLogin)app.setLoginItemSettings({...old,openAtLogin:false});
  loginStart.set(enabled);
}

function resolveUnpackedPath(relPath) {
  const normalizedRel = String(relPath || "").replace(/^[\\/]+/, "");
  if (app.isPackaged) {
    const unpacked = path.join(path.dirname(ROOT_DIR), "app.asar.unpacked", normalizedRel);
    if (fs.existsSync(unpacked)) return unpacked;
  }
  return path.join(ROOT_DIR, normalizedRel);
}

const bootOverlayDaemon = createBootOverlayDaemonController({
  rootDir: ROOT_DIR,
  isPackaged: () => app.isPackaged,
  getUserDataPath: () => app.getPath("userData"),
  resolveUnpackedPath,
  builtinStartupVideos: BUILTIN_STARTUP_VIDEOS,
  builtinStartupId,
  getFileMtimeMs,
  materialPathKey,
  loadConfig,
  shouldSuppressDaemon: () => safeMode || isSmokeTest || isDemoMode || watcherTimer === "stopped",
  isPowerPaused: () => isVideoPowerPaused(loadConfig())
});

const getBootOverlayExePath = () => bootOverlayDaemon.getExePath();
const getBootOverlayLogPath = () => bootOverlayDaemon.getLogPath();
const resolveOverlayVideoInfo = (config) => bootOverlayDaemon.resolveOverlayVideoInfo(config);
const resolveOverlayAppVideoInfo = (config, appEntry, globalVideoPath) =>
  bootOverlayDaemon.resolveOverlayAppVideoInfo(config, appEntry, globalVideoPath);
const buildBootOverlayStatus = (config) => bootOverlayDaemon.buildStatus(config);
const stopBootOverlayDaemon = () => bootOverlayDaemon.stop();
const syncBootOverlayDaemon = (config, extra) => bootOverlayDaemon.sync(config, extra);

function launchPreferences({ autoRandomTheme, autoStartTray, videoPowerSaver, cdpPort, autoRotateMinutes, autoRotateScope, globalShortcutsEnabled, shortcutKeys, focusDim, focusStrength, focusSeconds, dayNight, bootOverlay, themeLibrary }) {
  const normalizedDayNight = normalizeDayNightConfig(dayNight);
  const refOpts = {
    skinThemes: SKIN_THEMES,
    themeLibrary,
    isWallpaperAvailable: getFileMtimeMs,
    normalizePreset
  };
  return {
    autoRandomTheme: autoRandomTheme === true, ...loginState(),
    videoPowerSaver: videoPowerSaver !== false,
    cdpPort: bounded(cdpPort, 1024, 65535, 9229),
    autoRotateMinutes: normalizeAutoRotateMinutes(autoRotateMinutes),
    autoRotateScope: normalizeAutoRotateScope(autoRotateScope),
    globalShortcutsEnabled: globalShortcutsEnabled === true,
    globalShortcutStatus: { ...globalShortcutState }, pendingClient,
    focusDim: focusDim === true, focusStrength:bounded(focusStrength,10,75,38), focusSeconds:bounded(focusSeconds,5,300,15),shortcutKeys:validatedKeys(shortcutKeys)||DEFAULT_KEYS,
    dayNight: normalizedDayNight,
    dayNightActivePeriod: resolveDayNightPeriod({
      ...normalizedDayNight,
      systemDark: nativeTheme.shouldUseDarkColors
    }),
    dayNightMissing: {
      day: !resolveThemeRefSkinPatch(normalizedDayNight.dayThemeRef, refOpts),
      night: !resolveThemeRefSkinPatch(normalizedDayNight.nightThemeRef, refOpts)
    },
    bootOverlay: normalizeBootOverlayConfig(bootOverlay) };
}

function publishLaunchPreferences(config) {
  if (themeWindow && !themeWindow.isDestroyed()) {
    themeWindow.webContents.send("theme-preview:launch-preferences-changed", launchPreferences(config));
  }
}

function syncRecoveredSettings(config) {
  syncAutoRotateTimer(config);
  syncGlobalShortcuts(config);
  syncDayNightWatcher(config, { applyNow: false });
  syncBootOverlayDaemon(config);
  pushVideoPowerStateToCodex(config);
  updateTrayState(config);
  publishLaunchPreferences(config);
  // Importing a theme backup must not change Windows login settings.
  if (currentStatus.codexConnected) {
    const sync = config.skin.enabled ? performSkinInjection(true) : performSkinRemoval();
    sync.catch(() => {});
  }
}

const trayController = createTrayController({
  app,
  dialog,
  Menu,
  Tray,
  nativeImage,
  appIconPath: APP_ICON,
  skinThemes: SKIN_THEMES,
  overlayApps: OVERLAY_APPS,
  loadConfig,
  saveConfig,
  getCurrentStatus: () => currentStatus,
  resolveSkinTheme,
  normalizePreset,
  getFileMtimeMs,
  materialPathKey,
  normalizeBootOverlayConfig,
  mergeBootOverlayConfig,
  normalizeAutoRotateMinutes,
  syncBootOverlayDaemon,
  publishLaunchPreferences,
  launchCodexDirectly,
  openThemePreview,
  rotateRandomThemeNow,
  setAutoRotateMinutes,
  selectBuiltInSkin,
  copyLocalMedia,
  applyExternalSkinAndSync,
  performSkinInjection
});

function updateTrayState(config = loadConfig()) {
  trayController.updateTrayState(config);
}

function rebuildTrayMenu(config = loadConfig()) {
  trayController.rebuildTrayMenu(config);
}

function setupTray() {
  trayController.setupTray();
}

async function revertLivePreviewIfDirty() {
  if (!livePreviewDirty) return "clean";
  livePreviewDirty = false;
  if (!currentStatus.codexConnected) return "reverted";
  const cfg = loadConfig();
  if (cfg.skin.enabled) {
    await performSkinInjection(true);
  } else {
    await performSkinRemoval();
  }
  return "reverted";
}

async function importStartupChoice(media){
    const hash=require("crypto").createHash("sha256");
    for await(const chunk of fs.createReadStream(media.file))hash.update(chunk);
    return saveStartupChoice({startupVideo:media.file,startupVideoName:media.name,clipIdentity:"video-"+hash.digest("hex")});
}
function saveStartupChoice(patch) {
    const cfg=loadConfig(),choice=builtinStartupId(patch.builtinStartupVideo||cfg.builtinStartupVideo);
    const clips={...cfg.builtinClipSettings};
    const {clipStart,clipEnd,speed,fadeIn,fadeOut,volume}=normalizeBootOverlayConfig(cfg.bootOverlay);
    const previous=cfg.startupVideo?(cfg.clipIdentityPath===cfg.startupVideo?cfg.clipIdentity:null):builtinStartupId(cfg.builtinStartupVideo);
    if(previous){
      delete clips[previous];clips[previous]={clipStart,clipEnd,speed,fadeIn,fadeOut,volume};
    }
    const savedClip=clips[patch.clipIdentity||choice]||{clipStart:0,clipEnd:0,speed:100,fadeIn:100,fadeOut:650,volume};
    const cut={};
    for(const k of ["clipStart","clipEnd","speed","fadeIn","fadeOut","volume"])if(Number.isFinite(savedClip[k]))cut[k]=savedClip[k];
    return saveConfig({ ...patch,clipIdentity:patch.clipIdentity||"",clipIdentityPath:patch.startupVideo||"",builtinClipSettings:Object.fromEntries(Object.entries(clips).slice(-64)),bootOverlay:mergeBootOverlayConfig(cfg.bootOverlay,cut) });
}

let pendingClient=null;
function trackClientVersion(product,version) {
  const versions=loadConfig().verifiedVersions||{};
  const before=versions[product];
  if(!before) saveConfig({verifiedVersions:{...versions,[product]:version}});
  else if(before!==version){
    if(pendingClient?.product!==product || pendingClient.version!==version){
      pendingClient={product,before,version};
      publishLaunchPreferences(loadConfig());
    }
    throw require("./client-safety").denied("客户端版本已变化，请在启动配置中确认新版本。");
  } else if(pendingClient?.product===product) pendingClient=null;
}
function registerIpc() {
  require("./client-safety").onVerifiedVersion(trackClientVersion);
  let readingClip=false;
  ipcMain.handle("theme-preview:clip-analysis",async event=>{
    if(!ownedByManager(event)||event.senderFrame!==event.sender.mainFrame||readingClip||quitting)return null;
    readingClip=true;
    try {
      return await require("./clip-media").clipMedia(loadConfig(),CONFIG_PATH,ROOT_DIR,BUILTIN_STARTUP_VIDEOS);
    } catch {return null;}
    finally{readingClip=false;}
  });
  let draftWallpaper = "";
  let cleanupPreview;
  const ownedByManager = (event) => event.sender === themeWindow?.webContents;
  ipcMain.handle("studio:window",(event,action)=>{
    const win=[themeWindow,communityWindow].find(w=>w&&!w.isDestroyed()&&w.webContents===event.sender);
    if(!win||event.senderFrame!==event.sender.mainFrame)return false;
    if(action==="close"){win.close();return false;}
    if(action==="minimize")win.minimize();
    if(action==="maximize")win.isMaximized()?win.unmaximize():win.maximize();
    return win.isMaximized();
  });
  ipcMain.handle("studio:picker",async(event,action,key)=>{
    if(safeMode || quitting || rollbackPending || livePreviewDirty || !quickWindow ||
       quickWindow.isDestroyed() || event.sender!==quickWindow.webContents || event.senderFrame!==event.sender.mainFrame) return null;
    const cfg=loadConfig();
    const builtinStarSet=new Set(normalizeBuiltinStars(cfg.builtinStars, SKIN_THEMES));
    const saved=(cfg.themeLibrary||[]).filter(e=>!e.wallpaper || getFileMtimeMs(e.wallpaper));
    if(action==="list") return [
      ...saved.map(e=>({id:e.key,label:e.name,saved:true,favorite:Boolean(e.favorite),current:!!e.wallpaper&&cfg.skin.customBackground===e.wallpaper,src:e.wallpaper && !/\.(mp4|webm)$/i.test(e.wallpaper)?pathToFileURL(e.wallpaper).href:""})),
      ...Object.entries(SKIN_THEMES).map(([id,t])=>{
        const file=t.wallpaper || (id==="sakura"?path.basename(SKIN_BACKGROUND_PATH):"");
        return {id,label:t.label,favorite:builtinStarSet.has(id),current:!cfg.skin.customBackground&&cfg.skin.theme===id,src:file?"../"+(t.wallpaperFolder||"skin")+"/"+encodeURIComponent(file):""};
      })
    ];
    if(action==="off")return applyExternalSkinAndSync({enabled:false});
    if(typeof key!=="string")return null;
    if(action==="builtin" && Object.hasOwn(SKIN_THEMES,key))return selectBuiltInSkin(key);
    const item=saved.find(e=>e.key===key);
    const preset=item && normalizePreset(item.preset);
    if(action==="saved" && preset && Object.hasOwn(SKIN_THEMES,preset.id))
      return applyExternalSkinAndSync({enabled:true,theme:preset.id,framing:preset,accentColor:preset.accent,customBackground:item.wallpaper||""});
    return null;
  });
  ipcMain.handle("theme-preview:scene",async(event,value)=>{
    if(!ownedByManager(event)||event.senderFrame!==event.sender.mainFrame)return null;
    if(value==null)return sceneState();
    if(!scenes.valid(value) || safeMode || isDemoMode || quitting)return null;
    const next=saveConfig({workbenchScene:scenes.options(value)});
    return syncScene(next,true);
  });
  ipcMain.handle("theme-preview:performance",(event,mode)=>{
    if (!ownedByManager(event)) return null;
    if (["auto","eco","balanced","gpu"].includes(mode)) {
      fs.writeFileSync(perfPath,mode);
      perfMode=mode;
      const wasLow=memoryLow;
      checkMemoryPressure();
      if(wasLow===memoryLow && powerMonitorWired)syncVideoPowerAcrossTargets();
    }
    return {mode:perfMode,eco:perfMode==="eco" || (perfMode==="auto" && powerSaverActive(loadConfig())),decode:app.getGPUFeatureStatus().video_decode};
  });
  ipcMain.handle("theme-preview:safety",(event,key,value)=>{
    if (!ownedByManager(event)) return null;
    if (safety && ["cleanup","next"].includes(key) && typeof value==="boolean") {
      safety.state[key]=value;
      safety.save();
    }
    return {safeMode, ...safety?.state};
  });
  const drafts = new Map(Object.entries(loadConfig().workbenchDrafts || {}).slice(-128));
  let draftTimer;
  function flushDrafts() {
    if (!draftTimer) return;
    clearTimeout(draftTimer);
    draftTimer = undefined;
    try {
      saveConfig({ workbenchDrafts: Object.fromEntries(drafts) });
    } catch (error) {
      console.error("Could not save workbench drafts:", error.message);
    }
  }
  flushPendingDrafts = flushDrafts;
  app.on("before-quit", flushDrafts);
  ipcMain.on("theme-preview:appearance-draft", (event, key, appearance) => {
    if (!ownedByManager(event) || typeof key !== "string" || key.length > 80) return;
    const builtIn = key.startsWith("builtin:") && Object.hasOwn(SKIN_THEMES, key.slice(8));
    const saved = /^library:[a-f\d-]{36}$/i.test(key);
    if (!builtIn && !saved) return;
    const preset = appearance === null ? null : normalizePreset(appearance);
    if (appearance !== null && (!preset || (builtIn && preset.id !== key.slice(8)))) return;
    drafts.delete(key);
    if (preset) drafts.set(key, preset);
    if (drafts.size > 128) drafts.delete(drafts.keys().next().value);
    clearTimeout(draftTimer);
    draftTimer = setTimeout(flushDrafts, 300);
  });
  const ownedByGallery = (event) => event.senderFrame === event.sender.mainFrame &&
    (event.sender === communityWindow?.webContents || ownedByManager(event));
  ipcMain.handle("theme-preview:open-community", (event) => {
    if (ownedByManager(event)) openCommunityGallery();
  });
  ipcMain.handle("community-gallery:preview", (event, id) => {
    if (!ownedByGallery(event) || typeof id !== "string") return false;
    const item = library().find(({ communityId }) => communityId === id);
    if (!item || !getFileMtimeMs(item.wallpaper)) return false;
    const existing = themeWindow && !themeWindow.isDestroyed();
    openThemePreview();
    const contents = themeWindow.webContents;
    const show = () => contents.send("theme-preview:open-saved", item.key);
    if (!existing || contents.isLoadingMainFrame()) contents.once("did-finish-load", show);
    else show();
    return true;
  });
  const catalog = new Map();
  ipcMain.handle("theme-preview:community-list", async (event, offset, query) => {
    if (!ownedByGallery(event) || !Number.isInteger(offset) || offset < 0 || offset > 5000 ||
        typeof query !== "string" || query.length > 80) return null;
    let page;
    try { page = await community().listCommunity(offset,query); }
    catch(error) {
      if(offset) throw error;
      const items=library().filter(x=>x.communityId && getFileMtimeMs(x.wallpaper) &&
        x.name.toLowerCase().includes(query.toLowerCase())).map(x=>{
          let bytes = 0;
          try { bytes = fs.statSync(x.wallpaper).size || 0; } catch {}
          return {
            name:x.name,id:x.communityId,saved:true,local:pathToFileURL(x.wallpaper).href,
            mediaKind: inferCommunityMediaKind(null, x.wallpaper),
            packageBytes: bytes
          };
        });
      if(!items.length) throw error;
      return {items,offline:true,more:false,next:items.length};
    }
    const saved = new Map(library().filter(({ communityId }) => communityId)
      .map(({ communityId, wallpaper }) => [communityId, getFileMtimeMs(wallpaper) ? wallpaper : ""]));
    return {
      next: page.next, more: page.more,
      items: page.entries.map((entry) => {
        catalog.set(entry.id, entry);
        if(catalog.size>5500) catalog.delete(catalog.keys().next().value);
        const savedPath = saved.get(entry.id);
        return {
          id: entry.id,
          name: entry.name.slice(0, 100),
          author: String(entry.authorDisplayName || "").slice(0, 60),
          saved: Boolean(savedPath),
          missing: savedPath === "",
          mediaKind: inferCommunityMediaKind(entry, savedPath || ""),
          packageBytes: Number.isInteger(entry.packageBytes) ? entry.packageBytes : 0
        };
      })
    };
  });
  async function ensureCommunityDownloaded(id) {
    if (typeof id !== "string" || !id) return null;
    const existing = library().find(({ communityId, wallpaper }) => communityId === id && getFileMtimeMs(wallpaper));
    if (existing) return existing;
    if (!catalog.has(id)) return null;
    const entry = catalog.get(id);
    let last=-1;
    const { ext, bytes } = await community().downloadCommunity(entry,(received,total)=>{
      const percent=Math.floor(received*100/total);
      if(percent!==last){
        last=percent;
        sendGalleryUpdate("community-gallery:progress",{id,percent});
      }
    });
    const folder = path.join(path.dirname(CONFIG_PATH),"theme-media");
    await fs.promises.mkdir(folder,{recursive:true});
    const key=require("crypto").randomUUID();
    const wallpaper=path.join(folder,key+ext);
    await fs.promises.writeFile(wallpaper,bytes,{flag:"wx"});
    let committed=false;
    try {
      const entries = library();
      const previous = entries.find(({ communityId }) => communityId === id);
      if (previous && getFileMtimeMs(previous.wallpaper)) return previous;
      const { skin } = loadConfig();
      const theme = resolveSkinTheme(skin);
      const preset = normalizePreset({ ...skin.framing, id: theme.id, accent: skin.accentColor });
      if (!preset) throw new Error("Invalid theme defaults");
  
      const nextItem = previous
        ? { ...previous, wallpaper }
        : { key, name: entry.name.slice(0, 60), preset, communityId: id, wallpaper };
      const themeLibrary = previous
        ? entries.map((item) => item === previous ? nextItem : item)
        : [...entries, nextItem];
      const saved = saveConfig({ themeLibrary });
      committed=true;
      notifyCommunityGallerySaved(saved);
      updateTrayState(saved);
      themeWindow?.webContents.send("theme-preview:library-changed");
      return nextItem;
    } finally {if(!committed) await fs.promises.unlink(wallpaper).catch(()=>{});}
  }
  ipcMain.handle("theme-preview:community-download", async (event, id) => {
    if (!ownedByGallery(event)) return false;
    return Boolean(await ensureCommunityDownloaded(id));
  });
  ipcMain.handle("theme-preview:community-download-apply", async (event, id) => {
    if (!ownedByGallery(event) || typeof id !== "string") return { ok: false, result: "failed" };
    const item = await ensureCommunityDownloaded(id);
    if (!item || !getFileMtimeMs(item.wallpaper)) return { ok: false, result: "unavailable" };
    const { skin } = loadConfig();
    const theme = resolveSkinTheme(skin);
    const preset = normalizePreset(item.preset) || normalizePreset({ id: theme.id, accent: skin.accentColor });
    if (!preset) return { ok: false, result: "failed" };
    const result = await applyExternalSkinAndSync({
      enabled: true,
      theme: preset.id,
      accentColor: preset.accent,
      customBackground: item.wallpaper,
      framing: preset
    });
    return { ok: true, result, name: item.name };
  });
  ipcMain.handle("theme-preview:community-site", (event) => {
    if (ownedByGallery(event)) return shell.openExternal("https://dreamskin.cc/");
  });
  async function importCommunityArchiveFile(sender, input) {
    const stat = await fs.promises.lstat(input);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 17 * 1024 * 1024) {
      throw new Error("Theme package is too large");
    }
    const { ext, bytes } = await community().readCommunityWallpaper(input);
    const folder = path.join(path.dirname(CONFIG_PATH), "theme-media");
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, require("crypto").randomUUID() + ext);
    await fs.promises.writeFile(file, bytes, {flag: "wx"});
    const url = pathToFileURL(file).href;
    if (/\.(mp4|webm)$/i.test(ext) && !await canDecodeVideo(sender, url)) {
      await fs.promises.unlink(file).catch(() => {});
      throw new Error("Invalid wallpaper");
    }
    draftWallpaper = file;
    return { kind: "community", name: path.basename(input), url };
  }
  async function importPresetFile(sender, input) {
    const stat = await fs.promises.lstat(input);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 17 * 1024 * 1024) {
      throw new Error("Theme package is too large");
    }
    const data = JSON.parse(await fs.promises.readFile(input, "utf8"));
    const preset = normalizePreset(data?.preset);
    if (data?.format !== "moss-skin" || data.version !== 1 || !preset) throw new Error("Unsupported theme package");
    let custom = "";
    if (data.image) {
      const { ext, data: encoded } = data.image;
      if (typeof ext !== "string" || !Object.hasOwn(WALLPAPER_MIME_BY_EXT, ext) ||
          typeof encoded !== "string" || !encoded.length || encoded.length > 16 * 1024 * 1024 ||
          encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
        throw new Error("Invalid wallpaper");
      }
      const bytes = Buffer.from(encoded, "base64");
      if (!bytes.length || bytes.length > 12 * 1024 * 1024) {
        throw new Error("Invalid wallpaper");
      }
      const folder = path.join(path.dirname(CONFIG_PATH), "theme-media");
      fs.mkdirSync(folder, { recursive: true });
      const file = path.join(folder, require("crypto").randomUUID() + ext);
      await fs.promises.writeFile(file, bytes, {flag: "wx"});
      const url = pathToFileURL(file).href;
      if (/\.(mp4|webm)$/i.test(ext) && !await canDecodeVideo(sender, url)) {
        await fs.promises.unlink(file).catch(() => {});
        throw new Error("Invalid wallpaper");
      }
      draftWallpaper = file;
      custom = url;
    }
    return { kind: "preset", name: path.basename(input), preset: { ...preset, custom } };
  }
  ipcMain.handle("theme-preview:community-import", async (event) => {
    if (!ownedByManager(event)) return null;
    const selection = await dialog.showOpenDialog(themeWindow, {
      properties: ["openFile"],
      filters: [{ name: "社区主题包", extensions: ["cdskin", "dreamskin", "zip"] }]
    });
    if (selection.canceled || !selection.filePaths[0]) return null;
    const imported = await importCommunityArchiveFile(event.sender, selection.filePaths[0]);
    return { url: imported.url };
  });
  const library = () => {
    const entries = loadConfig().themeLibrary;
    return Array.isArray(entries) ? entries : [];
  };
  ipcMain.handle("theme-preview:library", async (event, action, data) => {
    if (!ownedByManager(event)) return null;
    if (action === "set-builtin-stars") {
      const builtinStars = normalizeBuiltinStars(data, SKIN_THEMES);
      saveConfig({ builtinStars });
      return builtinStars;
    }
    if (action === "set-quick-order" && data && ["featured", "favorites"].includes(data.source) && Array.isArray(data.ids)) {
      const cleanIds = [];
      const seen = new Set();
      for (const id of data.ids) {
        if (typeof id === "string" && id.length > 0 && id.length <= 64 && !seen.has(id)) {
          seen.add(id);
          cleanIds.push(id);
          if (cleanIds.length >= 128) break;
        }
      }
      const nextOrder = { ...normalizeQuickBarOrder(loadConfig().quickBarOrder), [data.source]: cleanIds };
      saveConfig({ quickBarOrder: nextOrder });
      return true;
    }
    if (action === "set-manual-order") {
      const libraryManualOrder = normalizeLibraryManualOrder(data);
      saveConfig({ libraryManualOrder });
      return true;
    }
    if(action==="card-thumb"){
      const file=library().find(e=>e.key===data)?.wallpaper;
      if(!file||!/\.(png|jpe?g|webp)$/i.test(file))return null;
      return require("./card-cache")(nativeImage,app.getPath("userData"),file);
    }
    if (action==="batch-images") {
      const pick=await dialog.showOpenDialog(themeWindow,{title:"批量导入到我的主题",properties:["openFile","multiSelections"],
        filters:[{name:"图片",extensions:["jpg","jpeg","png","webp"]}]});
      if(pick.canceled)return null;
      const summary={added:0,duplicates:0,failed:0,details:[]};
      const seen=new Set(library().filter(e=>e.imageHash && getFileMtimeMs(e.wallpaper)).map(e=>e.imageHash));
      for(const file of pick.filePaths){
        let pending,reason="无法读取或保存图片";
        try {
          if(!/\.(jpe?g|png|webp)$/i.test(file)){reason="不支持此格式";throw Error();}
          if(seen.size && (await fs.promises.stat(file)).size<=12*1024*1024){
            const digest=require("crypto").createHash("sha256").update(await fs.promises.readFile(file)).digest("hex");
            if(seen.has(digest)){
              summary.duplicates++;
              summary.details.push({name:path.basename(file),reason:"内容重复，已跳过"});
              continue;
            }
          }
          const media=await copyLocalMedia(file,12,undefined,event.sender);
          if(!media.file){reason=media.error||reason;throw Error();}
          pending=media.file;
          const bytes=await fs.promises.readFile(pending);
          const hash=require("crypto").createHash("sha256").update(bytes).digest("hex");
          if(seen.has(hash)){
            summary.duplicates++;
            summary.details.push({name:path.basename(file),reason:"内容重复，已跳过"});
            continue;
          }
          reason="无法解码图片";
          const thumb=await nativeImage.createThumbnailFromPath(pending,{width:48,height:48});
          if(thumb.isEmpty())throw Error();
          const pixels=thumb.toBitmap();
          let r=0,g=0,b=0,w=0;
          for(let i=0;i<pixels.length;i+=4){
            const weight=pixels[i+3]*(12+Math.max(pixels[i],pixels[i+1],pixels[i+2])-Math.min(pixels[i],pixels[i+1],pixels[i+2]));
            r+=pixels[i+2]*weight;g+=pixels[i+1]*weight;b+=pixels[i]*weight;w+=weight;
          }
          if(!w){reason="没有可见像素";throw Error();}
          reason="无法保存主题";
          const accent="#"+[r,g,b].map(n=>Math.round(n/w).toString(16).padStart(2,"0")).join("");
          const entries=library(),stem=path.parse(file).name.slice(0,52);
          let name=stem,n=1;
          while(entries.some(e=>e.name===name))name=stem+" ("+(++n)+")";
          const preset=normalizePreset({id:resolveSkinTheme(loadConfig().skin).id,accent});
          saveConfig({themeLibrary:[...entries,{key:require("crypto").randomUUID(),name,preset,wallpaper:pending,imageHash:hash}]});
          pending=null;seen.add(hash);summary.added++;
        } catch {summary.failed++;summary.details.push({name:path.basename(file),reason});}
        finally {if(pending)await fs.promises.unlink(pending).catch(()=>{});}
      }
      updateTrayState();
      return summary;
    }
    const entries = library();
    if (action==="favorite-many" && Array.isArray(data?.keys) && typeof data.favorite==="boolean") {
      const keys=new Set(data.keys);
      const targets=entries.filter(e=>keys.has(e.key));
      if(!keys.size || targets.length!==keys.size)return false;
      const saved=saveConfig({themeLibrary:entries.map(e=>keys.has(e.key)?{...e,favorite:data.favorite}:e)});
      updateTrayState(saved);
      return true;
    }
    const bin=Array.isArray(loadConfig().themeTrash)?loadConfig().themeTrash:[];
    if(action==="trash-list")return bin.map(({key,name,batch})=>({key,name,batch}));
    if(action==="restore-trash"){
      const restore=bin.filter(e=>e.key===data?.key || (data?.batch && e.batch===data.batch));
      if(!restore.length || restore.some(e=>entries.some(a=>a.key===e.key || (e.communityId && a.communityId===e.communityId))))return false;
      const saved=saveConfig({themeLibrary:entries.concat(restore.map(({batch,...e})=>e)),
        themeTrash:bin.filter(e=>!restore.includes(e))});
      updateTrayState(saved);notifyCommunityGallerySaved(saved);
      return true;
    }
    if(action==="group" && Array.isArray(data?.keys) && typeof data.group==="string"){
      const ids=new Set(data.keys),group=data.group.trim().slice(0,24);
      if(!ids.size||entries.filter(e=>!e.communityId&&ids.has(e.key)).length!==ids.size)return false;
      saveConfig({themeLibrary:entries.map(e=>ids.has(e.key)?{...e,group}:e)});
      return true;
    }
    if (action === "list") return entries.map(({ key, name, favorite, communityId, wallpaper, preset,group }) => {
      const available = getFileMtimeMs(wallpaper);
      return { key, name, group:typeof group==="string"?group:"", favorite: favorite === true, downloaded: Boolean(communityId), themeId: preset?.id,
        accent: preset?.accent || "", look: normalizePreset(preset),
        thumbnail: available ? pathToFileURL(wallpaper).href : "", missing: Boolean(wallpaper && !available) };
    });
    if (action === "favorite" && typeof data?.favorite === "boolean") {
      const item = entries.find(({ key }) => key === data.key);
      if (!item) return false;
      const saved = saveConfig({ themeLibrary: entries.map((entry) => entry === item ? { ...entry, favorite: data.favorite } : entry) });
      updateTrayState(saved);
      return true;
    }
    if (action === "duplicate-downloaded") {
      const source = entries.find(({ key, communityId }) => key === data && communityId);
      const preset = normalizePreset(source?.preset);
      if (!preset || !getFileMtimeMs(source.wallpaper)) return null;
      const ext = path.extname(source.wallpaper).toLowerCase();
      const stat = fs.statSync(source.wallpaper);
      if (!Object.hasOwn(WALLPAPER_MIME_BY_EXT, ext) || !stat.isFile() || stat.size > 12 * 1024 * 1024) return null;

      const names = new Set(entries.map(({ name }) => name));
      const stem = source.name.replace(/\s+$/, "");
      let suffix = " · 副本";
      let name = stem.slice(0, 60 - suffix.length) + suffix;
      for (let number = 2; names.has(name); number++) {
        suffix = " · 副本 " + number;
        name = stem.slice(0, 60 - suffix.length) + suffix;
      }

      const key = require("crypto").randomUUID();
      const folder = path.join(path.dirname(CONFIG_PATH), "theme-media");
      const wallpaper = path.join(folder, key + ext);
      fs.mkdirSync(folder, { recursive: true });
      fs.copyFileSync(source.wallpaper, wallpaper, fs.constants.COPYFILE_EXCL);
      try {
        saveConfig({ themeLibrary: [...entries, { key, name, preset, wallpaper }] });
      } catch (error) {
        try { fs.unlinkSync(wallpaper); } catch {}
        throw error;
      }
      return { key, name };
    }
    if (action === "update") {
      const preset = normalizePreset(data?.draft);
      const item = entries.find(({ key }) => key === data?.key);
      const wallpaper = data?.draft?.custom ? draftWallpaper : "";
      if (!item || !preset || (data.draft.custom && !getFileMtimeMs(wallpaper))) {
        throw new Error("Theme or wallpaper is unavailable");
      }
      const confirmation = await dialog.showMessageBox(themeWindow, {
        type: "question",
        message: `将当前预览保存到「${item.name}」？`,
        buttons: ["取消", "更新主题"],
        defaultId: 0,
        cancelId: 0
      });
      if (confirmation.response !== 1) return null;
      const latest = library();
      const target = latest.find(({ key }) => key === item.key);
      if (!target) throw new Error("Theme no longer exists");
      const saved = saveConfig({ themeLibrary: latest.map((entry) => entry === target ? { ...entry, preset, wallpaper,
        imageHash:entry.wallpaper===wallpaper?entry.imageHash:undefined } : entry) });
      updateTrayState(saved);
      return target.name;
    }
    if (action === "save") {
      const preset = normalizePreset(data?.draft);
      const name = typeof data?.name === "string" ? data.name.trim().slice(0, 60) : "";
      if (!name || !preset) return false;
      const key = require("crypto").randomUUID();
      saveConfig({ themeLibrary: [...entries, { key, name,
        preset, wallpaper: data.draft.custom ? draftWallpaper : "" }] });
      return key;
    }
    if (action === "delete" && (Array.isArray(data) || Array.isArray(data?.keys))) {
      const keyList = Array.isArray(data) ? data : data.keys;
      const preConfirmed = !Array.isArray(data) && data?.confirmed === true;
      const ids = new Set(keyList);
      const targets = entries.filter(({ key }) => ids.has(key));
      if (!targets.length) return false;
      if (!preConfirmed) {
        const { response } = await dialog.showMessageBox(themeWindow, {
          type: "question",
          message: targets.length === 1 ? `删除「${targets[0].name}」？` : `删除所选的 ${targets.length} 套皮肤？`,
          buttons: ["取消", "删除"],
          defaultId: 0,
          cancelId: 0
        });
        if (response !== 1) return false;
      }
      const currentCfg = loadConfig();
      const remaining = library().filter((item) => !ids.has(item.key));
      const batch=require("crypto").randomUUID();
      const trash=[...library().filter(e=>ids.has(e.key)).map(e=>({...e,batch})),...(currentCfg.themeTrash||[])];
      const keep=new Set([...new Set(trash.map(e=>e.batch))].slice(0,10));
      const patch = { themeLibrary: remaining,themeTrash:trash.filter(e=>keep.has(e.batch)) };
      const dn = normalizeDayNightConfig(currentCfg.dayNight);
      let dnChanged = false;
      const cleanedDn = { ...dn };
      if (cleanedDn.dayThemeRef.startsWith("library:") && ids.has(cleanedDn.dayThemeRef.slice(8))) {
        cleanedDn.dayThemeRef = DEFAULT_DAY_NIGHT.dayThemeRef;
        dnChanged = true;
      }
      if (cleanedDn.nightThemeRef.startsWith("library:") && ids.has(cleanedDn.nightThemeRef.slice(8))) {
        cleanedDn.nightThemeRef = DEFAULT_DAY_NIGHT.nightThemeRef;
        dnChanged = true;
      }
      if (dnChanged) patch.dayNight = cleanedDn;
      const saved = saveConfig(patch);
      notifyCommunityGallerySaved(saved);
      updateTrayState(saved);
      if (dnChanged) {
        syncDayNightWatcher(saved, { applyNow: false });
        publishLaunchPreferences(saved);
      }
      return true;
    }
    if (action === "rename") {
      const name = typeof data?.name === "string" ? data.name.trim().slice(0, 60) : "";
      const item = entries.find((entry) => entry.key === data?.key);
      if (!item || !name) return false;
      const saved = saveConfig({ themeLibrary: entries.map((entry) => entry === item ? { ...entry, name } : entry) });
      updateTrayState(saved);
      return true;
    }
    if (action === "open") {
      const item = entries.find((entry) => entry.key === data);
      const preset = normalizePreset(item?.preset);
      if (!preset) return null;
      draftWallpaper = getFileMtimeMs(item.wallpaper) ? item.wallpaper : "";
      return { ...preset, custom: draftWallpaper ? pathToFileURL(draftWallpaper).href : "",
        missingFile: draftWallpaper ? "" : item.wallpaper || "" };
    }
    if (action === "apply-saved") {
      const item = entries.find(({ key, communityId }) => key === data && communityId);
      const preset = normalizePreset(item?.preset);
      if (!preset || !getFileMtimeMs(item.wallpaper)) return "unavailable";
      return applySkinConfigAndSync({
        enabled: true, theme: preset.id, accentColor: preset.accent,
        customBackground: item.wallpaper, framing: preset
      }, "remember");
    }
    return null;
  });
  ipcMain.handle("theme-preview:export-preset", async (event, draft) => {
    if (!ownedByManager(event)) return false;
    const preset = normalizePreset(draft);
    if (!preset) return false;
    const dest = await dialog.showSaveDialog(themeWindow, {
      defaultPath: preset.id + ".moss-skin.json", filters: [{ name: "MOSS 主题包", extensions: ["json"] }]
    });
    if (dest.canceled || !dest.filePath) return false;
    let image;
    const exportFile = draftWallpaper;
    if (draft.custom && exportFile) {
      const ext = path.extname(draftWallpaper).toLowerCase();
      if (!Object.hasOwn(WALLPAPER_MIME_BY_EXT, ext) || (await fs.promises.stat(exportFile)).size > 12 * 1024 * 1024) {
        throw new Error("Unsupported wallpaper");
      }
      image = { ext, data: (await fs.promises.readFile(exportFile)).toString("base64") };
    }
    await fs.promises.writeFile(dest.filePath, JSON.stringify({ format: "moss-skin", version: 1, preset, image }, null, 2));
    return true;
  });
  ipcMain.handle("theme-preview:import-preset", async (event) => {
    if (!ownedByManager(event)) return null;
    const source = await dialog.showOpenDialog(themeWindow, {
      properties: ["openFile"], filters: [{ name: "MOSS 主题包", extensions: ["json"] }]
    });
    if (source.canceled || !source.filePaths[0]) return null;
    const imported = await importPresetFile(event.sender, source.filePaths[0]);
    return imported.preset;
  });
  function normalizeAppearancePreset(value) {
    if (!value || typeof value !== "object") return null;
    const preset = {};
    for (const [key, max] of Object.entries({ shade: 90, sidebar: 100, composer: 100, bubble: 100 })) {
      if (!Number.isInteger(value[key]) || value[key] < 0 || value[key] > max) return null;
      preset[key] = value[key];
    }
    if (Number.isInteger(value.blur) && value.blur >= 0 && value.blur <= 24) {
      preset.blur = value.blur;
    }
    return preset;
  }

  function normalizeAppearancePresetList(list, legacySingle) {
    if (Array.isArray(list)) {
      const seen = new Set();
      const out = [];
      for (const item of list) {
        if (!item || typeof item !== "object") continue;
        const name = typeof item.name === "string" ? item.name.trim().slice(0, 24) : "";
        const id = typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 48) : "";
        const preset = normalizeAppearancePreset(item);
        if (!name || !id || seen.has(id) || !preset) continue;
        seen.add(id);
        out.push({ id, name, ...preset });
        if (out.length >= 12) break;
      }
      return out;
    }
    const legacy = normalizeAppearancePreset(legacySingle);
    return legacy ? [{ id: "legacy-custom", name: "我的预设", ...legacy }] : [];
  }

  function listAppearancePresets(config = loadConfig()) {
    return normalizeAppearancePresetList(config.workbenchAppearancePresets, config.workbenchAppearance);
  }

  let backupSession;
  function clearBackupSession() {
    if (!backupSession) return;
    backupSession.owner.removeListener("destroyed", backupSession.onDestroyed);
    backupSession = undefined;
  }

  function describeBackup(backup, entries, savedOpacity) {
    const plan = backups().planLibraryRestore(backup, entries);
    return {
      items: plan.map(({ originalName, name, duplicateCommunity, missingWallpaper }) =>
        ({ originalName, name, duplicateCommunity, missingWallpaper })),
      hasOpacityPreset: Boolean(backup.opacityPreset),
      full: Boolean(backup.workbench),
      suiteCount: backup.workbench?.preferences?.suites?.length ?? null,
      existingOpacity: Boolean(normalizeAppearancePreset(savedOpacity))
    };
  }

  ipcMain.handle("theme-preview:backup-export", async (event, full) => {
    if (!ownedByManager(event)) return null;
    const choice = await dialog.showSaveDialog(themeWindow, {
      defaultPath: full === true ? "星幕-完整备份.starveil.zip" : "星幕-皮肤库.moss-library.zip",
      filters: [
        { name: "星幕备份（压缩包）", extensions: ["zip"] },
        { name: "星幕备份（兼容 JSON）", extensions: ["json"] }
      ]
    });
    if (choice.canceled || !choice.filePath) return null;
    const config = loadConfig();
    const { skin } = config;
    const libList = Array.isArray(config.themeLibrary) ? config.themeLibrary : [];
    const {
      globalShortcutStatus: _ignoredStatus,
      dayNightActivePeriod: _ignoredPeriod,
      dayNightMissing: _ignoredMissing,
      ...launchForBackup
    } = launchPreferences(config);
    const dn = normalizeDayNightConfig(config.dayNight);
    const findLibIndex = (ref) => {
      if (!ref.startsWith("library:")) return -1;
      const targetKey = ref.slice(8).toLowerCase();
      return libList.findIndex((item) => typeof item?.key === "string" && item.key.toLowerCase() === targetKey);
    };
    const portable = full === true ? studio.portableProfiles(config) : null;
    const workbench = full === true ? {
      suites: portable.suites, extraFiles:portable.extraFiles,
      wallpaper: skin.customBackground, video: config.startupVideo,
      builtinStartupVideo: builtinStartupId(config.builtinStartupVideo),
      startupVideoName: config.startupVideoName || (config.startupVideo ? path.basename(config.startupVideo) : ""),
      startupEnabled: config.startupEnabled !== false, compact: config.workbenchCompact === true,
      appearancePresets: listAppearancePresets(config),
      builtinStars: normalizeBuiltinStars(config.builtinStars, SKIN_THEMES),
      quickBarOrder: encodeQuickBarOrderForBackup(config.quickBarOrder, libList, SKIN_THEMES),
      dayNightLibraryIndexes: { day: findLibIndex(dn.dayThemeRef), night: findLibIndex(dn.nightThemeRef) },
      launch: {...launchForBackup,bootOverlay:portable.bootOverlay},
      skin: { enabled: skin.enabled, scanlines: skin.scanlines, theme: resolveSkinTheme(skin).id,
        accentColor: skin.accentColor, framing: skin.framing }
    } : null;
    return backups().writeLibraryBackup(choice.filePath, libList,
      normalizeAppearancePreset(config.workbenchAppearance), normalizePreset, workbench);
  });

  ipcMain.handle("theme-preview:backup-open", async (event) => {
    if (!ownedByManager(event)) return null;
    const choice = await dialog.showOpenDialog(themeWindow, {
      properties: ["openFile"], filters: [{ name: "星幕备份", extensions: ["zip", "json"] }]
    });
    if (choice.canceled || !choice.filePaths[0]) return null;
    const backup = await backups().readLibraryBackup(choice.filePaths[0], normalizePreset, normalizeAppearancePreset);
    if (!ownedByManager(event)) return null;
    const token = require("crypto").randomUUID();
    const preview = describeBackup(backup, library(), loadConfig().workbenchAppearance);
    clearBackupSession();
    const onDestroyed = () => { if (backupSession?.token === token) backupSession = undefined; };
    event.sender.once("destroyed", onDestroyed);
    backupSession = { token, owner: event.sender, backup, preview, onDestroyed };
    return { token, ...preview };
  });

  ipcMain.on("theme-preview:backup-cancel", (event, token) => {
    if (ownedByManager(event) && backupSession?.owner === event.sender && backupSession.token === token &&
        !backupSession.applying) clearBackupSession();
  });

  ipcMain.handle("theme-preview:backup-restore", async (event, token, restoreOpacity) => {
    const session = backupSession;
    if (!ownedByManager(event) || !session || session.owner !== event.sender ||
        session.token !== token || session.applying || typeof restoreOpacity !== "boolean") return null;
    const { backup } = session;
    const checkPreview = () => {
      const preview = describeBackup(backup, library(), loadConfig().workbenchAppearance);
      if (JSON.stringify(preview) === JSON.stringify(session.preview)) return null;
      session.preview = preview;
      return { token, ...preview };
    };
    const changed = checkPreview();
    if (changed) return { changed };
    session.applying = true;
    const written = [];
    let committed = false;
    try {
      const folder = path.join(path.dirname(CONFIG_PATH), "theme-media");
      const media = new Map();
      async function stageAsset(asset) {
        if (!asset) return "";
        const { ext, bytes } = asset;
        await fs.promises.mkdir(folder, { recursive: true });
        const file = path.join(folder, require("crypto").randomUUID() + ext);
        const handle = await fs.promises.open(file, "wx");
        written.push(file);
        try {
          await handle.writeFile(bytes);
        } finally {
          await handle.close();
        }
        return file;
      }
      for (const { wallpaper } of backup.entries) {
        if (wallpaper === null || media.has(wallpaper)) continue;
        media.set(wallpaper, await stageAsset(backup.media[wallpaper]));
      }
      const workbench = backup.workbench;
      let workbenchPatch;
      if (workbench) {
        const wallpaper = await stageAsset(workbench.wallpaper);
        const startupVideo = await stageAsset(workbench.video);
        for (const file of [wallpaper, startupVideo]) {
          if (/\.(mp4|webm)$/i.test(file) && !await canDecodeVideo(event.sender, pathToFileURL(file).href)) {
            throw new Error("完整备份中有无法播放的视频。");
          }
        }
        const { skin, launch, startupVideoName, startupEnabled, compact, builtinStartupVideo, appearancePresets, builtinStars } = workbench.preferences;
        const { id, def } = resolveSkinTheme(skin);
        const extras = [];
        for (const asset of workbench.extras || []) extras.push(await stageAsset(asset));
        const restoredProfiles=studio.restoreProfiles(workbench.preferences,(ref,kind)=>{
          if (!ref) return "";
          if (typeof ref!=="string" || !/^@(\d+|startup|background)$/.test(ref)) {
            if (!workbench.preferences.suites) return ""; // legacy machine-local path
            throw Error("无效素材引用");
          }
          const file=ref==="@startup"? startupVideo : ref==="@background"? wallpaper : extras[Number(ref.slice(1))];
          const valid=kind==="video"? /\.(mp4|webm|mov|m4v|wmv|avi)$/i : /\.(png|jpe?g|gif|webp|bmp|mp4|webm)$/i;
          if (!file || !valid.test(file) || (kind==="image" && fs.statSync(file).size>12*1024*1024)) throw Error("套装素材无效");
          return file;
        },normalizePreset);
        workbenchPatch = {
          skin: { enabled: skin?.enabled !== false, scanlines: skin?.scanlines === true, theme: id,
            accentColor: /^#[\da-f]{6}$/i.test(skin?.accentColor) ? skin.accentColor : def.defaultAccent,
            framing: normalizePreset(skin?.framing), customBackground: wallpaper },
          audio: { sfxEnabled: launch?.sfxEnabled !== false, musicEnabled: launch?.musicEnabled !== false,
            volume: bounded(launch?.volume, 0, 100, 85) / 100 },
          windowMode: launch?.windowMode === "center" ? "center" : "remember",
          autoRandomTheme: launch?.autoRandomTheme === true,
          autoStartTray: launch?.autoStartTray === true,
          videoPowerSaver: launch?.videoPowerSaver !== false,
          cdpPort: bounded(launch?.cdpPort, 1024, 65535, 9229),
          autoRotateMinutes: normalizeAutoRotateMinutes(launch?.autoRotateMinutes),
          autoRotateScope: normalizeAutoRotateScope(launch?.autoRotateScope),
          globalShortcutsEnabled: launch?.globalShortcutsEnabled === true,
          dayNight: normalizeDayNightConfig(launch?.dayNight),
          ...restoredProfiles,
          ...(Array.isArray(appearancePresets) ? { workbenchAppearancePresets: normalizeAppearancePresetList(appearancePresets, null) } : {}),
          ...(Array.isArray(builtinStars) ? { builtinStars: normalizeBuiltinStars(builtinStars, SKIN_THEMES) } : {}),
          startupVideo, builtinStartupVideo: builtinStartupId(builtinStartupVideo),
          startupVideoName: typeof startupVideoName === "string" ? startupVideoName.slice(0, 260) : "",
          startupEnabled: startupEnabled !== false, workbenchCompact: compact === true, skinUndo: null
        };
      }
      if (backupSession !== session || !ownedByManager(event)) return null;
      const changed = checkPreview();
      if (changed) return { changed };
      const entries = library();
      const additions = backups().planLibraryRestore(backup, entries).map(({ name, preset, favorite, communityId, wallpaper }) =>
        ({ key: require("crypto").randomUUID(), name, preset, favorite, communityId, wallpaper: media.get(wallpaper) || "" }));
      if (workbenchPatch && workbench) {
        const { dayNightLibraryIndexes, quickBarOrder } = workbench.preferences;
        workbenchPatch.dayNight = remapDayNightRefsForRestore(
          workbenchPatch.dayNight,
          dayNightLibraryIndexes,
          additions,
          entries
        );
        if (quickBarOrder && typeof quickBarOrder === "object") {
          workbenchPatch.quickBarOrder = remapQuickBarOrderForRestore(quickBarOrder, additions, SKIN_THEMES);
        }
      }
      const patch = { ...workbenchPatch, themeLibrary: [...entries, ...additions] };
      if (restoreOpacity && backup.opacityPreset) patch.workbenchAppearance = backup.opacityPreset;
      if (workbenchPatch) {
        const before = loadConfig();
        const keys = Object.keys(workbenchPatch);
        if (Object.hasOwn(patch, "workbenchAppearance")) keys.push("workbenchAppearance");
        patch.backupRecovery = { restoredAt: Date.now(), addedKeys: additions.map(({ key }) => key),
          settings: Object.fromEntries(keys.map((key) => [key, before[key] ?? null])) };
      }
      const saved = saveConfig(patch);
      committed = true;
      clearBackupSession();
      notifyCommunityGallerySaved(saved);
      if (workbenchPatch) syncRecoveredSettings(saved);
      return { count: additions.length, appearancePreset: patch.workbenchAppearance, full: Boolean(workbenchPatch) };
    } finally {
      session.applying = false;
      if (!committed) await Promise.allSettled(written.map((file) => fs.promises.unlink(file)));
    }
  });

  ipcMain.handle("theme-preview:backup-rollback", async (event) => {
    if (!ownedByManager(event) || backupSession?.applying) return false;
    const recovery = loadConfig().backupRecovery;
    if (!recovery?.settings || !Array.isArray(recovery.addedKeys)) return false;
    const { response } = await dialog.showMessageBox(themeWindow, {
      type: "warning", title: "撤回完整备份恢复",
      message: "恢复上一次导入前的工作台设置？",
      detail: "上次导入新增的主题会从主题库移除。导入后对这些主题以及已恢复设置的修改也会被撤回。",
      buttons: ["保留当前设置", "撤回恢复"], defaultId: 0, cancelId: 0
    });
    if (response !== 1) return false;
    const rolledBack = await queueSkinOperation(() => {
      const live = loadConfig();
      if (!ownedByManager(event) || backupSession?.applying || JSON.stringify(live.backupRecovery) !== JSON.stringify(recovery)) return null;
      const { settings, addedKeys } = recovery;
      const added = new Set(addedKeys);
      return saveConfig({ ...settings, backupRecovery: null,
        themeLibrary: (live.themeLibrary || []).filter(({ key }) => !added.has(key)) });
    });
    if (!rolledBack) return false;
    notifyCommunityGallerySaved(rolledBack);
    syncRecoveredSettings(rolledBack);
    return true;
  });

  ipcMain.handle("theme-preview:library-sort", (event, section, sort) => {
    if (!ownedByManager(event) || !["library", "downloaded"].includes(section) ||
        !["recent", "name", "favorite","manual"].includes(sort)) return false;
    saveConfig({ librarySort: { ...loadConfig().librarySort, [section]: sort } });
    return true;
  });
  ipcMain.handle("theme-preview:save-appearance", (event, appearance) => {
    if (!ownedByManager(event)) return null;
    const preset = normalizeAppearancePreset(appearance);
    if (preset) saveConfig({ workbenchAppearance: preset });
    return preset;
  });
  ipcMain.handle("theme-preview:appearance-presets", (event, action, payload) => {
    if (!ownedByManager(event)) return null;
    const config = loadConfig();
    const list = listAppearancePresets(config);
    if (action === "list") return { presets: list };
    if (action === "save") {
      const name = typeof payload?.name === "string" ? payload.name.trim().slice(0, 24) : "";
      const preset = normalizeAppearancePreset(payload?.preset);
      if (!name || !preset) return { error: "请输入有效的预设名称。" };
      const existing = list.find((item) => item.name.toLocaleLowerCase() === name.toLocaleLowerCase());
      if (!existing && list.length >= 12) return { error: "最多保存 12 套透明度预设。" };
      const savedId = existing ? existing.id : require("crypto").randomUUID();
      const nextItem = { id: savedId, name, ...preset };
      const nextList = existing
        ? list.map((item) => item.id === existing.id ? nextItem : item)
        : [...list, nextItem];
      const { shade, sidebar, composer, bubble } = preset;
      saveConfig({ workbenchAppearancePresets: nextList, workbenchAppearance: { shade, sidebar, composer, bubble } });
      return { presets: nextList, savedId };
    }
    if (action === "delete" && typeof payload?.id === "string") {
      const nextList = list.filter((item) => item.id !== payload.id);
      saveConfig({ workbenchAppearancePresets: nextList });
      return { presets: nextList };
    }
    return null;
  });

  ipcMain.handle("theme-preview:list", (event) => {
    if (!ownedByManager(event)) return null;
    const config = loadConfig();
    const { skin, startupVideo, startupVideoName, startupEnabled, workbenchCompact, workbenchAppearance } = config;
    draftWallpaper = getFileMtimeMs(skin.customBackground) ? skin.customBackground : "";
    const startupAvailable = Boolean(getFileMtimeMs(startupVideo));
    return {
      current: resolveSkinTheme(skin).id,
      applied: appliedSkin,
      enabled: skin.enabled,
      accent: skin.accentColor,
      framing: skin.framing,
      custom: draftWallpaper ? pathToFileURL(draftWallpaper).href : "",
      wallpaperMissing: !draftWallpaper ? skin.customBackground || "" : "",
      startup: startupVideo ? startupVideoName || path.basename(startupVideo) : "",
      startupMissing: !startupAvailable ? startupVideo || "" : "",
      startupUrl: startupAvailable ? pathToFileURL(startupVideo).href : "",
      builtinStartupVideo: builtinStartupId(config.builtinStartupVideo),
      builtinStartupFiles: BUILTIN_STARTUP_VIDEOS,
      startupEnabled: startupEnabled !== false,
      compact: workbenchCompact === true,
      appearancePreset: normalizeAppearancePreset(workbenchAppearance),
      appearancePresets: listAppearancePresets(config),
      startupHistory: startupHistory(config),
      librarySort: config.librarySort,
      builtinStars: normalizeBuiltinStars(config.builtinStars, SKIN_THEMES),
      quickBarOrder: normalizeQuickBarOrder(config.quickBarOrder),
      libraryManualOrder: normalizeLibraryManualOrder(config.libraryManualOrder),
      desktopClientPath: config.codexExecutable === "auto" ? "" : config.codexExecutable,
      workbenchStatus: workbenchStatus(config),
      canRollbackBackup: Boolean(config.backupRecovery?.settings),
      drafts: Object.fromEntries(drafts),
      builtinLooks: config.builtinLooks || {},
      themes: Object.entries(SKIN_THEMES).map(([id, theme]) => {
        const wallpaper = theme.wallpaper || (id === "sakura" ? path.basename(SKIN_BACKGROUND_PATH) : "");
        return { id, label: theme.label,
          preview: wallpaper ? builtInPreview(theme.wallpaperFolder || "skin",wallpaper) : null,
          category: theme.wallpaperFolder === "wallpapers" ? "cg" : "official",
          wallpaper: wallpaper ? `../${theme.wallpaperFolder || "skin"}/${encodeURIComponent(wallpaper)}` : "",
          accent: theme.defaultAccent, x: theme.wallpaper ? theme.wallpaperX ?? 100 : 50 };
      })
    };
  });
  ipcMain.handle("theme-preview:profiles", async (event,action,arg)=>{
    if (!ownedByManager(event)) return null;
    const cfg=loadConfig(), list=cfg.studioSuites || [], history=cfg.studioHistory || [];
    if(action==="list") return [...list,...history].map(({id,name,time,settings})=>({
      id,name,time,theme:resolveSkinTheme(settings.skin).def.label,
      video:settings.startupVideoName || (settings.builtinStartupVideo==="alternate"?"内置动画 2":"内置动画 1"),
      volume:settings.bootOverlay?.muted?0:settings.bootOverlay?.volume??85,
      shade:settings.skin?.framing?.shade??36,
      missing:Boolean((settings.startupVideo&&!getFileMtimeMs(settings.startupVideo))||
        (settings.skin?.customBackground&&!getFileMtimeMs(settings.skin.customBackground)))
    }));
    if(action==="save") {
      const preset=normalizePreset(arg?.draft);
      const name=typeof arg?.name==="string"?arg.name.trim().slice(0,36):"";
      if(!preset || !name || list.length>=20 || list.some(x=>x.name===name)) return false;
      const settings=studio.capture(cfg);
      settings.skin={...settings.skin,enabled:true,theme:preset.id,accentColor:preset.accent,
        framing:preset,customBackground:arg.draft.custom?draftWallpaper:""};
      saveConfig({studioSuites:[{id:require("crypto").randomUUID(),name,settings},...list]});
      return true;
    }
    if(action==="delete" && list.some(x=>x.id===arg)) {
      saveConfig({studioSuites:list.filter(x=>x.id!==arg)});
      return true;
    }
    if(action==="apply") {
      const item=[...list,...history].find(x=>x.id===arg);
      if(!item) return "stale";
      const settings=studio.capture(item.settings);
      const files=[settings.skin.customBackground,settings.startupVideo,...listAllOverlayApps(settings.bootOverlay).map(x=>x.videoPath)];
      if(files.some(file=>file&&!getFileMtimeMs(file))) return "missing";
      const result=await applySkinConfigAndSync(settings.skin,"remember",settings);
      notifyExternalSkinChanged();
      return result;
    }
    return null;
  });
  ipcMain.handle("theme-preview:apply", (event, draft) => {
    if (!ownedByManager(event) || !draft || typeof draft.id !== "string" || !Object.hasOwn(SKIN_THEMES, draft.id)) return "failed";
    return applySkinConfigAndSync({
      enabled: true, theme: draft.id,
      accentColor: /^#[\da-f]{6}$/i.test(draft.accent) ? draft.accent : SKIN_THEMES[draft.id].defaultAccent,
      customBackground: draft.custom ? draftWallpaper : "",
      framing: normalizePreset(draft)
    }, "remember");
  });
  ipcMain.handle("theme-preview:live-preview", async (event, draft) => {
    if (safeMode || quitting || rollbackPending || !ownedByManager(event) || !currentStatus.codexConnected ||
        !draft || typeof draft.id !== "string" || !Object.hasOwn(SKIN_THEMES, draft.id)) {
      return "skipped";
    }
    const base = loadConfig();
    const previewConfig = {
      ...base,
      skin: {
        ...base.skin,
        enabled: true,
        theme: draft.id,
        accentColor: /^#[\da-f]{6}$/i.test(draft.accent) ? draft.accent : SKIN_THEMES[draft.id].defaultAccent,
        customBackground: draft.custom ? draftWallpaper : "",
        framing: normalizePreset(draft)
      }
    };
    const payload = getInjectionPayload(previewConfig);
    return queueSkinOperation(async () => {
      try {
        const styleRes = await evaluateOnPort(base.cdpPort, payload.styleExpression);
        if (styleRes.length > 0 && styleRes.every((row) => row.ok && row.value?.needsFull === false)) {
          livePreviewDirty = true;
          return "updated";
        }
        const full=await evaluateOnPort(base.cdpPort, payload.fullExpression);
        if (!full.length || full.some(r=>!r.ok)) {
          rollbackPending=true;
          await removeConfiguredSkin();
          return "failed";
        }
        livePreviewDirty = true;
        return "updated";
      } catch {
        return "failed";
      }
    });
  });
  ipcMain.handle("theme-preview:live-preview-revert", (event) => {
    if (!ownedByManager(event)) return "skipped";
    return revertLivePreviewIfDirty();
  });
  ipcMain.handle("theme-preview:undo-apply", (event) => ownedByManager(event)
    ? applySkinConfigAndSync(null, "undo") : "stale");
  ipcMain.handle("theme-preview:retry-skin", (event) => ownedByManager(event)
    ? applySkinConfigAndSync({}) : "unavailable");
  ipcMain.handle("theme-preview:sync-current-wallpaper", (event) => {
    if (!ownedByManager(event)) return false;
    const { skin } = loadConfig();
    draftWallpaper = getFileMtimeMs(skin.customBackground) ? skin.customBackground : "";
    return true;
  });
  ipcMain.handle("theme-preview:current-appearance", (event) => {
    if (!ownedByManager(event)) return null;
    const { skin, skinUndo } = loadConfig();
    return {
      id: resolveSkinTheme(skin).id, enabled: skin.enabled, accent: skin.accentColor,
      framing: skin.framing,
      canUndo: skinUndo?.after === JSON.stringify(skin),
      custom: getFileMtimeMs(skin.customBackground) ? pathToFileURL(skin.customBackground).href : ""
    };
  });
  ipcMain.handle("theme-preview:pick", async (event, kind) => {
    if (!ownedByManager(event) || !["wallpaper", "video", "video-wallpaper"].includes(kind)) return null;
    const video = kind === "video";
    const limitMB = video ? 150 : 12;
    const extensions = kind === "wallpaper" ? ["jpg", "jpeg", "png", "webp", "gif", "bmp"] : ["mp4", "webm"];
    const choice = await dialog.showOpenDialog(themeWindow, {
      title: video ? "选择启动视频（最大 150 MB）" : "选择壁纸（最大 12 MB）",
      properties: ["openFile"], filters: [{ name: kind === "wallpaper" ? "图片" : "视频", extensions }]
    });
    if (choice.canceled) return null;
    const filePath = choice.filePaths[0];
    if (!extensions.includes(path.extname(filePath).slice(1).toLowerCase())) return { error: "文件格式不受支持。" };
    const media = await copyLocalMedia(filePath, limitMB,
      kind === "wallpaper" ? undefined : (url) => canDecodeVideo(event.sender, url),
      kind === "wallpaper" ? event.sender : null);
    if (media.error) return media;
    let compatWarning = "";
    if (video) {
      try {
        const nextCfg = await importStartupChoice(media);
        syncBootOverlayDaemon(nextCfg);
      } catch (error) {
        await fs.promises.unlink(media.file).catch(() => {});
        throw error;
      }
      compatWarning = await probeVideoCompatibility(event.sender, media.file, media.url);
    } else {
      draftWallpaper = media.file;
    }
    return {
      name: media.name,
      url: media.url,
      ...(compatWarning ? { compatWarning } : {}),
      ...(media.compressed ? { compressed: true, originalBytes: media.originalBytes, compressedBytes: media.compressedBytes } : {})
    };
  });
  ipcMain.handle("theme-preview:import-dropped", async (event, filePath) => {
    if (!ownedByManager(event) || typeof filePath !== "string" || !filePath.trim() || filePath.includes("\0")) return null;
    const resolved = path.resolve(filePath);
    const ext = path.extname(resolved).slice(1).toLowerCase();
    const isImage = ["jpg", "jpeg", "png", "webp", "gif", "bmp"].includes(ext);
    const isVideo = ["mp4", "webm"].includes(ext);
    const isPreset = ext === "json";
    const isCommunity = ["cdskin", "dreamskin", "zip"].includes(ext);
    if (!isImage && !isVideo && !isPreset && !isCommunity) {
      return { error: "支持拖入 JPG/PNG/WebP/GIF/BMP 图片、MP4/WebM 动态壁纸，或 .moss-skin.json / .cdskin / .dreamskin 主题包。" };
    }
    let stat;
    try {
      stat = await fs.promises.lstat(resolved);
    } catch {
      return { error: "无法读取拖入的文件，请确认文件路径有效。" };
    }
    if (!stat.isFile() || stat.isSymbolicLink()) return { error: "请拖入单个有效壁纸或主题包文件。" };
    if (isPreset) {
      try {
        return await importPresetFile(event.sender, resolved);
      } catch {
        return { error: "无法识别此主题包，仅支持星幕 / MOSS 导出的 .moss-skin.json 主题包。" };
      }
    }
    if (isCommunity) {
      try {
        return await importCommunityArchiveFile(event.sender, resolved);
      } catch {
        return { error: "无法识别此社区主题包，请确认包含有效的壁纸文件（≤12 MB）。" };
      }
    }
    const media = await copyLocalMedia(resolved, 12,
      isImage ? undefined : (url) => canDecodeVideo(event.sender, url),
      isImage ? event.sender : null);
    if (media.error) return media;
    draftWallpaper = media.file;
    return {
      name: media.name,
      url: media.url,
      ...(media.compressed ? { compressed: true, originalBytes: media.originalBytes, compressedBytes: media.compressedBytes } : {})
    };
  });
  ipcMain.handle("theme-preview:import-dropped-startup-video", async (event, filePath) => {
    if (!ownedByManager(event) || typeof filePath !== "string" || !filePath.trim() || filePath.includes("\0")) return null;
    const resolved = path.resolve(filePath);
    const ext = path.extname(resolved).slice(1).toLowerCase();
    const supported = ["mp4", "webm", "wmv", "mov", "m4v", "avi"];
    if (!supported.includes(ext)) {
      return { error: "请拖入 MP4 / WebM / MOV / WMV / M4V / AVI 格式的视频文件。" };
    }
    let stat;
    try {
      stat = await fs.promises.lstat(resolved);
    } catch {
      return { error: "无法读取拖入的视频文件，请确认文件路径有效。" };
    }
    if (!stat.isFile() || stat.isSymbolicLink()) return { error: "请拖入单个有效的本地视频文件。" };
    const canCheckInChromium = ext === "mp4" || ext === "webm";
    const media = await copyLocalMedia(resolved, 150,
      canCheckInChromium ? (url) => canDecodeVideo(event.sender, url) : undefined,
      null);
    if (media.error) return media;
    try {
      const nextCfg = await importStartupChoice(media);
      syncBootOverlayDaemon(nextCfg);
    } catch (error) {
      await fs.promises.unlink(media.file).catch(() => {});
      throw error;
    }
    const compatWarning = await probeVideoCompatibility(event.sender, media.file, media.url);
    return { name: media.name, url: media.url, ...(compatWarning ? { compatWarning } : {}) };
  });
  ipcMain.handle("theme-preview:import-pasted-image", async (event, payload) => {
    if (!ownedByManager(event)) return null;
    let buffer = null;
    let ext = ".png";
    if (payload?.fromClipboard === true) {
      const img = clipboard.readImage();
      if (img.isEmpty()) return null;
      buffer = img.toPNG();
    } else if (payload?.bytes) {
      buffer = Buffer.from(payload.bytes);
      const mime = String(payload.mime || "").toLowerCase();
      ext = mime === "image/jpeg" || mime === "image/jpg" ? ".jpg"
        : mime === "image/webp" ? ".webp"
        : mime === "image/gif" ? ".gif"
        : mime === "image/bmp" ? ".bmp"
        : ".png";
    } else {
      return null;
    }
    let compressedMeta = null;
    if (!buffer.length) return { error: "剪贴板图片内容为空。" };
    if (buffer.length > 12 * 1024 * 1024) {
      const originalBytes = buffer.length;
      const mime = String(payload?.mime || "image/png").toLowerCase();
      const optimized = await compressOversizedImageBuffer(event.sender, buffer, mime, 12 * 1024 * 1024);
      if (optimized.error) return optimized;
      buffer = optimized.buffer;
      ext = optimized.ext;
      compressedMeta = { compressed: true, originalBytes, compressedBytes: buffer.length };
    }
    const folder = path.join(path.dirname(CONFIG_PATH), "theme-media");
    await fs.promises.mkdir(folder, { recursive: true });
    const file = path.join(folder, require("crypto").randomUUID() + ext);
    await fs.promises.writeFile(file, buffer);
    draftWallpaper = file;
    return { name: "剪贴板图片" + ext, url: pathToFileURL(file).href, ...(compressedMeta || {}) };
  });
  ipcMain.handle("theme-preview:reset-video", (event) => {
    if (ownedByManager(event)) {
      syncBootOverlayDaemon(saveStartupChoice({ startupVideo: "", startupVideoName: "" }));
    }
  });
  ipcMain.handle("theme-preview:builtin-startup", (event, choice) => {
    if (!ownedByManager(event) || typeof choice !== "string" || !Object.hasOwn(BUILTIN_STARTUP_VIDEOS, choice)) return false;
    const next=saveStartupChoice({builtinStartupVideo:choice,startupVideo:"",startupVideoName:""});
    syncBootOverlayDaemon(next);
    publishLaunchPreferences(next);
    return true;
  });
  ipcMain.handle("theme-preview:boot-overlay", async (event, action, payload) => {
    if (!ownedByManager(event)) return null;
    if (action === "get") {
      return buildBootOverlayStatus(loadConfig());
    }
    if (action === "set" && payload && typeof payload === "object") {
      const next = mergeBootOverlayConfig(loadConfig().bootOverlay, payload);
      const saved = saveConfig({ bootOverlay: next });
      syncBootOverlayDaemon(saved);
      updateTrayState(saved);
      publishLaunchPreferences(saved);
      return buildBootOverlayStatus(saved);
    }
    if (action === "add-custom-app" && payload && typeof payload === "object") {
      const cur = normalizeBootOverlayConfig(loadConfig().bootOverlay);
      if (cur.customApps.length >= MAX_CUSTOM_OVERLAY_APPS) {
        return { error: `最多只能添加 ${MAX_CUSTOM_OVERLAY_APPS} 个自定义应用。` };
      }
      const processName = sanitizeCustomProcessName(payload.processName || "");
      if (!processName) {
        return { error: "进程名无效或属于系统 / 内置保留进程（请填写如 cursor 或 code）。" };
      }
      if (cur.customApps.some((item) => item.processName === processName)) {
        return { error: `进程「${processName}.exe」已在监听列表中。` };
      }
      const rawLabel = typeof payload.label === "string" ? payload.label.replace(/[\r\n\0]+/g, " ").trim().slice(0, 40) : "";
      const label = rawLabel || processName;
      const seenIds = new Set([...OVERLAY_APPS.map((a) => a.id), ...cur.customApps.map((c) => c.id)]);
      const newEntry = {
        id: makeCustomAppId(processName, seenIds),
        label,
        processName,
        enabled: true,
        videoMode: "global",
        videoPath: "",
        videoName: "",
        welcomeText: `Welcome to ${label} World`,
        volume: null
      };
      const next = mergeBootOverlayConfig(cur, { customApps: [...cur.customApps, newEntry] });
      const saved = saveConfig({ bootOverlay: next });
      syncBootOverlayDaemon(saved);
      updateTrayState(saved);
      publishLaunchPreferences(saved);
      return buildBootOverlayStatus(saved);
    }
    if (action === "pick-custom-app") {
      const choice = await dialog.showOpenDialog(themeWindow, {
        title: "选择要添加贴窗开屏动画的程序 (.exe)",
        properties: ["openFile"],
        filters: [{ name: "可执行程序", extensions: ["exe"] }]
      });
      if (choice.canceled || !choice.filePaths?.[0]) return null;
      const base = path.basename(choice.filePaths[0], path.extname(choice.filePaths[0]));
      const processName = sanitizeCustomProcessName(base);
      if (!processName) {
        return { error: "该程序属于系统进程或已内置应用，无需重复添加。" };
      }
      const cur = normalizeBootOverlayConfig(loadConfig().bootOverlay);
      if (cur.customApps.length >= MAX_CUSTOM_OVERLAY_APPS) {
        return { error: `最多只能添加 ${MAX_CUSTOM_OVERLAY_APPS} 个自定义应用。` };
      }
      if (cur.customApps.some((item) => item.processName === processName)) {
        return { error: `进程「${processName}.exe」已在监听列表中。` };
      }
      const seenIds = new Set([...OVERLAY_APPS.map((a) => a.id), ...cur.customApps.map((c) => c.id)]);
      const newEntry = {
        id: makeCustomAppId(processName, seenIds),
        label: base.slice(0, 40),
        processName,
        enabled: true,
        videoMode: "global",
        videoPath: "",
        videoName: "",
        welcomeText: `Welcome to ${base.slice(0, 40)} World`,
        volume: null
      };
      const next = mergeBootOverlayConfig(cur, { customApps: [...cur.customApps, newEntry] });
      const saved = saveConfig({ bootOverlay: next });
      syncBootOverlayDaemon(saved);
      updateTrayState(saved);
      publishLaunchPreferences(saved);
      return buildBootOverlayStatus(saved);
    }
    if (action === "remove-custom-app" && typeof payload === "string") {
      const cur = normalizeBootOverlayConfig(loadConfig().bootOverlay);
      const nextCustom = cur.customApps.filter((item) => item.id !== payload);
      if (nextCustom.length === cur.customApps.length) return buildBootOverlayStatus(loadConfig());
      const next = mergeBootOverlayConfig(cur, { customApps: nextCustom });
      const saved = saveConfig({ bootOverlay: next });
      syncBootOverlayDaemon(saved);
      updateTrayState(saved);
      publishLaunchPreferences(saved);
      return buildBootOverlayStatus(saved);
    }
    if (action === "pick-app-video" && typeof payload === "string") {
      const cur = normalizeBootOverlayConfig(loadConfig().bootOverlay);
      const allApps = listAllOverlayApps(cur);
      const targetApp = allApps.find((item) => item.id === payload);
      if (!targetApp) return { error: "未知的应用目标。" };
      const choice = await dialog.showOpenDialog(themeWindow, {
        title: `选择「${targetApp.label}」专属开屏视频（最大 150 MB）`,
        properties: ["openFile"],
        filters: [{ name: "原生贴窗兼容视频", extensions: ["mp4", "mov", "wmv", "m4v", "avi"] }]
      });
      if (choice.canceled || !choice.filePaths?.[0]) return null;
      const filePath = choice.filePaths[0];
      const ext = path.extname(filePath).slice(1).toLowerCase();
      if (!["mp4", "mov", "wmv", "m4v", "avi"].includes(ext)) {
        return { error: "原生贴窗专属视频支持 MP4 / MOV / WMV / M4V / AVI 格式。" };
      }
      const media = await copyLocalMedia(filePath, 150,
        ext === "mp4" ? (url) => canDecodeVideo(event.sender, url) : undefined,
        null);
      if (media.error) return media;
      const next = mergeBootOverlayConfig(cur, {
        appPatch: {
          id: targetApp.id,
          patch: { videoMode: "custom", videoPath: media.file, videoName: media.name }
        }
      });
      const saved = saveConfig({ bootOverlay: next });
      syncBootOverlayDaemon(saved);
      updateTrayState(saved);
      publishLaunchPreferences(saved);
      return buildBootOverlayStatus(saved);
    }
    if (action === "preview" && typeof payload === "string") {
      const cfg = loadConfig();
      const normalized = normalizeBootOverlayConfig(cfg.bootOverlay);
      const appEntry = listAllOverlayApps(normalized).find((item) => item.id === payload);
      if (!appEntry) return { error: "未知的应用目标。" };
      const exePath = getBootOverlayExePath();
      if (!getFileMtimeMs(exePath)) {
        return { error: "未找到原生贴窗程序 StarveilBootOverlay.exe，请先执行构建。" };
      }
      const globalVid = resolveOverlayVideoInfo(cfg).videoPath;
      const appVid = resolveOverlayAppVideoInfo(cfg, appEntry, globalVid);
      if (!appVid) {
        return { error: "当前没有可用的兼容视频素材。" };
      }
      const started = syncBootOverlayDaemon(cfg, {
        forceStartForPreview: true,
        previewRequest: { appId: appEntry.id, nonce: Date.now() }
      });
      return started
        ? { ok: true, appLabel: appEntry.label, ...buildBootOverlayStatus(cfg) }
        : { error: "无法启动贴窗守护进程。" };
    }
    if (action === "clear-events") {
      try {
        await fs.promises.unlink(getBootOverlayLogPath());
      } catch (err) {
        if (err && err.code !== "ENOENT") return { error: "无法清空贴窗触发记录。" };
      }
      return buildBootOverlayStatus(loadConfig());
    }
    return null;
  });
  ipcMain.handle("theme-preview:materials", (event) => {
    if (!ownedByManager(event)) return null;
    const config = loadConfig();
    const { sources, add } = materialReferences(config);
    add(draftWallpaper, "当前预览");
    const stored = managedMaterialFiles();
    const referred = new Set([...sources.keys()].map(materialPathKey));
    for (const file of stored) if (!referred.has(materialPathKey(file))) add(file);
    return [...sources].map(([file, record]) => {
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      const missing = !stat?.isFile();
      const video = /\.(mp4|webm)$/i.test(file);
      const startup = [config.startupVideo, config.backupRecovery?.settings?.startupVideo].includes(file);
      return { file, ...record, missing, bytes: missing ? 0 : stat.size, thumbnail: missing ? "" : pathToFileURL(file).href,
        kind: startup ? "startup" : video ? "motion" : "image" };
    })
      .sort((a, b) => Number(b.missing) - Number(a.missing) || b.uses.length - a.uses.length);
  });
  function cleanupCandidates() {
    if (backupSession?.applying) return [];
    const { sources, add } = materialReferences(loadConfig());
    add(draftWallpaper, "当前预览");
    const referred = new Set([...sources.keys()].map(materialPathKey));
    return [...managedMaterialFiles()].flatMap((file) => {
      if (referred.has(materialPathKey(file))) return [];
      const info = fs.lstatSync(file, { throwIfNoEntry: false });
      if (!info?.isFile() || Date.now() - Math.max(info.mtimeMs, info.birthtimeMs) < 60000) return [];
      return [{ file, bytes: info.size, mtime: info.mtimeMs, inode: info.ino }];
    });
  }
  ipcMain.handle("theme-preview:cleanup-preview", (event) => {
    if (!ownedByManager(event)) return null;
    const entries = cleanupCandidates();
    const token = require("crypto").randomUUID();
    cleanupPreview = { token, entries, owner: event.sender };
    return { token, items: entries.map(({ file, bytes }) => ({ name: path.basename(file), bytes })) };
  });
  ipcMain.handle("theme-preview:cleanup-commit", async (event, token) => {
    const preview = cleanupPreview;
    if (!ownedByManager(event) || preview?.owner !== event.sender || preview.token !== token) return null;
    cleanupPreview = null;
    return queueSkinOperation(async () => {
      let count = 0;
      let bytes = 0;
      const candidates = new Map(cleanupCandidates().map((entry) => [entry.file, entry]));
      for (const item of preview.entries) {
        const current = candidates.get(item.file);
        const { sources } = materialReferences(loadConfig());
        if (!ownedByManager(event) || backupSession?.applying || current?.bytes !== item.bytes ||
            current.mtime !== item.mtime || current.inode !== item.inode ||
            [...sources.keys(), draftWallpaper].some((file) => file && materialPathKey(file) === materialPathKey(item.file))) continue;
        const parent = fs.lstatSync(path.dirname(item.file), { throwIfNoEntry: false });
        if (!parent?.isDirectory() || parent.isSymbolicLink()) continue;
        const stat = fs.lstatSync(item.file, { throwIfNoEntry: false });
        if (!stat?.isFile() || stat.mtimeMs !== item.mtime || stat.ino !== item.inode || stat.size !== item.bytes ||
            stat.isSymbolicLink()) continue;
        try {
          await shell.trashItem(item.file);
          count++;
          bytes += item.bytes;
        } catch {}
      }
      return { count, bytes, skipped: preview.entries.length - count };
    });
  });
  ipcMain.handle("theme-preview:relink-material", async (event, original, useAsDraft) => {
    if (!ownedByManager(event) || !materialReferences(loadConfig()).sources.has(original) || getFileMtimeMs(original)) return null;
    const needsVideo = /\.(mp4|webm|wmv|mov|m4v|avi)$/i.test(original);
    const extensions = needsVideo ? ["mp4", "webm", "mov", "wmv", "m4v", "avi"] : ["png", "jpg", "jpeg", "webp", "gif", "bmp"];
    const result = await dialog.showOpenDialog(themeWindow, {
      title: "重新定位素材", properties: ["openFile"], filters: [{ name: "素材", extensions }]
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const replacement = result.filePaths[0];
    if (!extensions.includes(path.extname(replacement).toLowerCase().slice(1))) return { error: "素材格式不匹配。" };
    const config = loadConfig();
    const uses = materialReferences(config).sources.get(original)?.uses || [];
    const limit = uses.length && uses.every((use) => use.endsWith("启动视频")) ? 150 : 12;
    const media = await copyLocalMedia(replacement, limit,
      needsVideo ? (url) => canDecodeVideo(event.sender, url) : undefined,
      needsVideo ? null : event.sender);
    if (media.error) return media;
    const relinked = await queueSkinOperation(() => {
      const live = loadConfig();
      if (!ownedByManager(event) || !materialReferences(live).sources.has(original) || getFileMtimeMs(original)) return false;
      const patch = { ...relinkMaterialSettings(live, original, media), themeLibrary: (live.themeLibrary || []).map((entry) =>
        sameMaterial(entry.wallpaper, original) ? { ...entry, wallpaper: media.file } : entry) };
      if (live.backupRecovery?.settings) {
        const settings = live.backupRecovery.settings;
        patch.backupRecovery = { ...live.backupRecovery, settings: { ...settings, ...relinkMaterialSettings(settings, original, media) } };
      }
      const saved = saveConfig(patch);
      if(patch.bootOverlay) syncBootOverlayDaemon(saved);
      if (sameMaterial(draftWallpaper, original) || useAsDraft === true) draftWallpaper = media.file;
      notifyCommunityGallerySaved(saved);
      return true;
    }).catch(async (error) => {
      await fs.promises.unlink(media.file).catch(() => {});
      throw error;
    });
    if (!relinked) {
      await fs.promises.unlink(media.file).catch(() => {});
      return null;
    }
    if (currentStatus.codexConnected) performSkinInjection(true).catch(() => {});
    return { name: media.name, url: media.url };
  });
  ipcMain.handle("theme-preview:desktop-client", async (event, action) => {
    if (!ownedByManager(event)) return null;
    if (action === "manual") {
      const result = await dialog.showOpenDialog(themeWindow, {
        title: "选择 ChatGPT.exe 或 Codex.exe", properties: ["openFile"],
        filters: [{ name: "应用程序", extensions: ["exe"] }]
      });
      if (result.canceled || !result.filePaths[0]) return null;
      if (!isDesktopExecutable(result.filePaths[0])) return { error: "请选择有效的 ChatGPT.exe 或 Codex.exe。" };
      const target = await resolveCodexTarget({ codexExecutable: result.filePaths[0] });
      if (!target) return { error: "无法识别此商店安装路径，请使用自动检测。" };
      saveConfig({ codexExecutable: target.exe, cachedCodexTarget: null });
    } else if (action === "auto") {
      saveConfig({ codexExecutable: "auto", cachedCodexTarget: null });
    } else if (action !== "scan") return null;
    const config = loadConfig();
    const target = await resolveCodexTarget(config, { bypassCache: true });
    return { path: target?.exe || "", kind: target?.kind, manual: config.codexExecutable !== "auto" };
  });
  ipcMain.handle("theme-preview:launch-preferences", async (event, key, value) => {
    if (!ownedByManager(event)) return null;
    if (key === "autoRandomTheme" && typeof value === "boolean") {
      const current = loadConfig();
      const patch = { autoRandomTheme: value };
      if (value) {
        const dn = normalizeDayNightConfig(current.dayNight);
        if (dn.mode !== "off") {
          patch.dayNight = { ...dn, mode: "off" };
          clearDayNightWatcher();
        }
      }
      const config = saveConfig(patch);
      publishLaunchPreferences(config);
      return launchPreferences(config);
    } else if (key === "autoStartTray" && typeof value === "boolean") {
      applyAutoStartSetting(value);
      const config = saveConfig({ autoStartTray: value });
      publishLaunchPreferences(config);
      return launchPreferences(config);
    } else if (key === "videoPowerSaver" && typeof value === "boolean") {
      const config = saveConfig({ videoPowerSaver: value });
      syncVideoPowerAcrossTargets(config);
      publishLaunchPreferences(config);
      return launchPreferences(config);
    } else if (key === "cdpPort" && Number.isInteger(value) && value >= 1024 && value <= 65535) {
      const prevPort = loadConfig().cdpPort;
      if (prevPort !== value) {
        injectedTargets.clear();
        registeredScripts.clear();
      }
      const config = saveConfig({ cdpPort: value });
      publishLaunchPreferences(config);
      return launchPreferences(config);
    } else if (key === "autoRotateMinutes" && [0, 30, 60, 120].includes(value)) {
      return launchPreferences(setAutoRotateMinutes(value));
    } else if (key === "autoRotateScope" && ["all", "builtin", "library", "favorites"].includes(value)) {
      const config = saveConfig({ autoRotateScope: value });
      publishLaunchPreferences(config);
      return launchPreferences(config);
     } else if(key==="confirmVersion" && pendingClient && value===pendingClient.product+"@"+pendingClient.version && !safeMode){
      const {product,version}=pendingClient;
      const config=saveConfig({verifiedVersions:{...loadConfig().verifiedVersions,[product]:version}});
      pendingClient=null;
      publishLaunchPreferences(config);
      return launchPreferences(config);
     } else if(key==="shortcutKeys"){
      const keys=validatedKeys(value);
      if(!keys)return null;
      const before=loadConfig();
      if(before.globalShortcutsEnabled && !safeMode){
        const result=syncGlobalShortcuts({...before,shortcutKeys:keys});
        if(!result.picker||!result.toggleSkin||!result.randomTheme){syncGlobalShortcuts(before);return null;}
      }
      const next=saveConfig({shortcutKeys:keys});publishLaunchPreferences(next);return launchPreferences(next);
    } else if ((key==="focusDim" && typeof value==="boolean") ||
      (key==="focusStrength"&&Number.isInteger(value)&&value>=10&&value<=75) ||
      (key==="focusSeconds"&&Number.isInteger(value)&&value>=5&&value<=300)) {
      const config=saveConfig({[key]:value});
      publishLaunchPreferences(config);
      if(!safeMode && !livePreviewDirty && config.skin.enabled) await queueSkinOperation(()=>injectConfiguredSkin(true));
      return launchPreferences(config);
    } else if (key === "globalShortcutsEnabled" && typeof value === "boolean") {
      const config = saveConfig({ globalShortcutsEnabled: value });
      syncGlobalShortcuts(config);
      publishLaunchPreferences(config);
      return launchPreferences(config);
    } else if (key === "dayNight" && value && typeof value === "object") {
      const current = loadConfig();
      const currentDn = normalizeDayNightConfig(current.dayNight);
      const nextDn = normalizeDayNightConfig({ ...currentDn, ...value });
      const patch = { dayNight: nextDn };
      if (nextDn.mode !== "off") {
        patch.autoRandomTheme = false;
        patch.autoRotateMinutes = 0;
        clearAutoRotateTimer();
      }
      const config = saveConfig(patch);
      syncDayNightWatcher(config, { applyNow: nextDn.mode !== "off" });
      const latest = loadConfig();
      updateTrayState(latest);
      publishLaunchPreferences(latest);
      return launchPreferences(latest);
    } else if (key !== undefined) {
      return null;
    }
    return launchPreferences(loadConfig());
  });
  ipcMain.handle("theme-preview:check-cdp-port", async (event, port) => {
    if(safeMode) return {status:"disabled",message:"安全模式已暂停连接"};
    if (!ownedByManager(event) || !Number.isInteger(port) || port < 1024 || port > 65535) {
      return { status: "invalid", message: "请输入 1024 ~ 65535 之间的有效端口号。" };
    }
    try {
      const targets = await fetchTargets(port, 800);
      if (targets.some(isEligiblePageTarget)) {
        return { status: "codex", message: `端口 ${port} 当前正由 Codex / ChatGPT 调试会话使用。` };
      }
      return { status: "occupied", message: `端口 ${port} 已被其他调试进程占用，建议更换端口。` };
    } catch {
      const tcpState = await new Promise((resolve) => {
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
      return tcpState === "free"
        ? { status: "free", message: `端口 ${port} 当前空闲，可正常使用。` }
        : { status: "occupied", message: `端口 ${port} 已被其他本地程序占用，建议更换端口。` };
    }
  });
  ipcMain.handle("theme-preview:compact", (event, compact) => {
    if (!ownedByManager(event) || typeof compact !== "boolean") return false;
    saveConfig({ workbenchCompact: compact });
    return true;
  });
  ipcMain.handle("theme-preview:restore", (event) => {
    if (ownedByManager(event)) return applySkinConfigAndSync({ enabled: false });
  });
  const updateController = createUpdateController({
    channel: "Makingsomethingnew/starveil-skin-workbench",
    app,
    dialog,
    shell,
    loadConfig,
    saveConfig,
    getWindow: () => themeWindow,
    getFileMtimeMs,
    stopBootOverlayDaemon
  });
  ipcMain.handle("theme-preview:maintenance", async (event, action, value) => {
    if (!ownedByManager(event)) return null;
    const config = loadConfig();
    const folder = path.dirname(CONFIG_PATH);
    const channel = updateController.channel;
    if (action==="health" || action==="export-health") {
      const report=require("./health-report")(app.getVersion(),{
        safeMode,connected:currentStatus.codexConnected,skin:currentStatus.skinInjected,paused:rollbackPending
      },buildBootOverlayStatus(config),startupHistory(config),
      app.getAppMetrics().reduce((sum,p)=>sum+(p.memory?.workingSetSize||0),0));
      report.resources=Object.values(BUILTIN_STARTUP_VIDEOS).map(name=>{
        try { return fs.statSync(resolveUnpackedPath(path.join("assets", name))).size>0; }
        catch { return false; }
      });
      report.pressure=memoryLow;
      report.onBattery=powerOnBattery;
      report.privateMiB=Math.round(app.getAppMetrics().reduce((sum,p)=>sum+(p.memory?.privateBytes||0),0)/1024);
      if (action==="health") return report;
      const out=await dialog.showSaveDialog(themeWindow,{
        defaultPath:"星幕-运行报告.json",filters:[{name:"运行报告",extensions:["json"]}]
      });
      if(out.canceled || !out.filePath || path.extname(out.filePath).toLowerCase()!==".json") return false;
      await fs.promises.writeFile(out.filePath,JSON.stringify(report,null,2),"utf8");
      return true;
    }
    if (action === "restart-overlay") {
      stopBootOverlayDaemon();
      syncBootOverlayDaemon(config);
      return buildBootOverlayStatus(loadConfig());
    }
    if (action === "diagnose") {
      return require("./diagnostics-runner").runHealthDiagnosis({
        config,
        safeMode,
        pendingClient,
        currentStatus,
        perfMode,
        builtinStartupVideos: BUILTIN_STARTUP_VIDEOS,
        resolveCodexTarget,
        verifyClient: require("./client-safety").verifyClient,
        fetchTargets,
        isEligiblePageTarget,
        buildBootOverlayStatus,
        resolveUnpackedPath,
        getVideoDecodeStatus: () => app.getGPUFeatureStatus().video_decode
      });
    }
    if (action === "info") {
      return {
        version: app.getVersion(),
        folder,
        channel,
        hasDiagnostics: Boolean(config.startupDiagnostics),
        hasCrashLog: crashLogger.hasLog()
      };
    }
    if (action === "crash-log") {
      if (!crashLogger.hasLog()) return { ok: false, empty: true };
      const openErr = await shell.openPath(crashLogger.logPath);
      return openErr ? { ok: false, error: openErr } : { ok: true };
    }
    if (action === "folder") {
      await fs.promises.mkdir(folder, { recursive: true });
      return !await shell.openPath(folder);
    }
    const diagnostic = Number.isFinite(value) ? startupHistory(config).find((entry) => entry.startedAt === value)
      : startupHistory(config)[0];
    const history = action === "diagnostics-history" ? startupHistory(config) : [];
    if ((action === "diagnostics" && diagnostic) || history.length) {
      const file = await dialog.showSaveDialog(themeWindow, {
        defaultPath: history.length ? "星幕-启动历史.json" : "星幕-启动诊断.json",
        filters: [{ name: "诊断记录", extensions: ["json"] }]
      });
      if (file.canceled || !file.filePath) return false;
      const format = ({ mode, startedAt, endingAtMs, clientReadyMs, clientState, skinAtMs, skinMs, skinState,
        frameAtMs, fadeStartedAtMs, fadeMs, fadeConfirmed, fadeFinishedAtMs, totalMs, outcome, issue, videoFallback }) => ({
        mode, startedAt, endingAtMs, clientReadyMs, clientState, skinAtMs, skinMs, skinState, frameAtMs,
        fadeStartedAtMs, fadeMs, fadeConfirmed, fadeFinishedAtMs, totalMs, outcome, issue, videoFallback,
        handoffWaitMs: Number.isFinite(fadeStartedAtMs) && Number.isFinite(endingAtMs)
          ? Math.max(0, fadeStartedAtMs - endingAtMs) : undefined
      });
      const report = history.length ? { version: app.getVersion(), records: history.map(format) }
        : { version: app.getVersion(), ...format(diagnostic) };
      await fs.promises.writeFile(file.filePath, JSON.stringify(report, null, 2), "utf8");
      return true;
    }
    if (action === "release") return shell.openExternal(`https://github.com/${channel}/releases`);
    if (action === "download-update" && value && typeof value === "object") {
      return updateController.downloadUpdate(event, value, config);
    }
    if (action === "run-installer") {
      return updateController.runInstaller();
    }
    if (action === "check-silent") return updateController.checkSilent(config);
    if (action === "check") return updateController.fetchLatestRelease();
    return null;
  });
  ipcMain.handle("theme-preview:launch", (event) => {
    if (!ownedByManager(event)) return;
    flushPendingDrafts();
    if (themeWindow && !themeWindow.isDestroyed()) themeWindow.close();
    void launchCodexDirectly();
  });
}

const gotSingleInstanceLock = isSmokeTest ? true : app.requestSingleInstanceLock();

let rendererRecoverTimestamps = [];
function registerCrashHandlers() {
  process.on("uncaughtException", (err) => {
    crashLogger.record("uncaughtException", err);
  });
  process.on("unhandledRejection", (reason) => {
    crashLogger.record("unhandledRejection", reason);
  });
  app.on("child-process-gone", (_event, details) => {
    if (details?.reason && details.reason !== "clean-exit") {
      crashLogger.record("child-process-gone", `${details.type || "unknown"}:${details.reason}:${details.exitCode}`);
    }
  });
  app.on("render-process-gone", (_event, webContents, details) => {
    if (!details?.reason || details.reason === "clean-exit") return;
    crashLogger.record("render-process-gone", `${details.reason}:${details.exitCode}`);
    const now = Date.now();
    rendererRecoverTimestamps = rendererRecoverTimestamps.filter((ts) => now - ts < 60 * 1000);
    if (rendererRecoverTimestamps.length >= 2) {
      if (safety) { safety.state.next=true; safety.save(); }
      return;
    }
    rendererRecoverTimestamps.push(now);
    const targetWin = themeWindow && !themeWindow.isDestroyed() && themeWindow.webContents === webContents
      ? themeWindow
      : communityWindow && !communityWindow.isDestroyed() && communityWindow.webContents === webContents
        ? communityWindow
        : null;
    if (targetWin) {
      setTimeout(() => {
        if (!targetWin.isDestroyed()) targetWin.webContents.reloadIgnoringCache();
      }, 350);
    }
  });
}

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  registerCrashHandlers();
  if (!isDemoMode) {
    try {
      safety=require("./client-safety").recovery(app.getPath("userData"),process.argv.includes("--safe-mode"));
      safeMode=safety.safe;
    } catch { safeMode=true; }
    if (safeMode) require("./cdp-client").blockConnections();
  }
  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-attach-webview", (event) => event.preventDefault());
  });
  app.on("second-instance", (_event, argv) => {
    if (argv.includes("--launch")) void launchCodexDirectly();
    else openThemePreview();
  });

  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    registerIpc();
    if (safeMode) { openThemePreview(); return; }
    setupTray();
    if (safety) setTimeout(()=>safety.healthy(),60000).unref();
    syncAutoRotateTimer();
    syncGlobalShortcuts();
    syncDayNightWatcher(loadConfig(), { applyNow: true });
    setupPowerMonitor();
    syncBootOverlayDaemon((() => {
      const initialBootCfg = loadConfig();
      if (!initialBootCfg.bootOverlayAudioMigrated) {
        const curBo = normalizeBootOverlayConfig(initialBootCfg.bootOverlay);
        const patch = { bootOverlayAudioMigrated: true };
        if (curBo.volume === 0) {
          patch.bootOverlay = { ...curBo, volume: DEFAULT_BOOT_OVERLAY.volume };
        }
        return saveConfig(patch);
      }
      return initialBootCfg;
    })());
    const startInTray = process.argv.includes("--tray") && !isDemoMode && !process.argv.includes("--launch");
    if (isDemoMode) createWindow();
    else if (process.argv.includes("--launch")) void launchCodexDirectly();
    else if (startInTray) startTargetWatcher();
    else openThemePreview();
  });
}

app.on("before-quit", (event) => {
  if (!quitting && safety?.state.cleanup && !safeMode && (registeredScripts.size || currentStatus.skinInjected || livePreviewDirty)) {
    event.preventDefault();
    quitting=true;
    stopBootOverlayDaemon();
    Promise.race([performSkinRemoval(),new Promise(resolve=>setTimeout(resolve,3500))])
      .then(result=>{ if(!result?.ok) crashLogger.record("exit-cleanup","timeout or incomplete"); })
      .catch(()=>{}).finally(()=>app.quit());
    return;
  }
  quitting=true;
  if (watcherTimer && watcherTimer !== "stopped") clearTimeout(watcherTimer);
  watcherTimer = "stopped";
  clearCachedSkinPayload();
  clearAutoRotateTimer();
  clearDayNightWatcher();
  unregisterGlobalShortcuts();
  teardownPowerMonitor();
  stopBootOverlayDaemon();
});

app.on("will-quit", () => {
  try { safety?.healthy(); } catch {}
  clearCachedSkinPayload();
  clearAutoRotateTimer();
  clearDayNightWatcher();
  unregisterGlobalShortcuts();
  teardownPowerMonitor();
  stopBootOverlayDaemon();
});

app.on("window-all-closed", () => {
  // 有系统托盘驻留时不直接退出，便于热重播与皮肤管理
  if (!trayController.hasTray()) {
    app.quit();
    return;
  }
  clearCachedSkinPayload();
  void session.defaultSession.clearCache().catch(() => {});
});
