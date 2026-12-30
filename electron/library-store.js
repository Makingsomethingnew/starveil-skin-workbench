"use strict";

function normalizeBuiltinStars(input, skinThemes) {
  if (!Array.isArray(input) || !skinThemes || typeof skinThemes !== "object") return [];
  const seen = new Set();
  for (const id of input) {
    if (typeof id === "string" && Object.hasOwn(skinThemes, id)) {
      seen.add(id);
      if (seen.size >= 64) break;
    }
  }
  return [...seen];
}

function normalizeQuickBarOrder(input) {
  const result = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return result;
  for (const source of ["featured", "favorites"]) {
    if (!Array.isArray(input[source])) continue;
    const seen = new Set();
    for (const id of input[source]) {
      if (typeof id === "string" && id.length > 0 && id.length <= 64) {
        seen.add(id);
        if (seen.size >= 128) break;
      }
    }
    if (seen.size > 0) result[source] = [...seen];
  }
  return result;
}

function normalizeLibraryManualOrder(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  for (const id of input) {
    if (typeof id === "string" && id.length > 0 && id.length <= 64) {
      seen.add(id);
      if (seen.size >= 512) break;
    }
  }
  return [...seen];
}

function encodeQuickBarOrderForBackup(order, libList, skinThemes) {
  const normalized = normalizeQuickBarOrder(order);
  const keyToIndex = new Map((libList || []).map((item, idx) => [item?.key, idx]));
  const out = {};
  for (const source of ["featured", "favorites"]) {
    if (!Array.isArray(normalized[source])) continue;
    const mapped = [];
    for (const id of normalized[source]) {
      if (id.startsWith("saved:")) {
        const idx = keyToIndex.get(id.slice(6));
        if (Number.isInteger(idx)) mapped.push("saved-idx:" + idx);
      } else if (skinThemes && Object.hasOwn(skinThemes, id)) {
        mapped.push(id);
      }
    }
    if (mapped.length) out[source] = mapped;
  }
  return out;
}

function remapQuickBarOrderForRestore(exportedOrder, additions, skinThemes) {
  if (!exportedOrder || typeof exportedOrder !== "object" || Array.isArray(exportedOrder)) return {};
  const list = Array.isArray(additions) ? additions : [];
  const out = {};
  for (const source of ["featured", "favorites"]) {
    if (!Array.isArray(exportedOrder[source])) continue;
    const seen = new Set();
    for (const id of exportedOrder[source]) {
      if (typeof id !== "string") continue;
      if (id.startsWith("saved-idx:")) {
        const idx = Number(id.slice(10));
        if (Number.isInteger(idx) && idx >= 0 && idx < list.length && list[idx]?.key) {
          seen.add("saved:" + list[idx].key);
        }
      } else if (skinThemes && Object.hasOwn(skinThemes, id)) {
        seen.add(id);
      }
      if (seen.size >= 128) break;
    }
    if (seen.size) out[source] = [...seen];
  }
  return out;
}

function inferCommunityMediaKind(entry, localWallpaperPath = "") {
  if (localWallpaperPath) {
    if (/\.(mp4|webm)$/i.test(localWallpaperPath)) return "video";
    if (/\.gif$/i.test(localWallpaperPath)) return "gif";
    if (/\.(png|jpe?g|webp|bmp)$/i.test(localWallpaperPath)) return "image";
  }
  const raw = [
    entry?.mediaType,
    entry?.backgroundType,
    entry?.wallpaperType,
    entry?.backgroundExt,
    ...(Array.isArray(entry?.tags) ? entry.tags : [])
  ].map((v) => String(v || "").toLowerCase()).join(" ");
  if (entry?.hasVideo === true || /\b(mp4|webm|video)\b/.test(raw) || raw.includes("动态")) return "video";
  if (entry?.isAnimated === true || /\bgif\b/.test(raw)) return "gif";
  if (/\b(png|jpe?g|webp|bmp|image|static)\b/.test(raw)) return "image";
  return "unknown";
}

module.exports = {
  normalizeBuiltinStars,
  normalizeQuickBarOrder,
  normalizeLibraryManualOrder,
  encodeQuickBarOrderForBackup,
  remapQuickBarOrderForRestore,
  inferCommunityMediaKind
};
