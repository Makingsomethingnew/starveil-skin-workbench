"use strict";

const {
  normalizeHexColor,
  hexToRgb,
  mixHex,
  contrastInkForHex,
  directionalVeilGradient
} = require("./workbench-utils");

function bounded(value, min, max, fallback) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function buildFramingPalette(accentColor, themeId) {
  const [ar, ag, ab] = hexToRgb(accentColor);
  const isSakura = themeId === "sakura";
  const mix = (base, ratio) => base.map((v, i) => Math.round(v + ([ar, ag, ab][i] - v) * ratio));
  const veil = isSakura ? [13, 9, 24] : mix([7, 9, 15], 0.05);
  const surface = isSakura ? [13, 10, 24] : mix([9, 12, 19], 0.06);
  const composer = isSakura ? [17, 12, 30] : mix([12, 15, 23], 0.07);
  const bubble = mix([22, 18, 32], 0.34);
  return {
    veilRgb: veil.join(" "),
    surfaceRgb: surface.join(" "),
    composerRgb: composer.join(" "),
    bubbleRgb: bubble.join(" "),
    accentRgb: `${ar}, ${ag}, ${ab}`
  };
}

function replaceAccentTokens(cssText, { themeId, themeDef, accentColor }) {
  const accent = normalizeHexColor(accentColor) || normalizeHexColor(themeDef?.defaultAccent) || "#f1acd3";
  const defaultAccent = normalizeHexColor(themeDef?.defaultAccent) || "#f1acd3";
  const accentRgb = hexToRgb(accent).join(", ");
  const accentBright = mixHex(accent, "#ffffff", 0.70);
  const accentSoftText = mixHex(accent, "#ffffff", 0.80);
  const accentDeep = mixHex(accent, "#0a0814", 0.82);
  let out = String(cssText || "");

  if (themeId === "sakura") {
    if (accent !== defaultAccent) {
      out = out
        .replace(/241, 172, 211|217, 114, 174|221, 128, 180|150, 66, 122|255, 205, 232/g, accentRgb)
        .replace(/#f1acd3|#f4c6e1/gi, accent)
        .replace(/#f5b9dc/gi, accentSoftText)
        .replace(/#ffd4ec|#ffd9ef/gi, accentBright)
        .replace(/#d972ae/gi, accentDeep);
    }
  } else if (themeId !== "moss" || accent !== defaultAccent || themeDef?.accentRgb) {
    out = out
      .replace(/229, 36, 33|255, 75, 71|145, 24, 24|110, 12, 14/g, accentRgb)
      .replace(/#e52421|#ef4444/gi, accent)
      .replace(/#ff4b47|#ff8582|#ff5a56|#f87171/gi, accentBright)
      .replace(/#ff5854/gi, accentSoftText)
      .replace(/#dc2626|#c81e1c/gi, accentDeep);
  }

  const accentInk = contrastInkForHex(accent);
  out += `\n:root[data-moss-skin="active"], html[data-moss-skin="active"] [data-theme] { --color-text-on-accent: ${accentInk} !important; --color-text-primary-solid: ${accentInk} !important; }\n`;
  return out;
}

function buildSkinCss({
  cssText = "",
  themeId = "sakura",
  themeDef = {},
  accentColor = "#f1acd3",
  wallpaperDataUrl = "",
  customBgMtime = 0,
  framing = null,
  videoWallpaper = false
} = {}) {
  const accent = normalizeHexColor(accentColor) || normalizeHexColor(themeDef?.defaultAccent) || "#f1acd3";
  let out = replaceAccentTokens(cssText, { themeId, themeDef, accentColor: accent });
  const palette = buildFramingPalette(accent, themeId);

  if (wallpaperDataUrl) {
    out += `\n:root[data-moss-skin="active"] { --moss-wallpaper-url: url("${wallpaperDataUrl}"); }\n`;
  }

  if (themeId === "sakura") {
    out = out.replace(/url\(["']?__SAKURA_BACKGROUND_DATA_URL__["']?\)/g, wallpaperDataUrl ? "var(--moss-wallpaper-url)" : "none");
  }

  const bgBlur = bounded(framing?.bgBlur, 0, 12, 0);
  const zoom=bounded(framing?.zoom,100,300,100)/100;
  const bgBrightness = bounded(framing?.bgBrightness, 60, 130, 100);
  const bgFilterParts = [];
  if (bgBlur > 0) bgFilterParts.push(`blur(${bgBlur}px)`);
  if (bgBrightness !== 100) bgFilterParts.push(`brightness(${bgBrightness}%)`);
  const bgFilter = bgFilterParts.join(" ");

  if (!videoWallpaper && wallpaperDataUrl) {
    const shadePercent = bounded(framing?.shade, 0, 90, 36);
    const x = bounded(framing?.x, 0, 100, 50);
    const y = bounded(framing?.y, 0, 100, 50);
    const fit = framing?.fit === "contain" ? "contain" : "cover";
    const defaultPos = themeDef.wallpaper && !customBgMtime ? `${themeDef.wallpaperX ?? 100}% center` : "center";
    const defaultShade = (!customBgMtime && themeDef.shade)
      || "linear-gradient(90deg, rgba(6, 8, 13, 0.68), rgba(6, 8, 13, 0.20))";

    if (bgFilter || zoom>1) {
      const pos = framing ? `${x}% ${y}%` : defaultPos;
      const veil = framing ? directionalVeilGradient(shadePercent, palette.veilRgb) : defaultShade;
      const inset = bgBlur > 0 && fit !== "contain" ? `-${Math.min(28, bgBlur * 2)}px` : "0";
      out += `\nhtml[data-moss-skin="active"] {
  isolation: isolate;
  background-color: rgb(${palette.veilRgb}) !important;
  background-image: none !important;
}
html[data-moss-skin="active"]::before {
  content: "";
  position: fixed;
  inset: ${inset};
  z-index: -2;
  pointer-events: none;
  background-image: var(--moss-wallpaper-url);
  background-position: ${pos};
  background-size: ${fit};
  background-repeat: no-repeat;
  filter: ${bgFilter||"none"};
  transform-origin:${pos};transform:scale(${zoom});
}
html[data-moss-skin="active"]::after {
  content: "";
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background: ${veil};
}\n`;
    } else if (themeId === "sakura") {
      if (framing) {
        out += `\nhtml[data-moss-skin="active"] {
  background-color: rgb(${palette.veilRgb}) !important;
  background-image: ${directionalVeilGradient(shadePercent, palette.veilRgb)}, var(--moss-wallpaper-url) !important;
  background-position: center, ${x}% ${y}% !important;
  background-size: auto, ${fit} !important;
}\n`;
      }
    } else if (framing) {
      out += `\nhtml[data-moss-skin="active"] {
  background-color: rgb(${palette.veilRgb}) !important;
  background-image: ${directionalVeilGradient(shadePercent, palette.veilRgb)}, var(--moss-wallpaper-url) !important;
  background-position: center, ${x}% ${y}% !important;
  background-size: auto, ${fit} !important;
  background-repeat: no-repeat !important;
  background-attachment: fixed, fixed !important;
}\n`;
    } else {
      out += `\nhtml[data-moss-skin="active"] {
  background-image: ${defaultShade}, var(--moss-wallpaper-url) !important;
  background-position: center, ${defaultPos} !important;
  background-size: auto, cover !important;
  background-repeat: no-repeat !important;
  background-attachment: fixed, fixed !important;
}\n`;
    }
  }

  if (framing && Number.isFinite(framing.sidebar)) {
    const alpha = (key, fallback) => bounded(framing[key], 0, 100, fallback) / 100;
    const blurPx = bounded(framing.blur, 0, 24, 16);
    const panelBlur = blurPx === 0 ? "none" : `blur(${blurPx}px) saturate(1.15)`;
    const softBlur = blurPx === 0 ? "none" : `blur(${Math.max(2, Math.round(blurPx * 0.65))}px)`;
    out += `\nhtml[data-moss-skin="active"] {
  --color-token-side-bar-background: rgb(${palette.surfaceRgb} / ${alpha("sidebar", 74)}) !important;
  --color-background-composer-surface: rgb(${palette.composerRgb} / ${alpha("composer", 84)}) !important;
  --color-background-user-message: rgb(${palette.bubbleRgb} / ${alpha("bubble", 62)}) !important;
}
html[data-moss-skin="active"] aside.app-shell-left-panel { background-color: var(--color-token-side-bar-background) !important; backdrop-filter: ${panelBlur} !important; }
html[data-moss-skin="active"] aside.app-shell-left-panel #app-shell-sidebar { background-color: transparent !important; }
html[data-moss-skin="active"] [class*="ComposerLayoutBody"],
html[data-moss-skin="active"] [data-composer-body] { background-color: var(--color-background-composer-surface) !important; backdrop-filter: ${panelBlur} !important; }
html[data-moss-skin="active"] [data-message-author-role="user"],
html[data-moss-skin="active"] [class*="UserMessage"] {
  border: 1px solid rgba(${palette.accentRgb}, 0.22);
  backdrop-filter: ${softBlur} !important;
}
html[data-moss-skin="active"] pre {
  backdrop-filter: ${softBlur} !important;
}\n`;
  }

  if (videoWallpaper) {
    const shadePercent = bounded(framing?.shade, 0, 90, 36);
    const videoFit = framing?.fit === "contain" ? "contain" : "cover";
    const videoScale = zoom*(bgBlur > 0 && videoFit !== "contain" ? +(1 + bgBlur * 0.008).toFixed(3) : 1);
    out += `\nhtml[data-moss-skin="active"] { isolation: isolate; }
#moss-video-wallpaper { position: fixed; inset: 0; z-index: -1; pointer-events: none; overflow: hidden; }
#moss-video-wallpaper video { width: 100%; height: 100%; object-fit: ${videoFit};
  object-position: ${bounded(framing?.x, 0, 100, 50)}% ${bounded(framing?.y, 0, 100, 50)}%;${bgFilter ? ` filter: ${bgFilter};` : ""}${videoScale > 1 ? ` transform-origin:${bounded(framing?.x,0,100,50)}% ${bounded(framing?.y,0,100,50)}%; transform: scale(${videoScale});` : ""} }
#moss-video-wallpaper::after { content: ""; position: absolute; inset: 0; background: ${directionalVeilGradient(shadePercent, palette.veilRgb)}; }\n`;
  }

  return out;
}

module.exports = {
  buildFramingPalette,
  buildSkinCss
};
