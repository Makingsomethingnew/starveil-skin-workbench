"use strict";

const OVERLAY_APPS = [
  {
    id: "codex",
    label: "Codex / ChatGPT",
    processNames: ["chatgpt", "codex"],
    ignoreSeparators: false,
    requireChromeClass: false,
    defaultWelcome: "Welcome to GPT World"
  },
  {
    id: "gemini",
    label: "Gemini (Antigravity)",
    processNames: ["antigravity"],
    ignoreSeparators: false,
    requireChromeClass: false,
    defaultWelcome: "Welcome to Gemini World"
  },
  {
    id: "deepseek",
    label: "DeepSeek Harness",
    processNames: ["deepseekharness"],
    ignoreSeparators: true,
    requireChromeClass: false,
    defaultWelcome: "Welcome to DeepSeek World"
  },
  {
    id: "claude",
    label: "Claude",
    processNames: ["claude"],
    ignoreSeparators: false,
    requireChromeClass: true,
    defaultWelcome: "Welcome to Claude World"
  }
];

const MAX_CUSTOM_OVERLAY_APPS = 12;
const RESERVED_PROCESS_NAMES = new Set([
  "explorer",
  "dwm",
  "csrss",
  "svchost",
  "winlogon",
  "lsass",
  "system",
  "idle",
  "taskmgr",
  "services",
  "smss",
  "wininit",
  "fontdrvhost",
  "sihost",
  "ctfmon",
  "searchhost",
  "shellexperiencehost",
  "startmenuexperiencehost",
  "starveilbootoverlay",
  "electron",
  "星幕皮肤工作台",
  ...OVERLAY_APPS.flatMap((item) => item.processNames)
]);

const VALID_APP_VIDEO_MODES = new Set(["global", "original", "alternate", "custom"]);
const VALID_AMBIENT_STYLES = new Set(["uniform", "vignette", "dark-veil"]);
const VALID_FIT_MODES = new Set(["smart", "cover", "contain"]);
const VALID_WELCOME_POSITIONS = new Set(["top", "top-right", "bottom"]);

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  return Number.isFinite(num) ? Math.max(min, Math.min(max, Math.round(num))) : fallback;
}

function normalizeWelcomeText(value, fallback = "") {
  if (value === undefined || value === null) return String(fallback || "").slice(0, 64);
  return String(value).replace(/[\r\n\0]+/g, " ").trim().slice(0, 64);
}

function normalizeAppOverride(input, defaultWelcome = "") {
  const src = input && typeof input === "object" ? input : {};
  const rawMode = typeof src.videoMode === "string" ? src.videoMode.trim().toLowerCase() : "global";
  const videoPath = typeof src.videoPath === "string" ? src.videoPath.trim() : "";
  const videoName = typeof src.videoName === "string" ? src.videoName.trim().slice(0, 120) : "";
  let videoMode = VALID_APP_VIDEO_MODES.has(rawMode) ? rawMode : "global";
  if (videoMode === "custom" && !videoPath) videoMode = "global";

  let volume = null;
  if (src.volume !== null && src.volume !== undefined && src.volume !== "") {
    const num = Number(src.volume);
    if (Number.isFinite(num)) volume = clampInt(num, 0, 100, 85);
  }

  return {
    videoMode,
    videoPath: videoMode === "custom" ? videoPath : "",
    videoName: videoMode === "custom" ? videoName : "",
    welcomeText: normalizeWelcomeText(src.welcomeText, defaultWelcome),
    backdrop: ["off","vignette","dark-veil","uniform"].includes(src.backdrop)?src.backdrop:"global",
    backdropOpacity: src.backdropOpacity ? clampInt(src.backdropOpacity,5,40,12) : 0,
    speed: src.speed ? clampInt(src.speed,50,200,100) : 0,
    volume
  };
}

function buildDefaultAppSettings() {
  const settings = {};
  for (const appDef of OVERLAY_APPS) {
    settings[appDef.id] = normalizeAppOverride(null, appDef.defaultWelcome);
  }
  return settings;
}

const DEFAULT_BOOT_OVERLAY = {
  enabled: true,
  apps: {
    codex: true,
    gemini: true,
    deepseek: true,
    claude: false
  },
  appSettings: buildDefaultAppSettings(),
  customApps: [],
  welcomeTitleEnabled: true,
  clipStart: 0, clipEnd: 0, speed: 100, fadeIn: 100, fadeOut: 650,
  maxDurationSec: 0,
  quietHours: {
    enabled: false,
    startHour: 23,
    endHour: 7
  },
  keepAmbientBackground: false,
  ambientSkipCodex: true,
  ambientOpacity: 12,
  ambientStyle: "vignette",
  smartFinish: false,
  cooldownSec: 0,
  randomVideoEnabled: false,
  fitMode: "smart",
  welcomePosition: "top",
  muted: false,
  skipFullscreen: true,
  muteOnMeeting: false,
  progressBar: false,
  volume: 85,
  clickToSkip: true
};

function sanitizeCustomProcessName(raw) {
  if (typeof raw !== "string") return "";
  let cleaned = raw.trim().replace(/^["']|["']$/g, "");
  if (!cleaned) return "";
  if (/[\\/]/.test(cleaned)) {
    cleaned = cleaned.split(/[\\/]/).pop() || "";
  }
  cleaned = cleaned.replace(/\.exe$/i, "").trim().toLowerCase();
  if (!cleaned || cleaned.length > 64) return "";
  if (/[\0\r\n"'<>|:*?\\/]/.test(cleaned)) return "";
  if (RESERVED_PROCESS_NAMES.has(cleaned)) return "";
  if (RESERVED_PROCESS_NAMES.has(cleaned.replace(/[-_\s]+/g, ""))) return "";
  return cleaned;
}

function makeCustomAppId(processName, existingIds = new Set()) {
  const baseSlug = String(processName || "app")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "app";
  let candidate = "custom-" + baseSlug.slice(0, 28);
  let suffix = 2;
  while (existingIds.has(candidate)) {
    candidate = "custom-" + baseSlug.slice(0, 24) + "-" + suffix;
    suffix++;
  }
  return candidate;
}

function normalizeCustomApps(input) {
  if (!Array.isArray(input)) return [];
  const result = [];
  const seenProcs = new Set();
  const seenIds = new Set(OVERLAY_APPS.map((item) => item.id));
  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    const processName = sanitizeCustomProcessName(item.processName || item.process || "");
    if (!processName || seenProcs.has(processName)) continue;
    seenProcs.add(processName);

    const rawId = typeof item.id === "string" && /^custom-[a-z0-9-]+$/i.test(item.id.trim())
      ? item.id.trim().toLowerCase()
      : "";
    const id = rawId && !seenIds.has(rawId) ? rawId : makeCustomAppId(processName, seenIds);
    seenIds.add(id);

    const label = normalizeWelcomeText(item.label, processName) || processName;
    const override = normalizeAppOverride(item, `Welcome to ${label} World`);
    result.push({
      id,
      label: label.slice(0, 40),
      processName,
      enabled: item.enabled !== false,
      ...override
    });
    if (result.length >= MAX_CUSTOM_OVERLAY_APPS) break;
  }
  return result;
}

function normalizeQuietHours(input) {
  const src = input && typeof input === "object" ? input : {};
  return {
    enabled: typeof src.enabled === "boolean" ? src.enabled : DEFAULT_BOOT_OVERLAY.quietHours.enabled,
    startHour: clampInt(src.startHour, 0, 23, DEFAULT_BOOT_OVERLAY.quietHours.startHour),
    endHour: clampInt(src.endHour, 0, 23, DEFAULT_BOOT_OVERLAY.quietHours.endHour)
  };
}

function isHourInQuietHours(quietHours, hour = new Date().getHours()) {
  const q = normalizeQuietHours(quietHours);
  if (!q.enabled) return false;
  const h = clampInt(hour, 0, 23, 0);
  if (q.startHour === q.endHour) return true;
  if (q.startHour < q.endHour) return h >= q.startHour && h < q.endHour;
  return h >= q.startHour || h < q.endHour;
}

function normalizeMaxDurationSec(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return clampInt(num, 3, 30, 0);
}

function normalizeBootOverlayConfig(input) {
  const src = input && typeof input === "object" ? input : {};
  const srcApps = src.apps && typeof src.apps === "object" ? src.apps : {};
  const srcAppSettings = src.appSettings && typeof src.appSettings === "object" ? src.appSettings : {};
  const apps = {};
  const appSettings = {};
  for (const appDef of OVERLAY_APPS) {
    const defVal = Boolean(DEFAULT_BOOT_OVERLAY.apps[appDef.id]);
    apps[appDef.id] = typeof srcApps[appDef.id] === "boolean" ? srcApps[appDef.id] : defVal;
    appSettings[appDef.id] = normalizeAppOverride(srcAppSettings[appDef.id], appDef.defaultWelcome);
  }
  return {
    enabled: typeof src.enabled === "boolean" ? src.enabled : DEFAULT_BOOT_OVERLAY.enabled,
    apps,
    appSettings,
    customApps: normalizeCustomApps(src.customApps),
    welcomeTitleEnabled: typeof src.welcomeTitleEnabled === "boolean"
      ? src.welcomeTitleEnabled
      : DEFAULT_BOOT_OVERLAY.welcomeTitleEnabled,
    clipStart: clampInt(src.clipStart,0,3600000,0),
    clipEnd: Number(src.clipEnd) >= clampInt(src.clipStart,0,3600000,0) + 500 ? clampInt(src.clipEnd,500,3600500,0) : 0,
    speed: clampInt(src.speed,50,200,100),
    fadeIn: clampInt(src.fadeIn,0,2500,100),
    fadeOut: clampInt(src.fadeOut,0,2500,650),
    maxDurationSec: normalizeMaxDurationSec(src.maxDurationSec),
    quietHours: normalizeQuietHours(src.quietHours),
    keepAmbientBackground: typeof src.keepAmbientBackground === "boolean"
      ? src.keepAmbientBackground
      : DEFAULT_BOOT_OVERLAY.keepAmbientBackground,
    ambientSkipCodex: typeof src.ambientSkipCodex === "boolean"
      ? src.ambientSkipCodex
      : DEFAULT_BOOT_OVERLAY.ambientSkipCodex,
    ambientOpacity: clampInt(src.ambientOpacity, 5, 40, DEFAULT_BOOT_OVERLAY.ambientOpacity),
    ambientStyle: typeof src.ambientStyle === "string" && VALID_AMBIENT_STYLES.has(src.ambientStyle.trim().toLowerCase())
      ? src.ambientStyle.trim().toLowerCase()
      : DEFAULT_BOOT_OVERLAY.ambientStyle,
    smartFinish: src.smartFinish === true,
    cooldownSec: [0,30,300,86400].includes(src.cooldownSec) ? src.cooldownSec : 0,
    randomVideoEnabled: typeof src.randomVideoEnabled === "boolean"
      ? src.randomVideoEnabled
      : DEFAULT_BOOT_OVERLAY.randomVideoEnabled,
    fitMode: typeof src.fitMode === "string" && VALID_FIT_MODES.has(src.fitMode.trim().toLowerCase())
      ? src.fitMode.trim().toLowerCase()
      : DEFAULT_BOOT_OVERLAY.fitMode,
    welcomePosition: typeof src.welcomePosition === "string" && VALID_WELCOME_POSITIONS.has(src.welcomePosition.trim().toLowerCase())
      ? src.welcomePosition.trim().toLowerCase()
      : DEFAULT_BOOT_OVERLAY.welcomePosition,
    muted: typeof src.muted === "boolean" ? src.muted : DEFAULT_BOOT_OVERLAY.muted,
    skipFullscreen: typeof src.skipFullscreen === "boolean" ? src.skipFullscreen : DEFAULT_BOOT_OVERLAY.skipFullscreen,
    muteOnMeeting: typeof src.muteOnMeeting === "boolean" ? src.muteOnMeeting : DEFAULT_BOOT_OVERLAY.muteOnMeeting,
    progressBar: typeof src.progressBar === "boolean" ? src.progressBar : DEFAULT_BOOT_OVERLAY.progressBar,
    volume: clampInt(src.volume, 0, 100, DEFAULT_BOOT_OVERLAY.volume),
    clickToSkip: typeof src.clickToSkip === "boolean"
      ? src.clickToSkip
      : DEFAULT_BOOT_OVERLAY.clickToSkip
  };
}

function listAllOverlayApps(config) {
  const normalized = normalizeBootOverlayConfig(config);
  const builtins = OVERLAY_APPS.map((appDef) => ({
    id: appDef.id,
    label: appDef.label,
    processNames: appDef.processNames,
    processLabel: appDef.processNames.join(" / "),
    isCustom: false,
    enabled: Boolean(normalized.apps[appDef.id]),
    ...(normalized.appSettings[appDef.id] || normalizeAppOverride(null, appDef.defaultWelcome))
  }));
  const customs = normalized.customApps.map((item) => ({
    id: item.id,
    label: item.label,
    processNames: [item.processName],
    processName: item.processName,
    processLabel: item.processName + ".exe",
    isCustom: true,
    enabled: Boolean(item.enabled),
    videoMode: item.videoMode,
    videoPath: item.videoPath,
    videoName: item.videoName,
    welcomeText: item.welcomeText,
    backdrop:item.backdrop,backdropOpacity:item.backdropOpacity,
    speed: item.speed,
    volume: item.volume
  }));
  return [...builtins, ...customs];
}

function hasAnyEnabledOverlayApp(config) {
  const normalized = normalizeBootOverlayConfig(config);
  if (!normalized.enabled) return false;
  return OVERLAY_APPS.some((appDef) => normalized.apps[appDef.id] === true) ||
    normalized.customApps.some((item) => item.enabled === true);
}

function matchesOverlayProcess(appDef, procName) {
  if (!appDef || typeof procName !== "string") return false;
  let normalized = procName.trim().toLowerCase().replace(/\.exe$/i, "");
  if (!normalized) return false;
  if (appDef.ignoreSeparators) {
    normalized = normalized.replace(/[-_\s]+/g, "");
  }
  return Array.isArray(appDef.processNames) && appDef.processNames.some((candidate) => candidate === normalized);
}

function isNativeOverlayVideoPath(filePath) {
  return /\.(mp4|wmv|mov|m4v|avi)$/i.test(String(filePath || ""));
}

module.exports = {
  OVERLAY_APPS,
  MAX_CUSTOM_OVERLAY_APPS,
  RESERVED_PROCESS_NAMES,
  DEFAULT_BOOT_OVERLAY,
  sanitizeCustomProcessName,
  makeCustomAppId,
  normalizeAppOverride,
  normalizeCustomApps,
  normalizeQuietHours,
  isHourInQuietHours,
  normalizeMaxDurationSec,
  normalizeBootOverlayConfig,
  listAllOverlayApps,
  hasAnyEnabledOverlayApp,
  matchesOverlayProcess,
  isNativeOverlayVideoPath
};
