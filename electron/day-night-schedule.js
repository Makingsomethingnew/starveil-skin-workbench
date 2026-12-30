"use strict";

const DAY_NIGHT_MODES = ["off", "system", "schedule"];
const DEFAULT_DAY_NIGHT = {
  mode: "off",
  dayStartHour: 7,
  nightStartHour: 19,
  dayThemeRef: "builtin:elevator",
  nightThemeRef: "builtin:sakura"
};

function normalizeThemeRef(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (trimmed.length > 80) return "";
  return /^(?:builtin:[a-zA-Z0-9_-]+|library:[a-f\d-]{36})$/i.test(trimmed) ? trimmed : "";
}

function normalizeHour(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(23, Math.trunc(num)));
}

function normalizeDayNightConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const mode = DAY_NIGHT_MODES.includes(src.mode) ? src.mode : DEFAULT_DAY_NIGHT.mode;
  let dayStartHour = normalizeHour(src.dayStartHour, DEFAULT_DAY_NIGHT.dayStartHour);
  let nightStartHour = normalizeHour(src.nightStartHour, DEFAULT_DAY_NIGHT.nightStartHour);
  if (dayStartHour === nightStartHour) {
    dayStartHour = DEFAULT_DAY_NIGHT.dayStartHour;
    nightStartHour = DEFAULT_DAY_NIGHT.nightStartHour;
  }
  return {
    mode,
    dayStartHour,
    nightStartHour,
    dayThemeRef: normalizeThemeRef(src.dayThemeRef) || DEFAULT_DAY_NIGHT.dayThemeRef,
    nightThemeRef: normalizeThemeRef(src.nightThemeRef) || DEFAULT_DAY_NIGHT.nightThemeRef
  };
}

function resolveDayNightPeriod({ mode, dayStartHour, nightStartHour, systemDark = false, now = new Date() }) {
  if (!DAY_NIGHT_MODES.includes(mode) || mode === "off") return null;
  if (mode === "system") return systemDark ? "night" : "day";
  const dayH = normalizeHour(dayStartHour, DEFAULT_DAY_NIGHT.dayStartHour);
  const nightH = normalizeHour(nightStartHour, DEFAULT_DAY_NIGHT.nightStartHour);
  const hour = now instanceof Date ? now.getHours() : normalizeHour(now, 12);
  if (dayH < nightH) {
    return hour >= dayH && hour < nightH ? "day" : "night";
  }
  return hour >= dayH || hour < nightH ? "day" : "night";
}

function resolveThemeRefSkinPatch(
  ref,
  { skinThemes, themeLibrary, isWallpaperAvailable = () => true, normalizePreset = (v) => v }
) {
  const normalized = normalizeThemeRef(ref);
  if (!normalized) return null;
  if (normalized.startsWith("builtin:")) {
    const id = normalized.slice(8);
    if (!skinThemes || !Object.hasOwn(skinThemes, id)) return null;
    const theme = skinThemes[id];
    return {
      kind: "builtin",
      ref: normalized,
      id,
      label: theme?.label || id,
      skinPatch: {
        enabled: true,
        theme: id,
        accentColor: theme?.defaultAccent || "#f1acd3",
        customBackground: "",
        framing: null
      }
    };
  }
  const key = normalized.slice(8).toLowerCase();
  const entry = (Array.isArray(themeLibrary) ? themeLibrary : []).find(
    (item) => typeof item?.key === "string" && item.key.toLowerCase() === key
  );
  if (!entry) return null;
  const preset = normalizePreset(entry.preset);
  if (!preset) return null;
  const wallpaper = typeof entry.wallpaper === "string" ? entry.wallpaper : "";
  if (wallpaper && !isWallpaperAvailable(wallpaper)) return null;
  return {
    kind: "library",
    ref: normalized,
    id: preset.id,
    label: entry.name || preset.id,
    skinPatch: {
      enabled: true,
      theme: preset.id,
      accentColor: preset.accent,
      customBackground: wallpaper,
      framing: preset
    }
  };
}

function remapDayNightRefsForRestore(dayNight, dayNightLibraryIndexes, additions, existingEntries) {
  const normalized = normalizeDayNightConfig(dayNight);
  const availableKeys = new Set(
    [...(Array.isArray(existingEntries) ? existingEntries : []), ...(Array.isArray(additions) ? additions : [])]
      .map((entry) => (typeof entry?.key === "string" ? entry.key.toLowerCase() : ""))
      .filter(Boolean)
  );
  const indexes = dayNightLibraryIndexes && typeof dayNightLibraryIndexes === "object" ? dayNightLibraryIndexes : {};
  const resolveSlot = (ref, indexVal, fallback) => {
    if (Number.isInteger(indexVal) && indexVal >= 0 && Array.isArray(additions) && additions[indexVal]?.key) {
      return `library:${additions[indexVal].key}`;
    }
    if (typeof ref === "string" && ref.startsWith("library:")) {
      const key = ref.slice(8).toLowerCase();
      return availableKeys.has(key) ? ref : fallback;
    }
    return ref;
  };
  return normalizeDayNightConfig({
    ...normalized,
    dayThemeRef: resolveSlot(normalized.dayThemeRef, indexes.day, DEFAULT_DAY_NIGHT.dayThemeRef),
    nightThemeRef: resolveSlot(normalized.nightThemeRef, indexes.night, DEFAULT_DAY_NIGHT.nightThemeRef)
  });
}

module.exports = {
  DAY_NIGHT_MODES,
  DEFAULT_DAY_NIGHT,
  normalizeThemeRef,
  normalizeHour,
  normalizeDayNightConfig,
  resolveDayNightPeriod,
  resolveThemeRefSkinPatch,
  remapDayNightRefsForRestore
};
