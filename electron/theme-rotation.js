"use strict";

const AUTO_ROTATE_INTERVALS = [0, 30, 60, 120];
const AUTO_ROTATE_SCOPES = ["all", "builtin", "library", "favorites"];

function normalizeAutoRotateMinutes(value) {
  const num = Number(value);
  return AUTO_ROTATE_INTERVALS.includes(num) ? num : 0;
}

function normalizeAutoRotateScope(value) {
  return AUTO_ROTATE_SCOPES.includes(value) ? value : "all";
}

/**
 * Build candidate skin patches filtered by the selected rotation scope.
 */
function buildRotationCandidates({
  skinThemes,
  themeLibrary,
  scope,
  isWallpaperAvailable = () => true,
  normalizePreset = (preset) => preset
}) {
  const normalizedScope = normalizeAutoRotateScope(scope);
  const builtinCandidates = Object.entries(skinThemes || {}).map(([id, theme]) => ({
    key: `builtin:${id}`,
    kind: "builtin",
    id,
    label: theme?.label || id,
    skinPatch: {
      enabled: true,
      theme: id,
      accentColor: theme?.defaultAccent || "#f1acd3",
      customBackground: "",
      framing: null
    }
  }));

  if (normalizedScope === "builtin") {
    return builtinCandidates;
  }

  const libraryCandidates = [];
  for (const entry of Array.isArray(themeLibrary) ? themeLibrary : []) {
    if (!entry || typeof entry !== "object") continue;
    const preset = normalizePreset(entry.preset);
    if (!preset) continue;
    const wallpaper = typeof entry.wallpaper === "string" ? entry.wallpaper : "";
    if (wallpaper && !isWallpaperAvailable(wallpaper)) continue;
    const isFavorite = entry.favorite === true;
    if (normalizedScope === "favorites" && !isFavorite) continue;
    libraryCandidates.push({
      key: `library:${entry.key}`,
      kind: "library",
      id: preset.id,
      label: entry.name || preset.id,
      favorite: isFavorite,
      skinPatch: {
        enabled: true,
        theme: preset.id,
        accentColor: preset.accent,
        customBackground: wallpaper,
        framing: preset
      }
    });
  }

  if (normalizedScope === "library" || normalizedScope === "favorites") {
    return libraryCandidates;
  }
  return [...builtinCandidates, ...libraryCandidates];
}

/**
 * Pick the next theme candidate while avoiding immediate repeats when alternatives exist.
 */
function pickNextRotationCandidate({
  skinThemes,
  themeLibrary,
  scope,
  currentSkin,
  isWallpaperAvailable = () => true,
  normalizePreset = (preset) => preset,
  normalizePathKey = (file) => String(file || "").toLowerCase(),
  fallbackToBuiltin = false,
  skipIfSame = false,
  random = Math.random
}) {
  const normalizedScope = normalizeAutoRotateScope(scope);
  let candidates = buildRotationCandidates({
    skinThemes,
    themeLibrary,
    scope: normalizedScope,
    isWallpaperAvailable,
    normalizePreset
  });
  let usedFallback = false;

  if (candidates.length === 0 && fallbackToBuiltin && normalizedScope !== "builtin") {
    candidates = buildRotationCandidates({
      skinThemes,
      themeLibrary,
      scope: "builtin",
      isWallpaperAvailable,
      normalizePreset
    });
    usedFallback = candidates.length > 0;
  }

  if (candidates.length === 0) {
    return { candidate: null, usedFallback, empty: true, alreadyCurrent: false };
  }

  const curTheme = currentSkin?.theme || "";
  const curBg = currentSkin?.customBackground ? normalizePathKey(currentSkin.customBackground) : "";
  const curAccent = String(currentSkin?.accentColor || "").toLowerCase();

  const isSameAsCurrent = (candidate) => {
    const patch = candidate.skinPatch;
    const patchBg = patch.customBackground ? normalizePathKey(patch.customBackground) : "";
    if (patch.theme !== curTheme || patchBg !== curBg) return false;
    if (candidate.kind === "builtin") return true;
    return String(patch.accentColor || "").toLowerCase() === curAccent;
  };

  const nonCurrent = candidates.filter((candidate) => !isSameAsCurrent(candidate));
  if (nonCurrent.length > 0) {
    const roll = Math.floor(Math.max(0, Math.min(0.999999, Number(random()) || 0)) * nonCurrent.length);
    return { candidate: nonCurrent[roll], usedFallback, empty: false, alreadyCurrent: false };
  }

  if (skipIfSame) {
    return { candidate: null, usedFallback, empty: false, alreadyCurrent: true };
  }

  return { candidate: candidates[0], usedFallback, empty: false, alreadyCurrent: false };
}

module.exports = {
  AUTO_ROTATE_INTERVALS,
  AUTO_ROTATE_SCOPES,
  normalizeAutoRotateMinutes,
  normalizeAutoRotateScope,
  buildRotationCandidates,
  pickNextRotationCandidate
};
