"use strict";

/**
 * 构造在 Codex 渲染进程中执行的自包含、幂等皮肤注入脚本
 */
// Inspect only our own runtime stylesheet. An attached element alone can still
// mean that the page refused the stylesheet or the rules were disabled.
const skinStyleReady = `(function () {
  var root = document.documentElement, style = document.getElementById("moss-codex-skin-style");
  if (!root || root.getAttribute("data-moss-skin") !== "active" || !style || !style.isConnected) return false;
  try { return Boolean(style.sheet && !style.sheet.disabled && style.sheet.cssRules.length); }
  catch (_) { return false; }
})()`;

function buildInjectionScript(cssText, skinConfig = {}) {
  const payload = {
    focusDim: skinConfig.focusDim === true,
    dim:Math.min(75,Math.max(10,Number(skinConfig.focusStrength)||38))/100,
    idleMs:Math.min(300,Math.max(5,Number(skinConfig.focusSeconds)||15))*1000,
    css: String(cssText || ""),
    scanlines: skinConfig.scanlines !== false,
    hudBadge: false,
    accentColor: String(skinConfig.accentColor || "#f1acd3"),
    videoUrl: skinConfig.videoUrl || "",
    videoKey: skinConfig.videoKey || "",
    videoPowerPaused: Boolean(skinConfig.videoPowerPaused)
  };

  return `(function () {
    var cfg = ${JSON.stringify(payload)};
    var STYLE_ID = "moss-codex-skin-style";
    var RAIL_ID = "moss-skin-top-rail";
    var SCAN_ID = "moss-skin-scanlines";
    var BADGE_ID = "moss-skin-hud-badge";
    var VIDEO_ID = "moss-video-wallpaper";

    function removeById(id) {
      var el = document.getElementById(id);
      if (el && el.disposeWallpaper) el.disposeWallpaper();
      if (el && el.parentNode) el.parentNode.removeChild(el);
    }

    function cleanup() {
      document.removeEventListener("DOMContentLoaded", applyTheme);
      if (window.__MOSS_SKIN_CLEANUP__ === cleanup) delete window.__MOSS_SKIN_CLEANUP__;
      if (window.__starveilStopDim) window.__starveilStopDim();
      if (document.documentElement) {
        document.documentElement.removeAttribute("data-moss-skin");
        document.documentElement.style.removeProperty("--moss-accent");
      }
      removeById(STYLE_ID);
      removeById(RAIL_ID);
      removeById(SCAN_ID);
      removeById(BADGE_ID);
      removeById(VIDEO_ID);
      return { cleaned: true };
    }

    window.__MOSS_SKIN_CLEANUP__ = cleanup;

    function applyTheme() {
      if (window.__MOSS_SKIN_CLEANUP__ !== cleanup) return;
      var root = document.documentElement;
      if (!root) return;
      root.setAttribute("data-moss-skin", "active");
      root.style.setProperty("--moss-accent", cfg.accentColor);

      var head = document.head || root;
      var styleEl = document.getElementById(STYLE_ID);
      if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = STYLE_ID;
        head.appendChild(styleEl);
      }
      styleEl.textContent = cfg.css;

      if (!document.body) return;
      window.__mossVideoPowerPaused = Boolean(cfg.videoPowerPaused);
      var existingVideo = document.getElementById(VIDEO_ID);
      if (!cfg.videoUrl || (existingVideo && existingVideo.dataset.mediaKey !== cfg.videoKey)) {
        removeById(VIDEO_ID);
        existingVideo = null;
      }
      if (existingVideo) {
        document.dispatchEvent(new Event("moss-video-state"));
      }
      if (cfg.videoUrl && !existingVideo) {
        var layer = document.createElement("div");
        layer.id = VIDEO_ID;
        layer.dataset.mediaKey = cfg.videoKey;
        layer.setAttribute("aria-hidden", "true");
        layer.hidden = true;
        var video = document.createElement("video");
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        function showDecodedFrame() {
          if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) layer.hidden = false;
        }
        // A paused video can display its decoded first frame during the startup hold.
        video.addEventListener("loadeddata", showDecodedFrame);
        video.addEventListener("playing", showDecodedFrame);
        video.addEventListener("error", function () { layer.hidden = true; });
        layer.appendChild(video);
        document.body.prepend(layer);
        function syncPlayback() {
          if (document.hidden || window.__mossVideoPowerPaused === true) video.pause();
          else video.play().catch(function () {});
        }
        layer.disposeWallpaper = function () {
          document.removeEventListener("visibilitychange", syncPlayback);
          document.removeEventListener("moss-video-state", syncPlayback);
          video.pause();
          video.removeAttribute("src");
          video.load();
        };
        document.addEventListener("visibilitychange", syncPlayback);
        document.addEventListener("moss-video-state", syncPlayback);
        video.preload = "auto";
        video.src = cfg.videoUrl;
        showDecodedFrame();
        syncPlayback();
      }

      if (window.__starveilStopDim) window.__starveilStopDim();
      if (cfg.focusDim) {
        var veil = document.createElement("div");
        veil.setAttribute("aria-hidden","true");
        veil.style.cssText="position:fixed;inset:0;pointer-events:none;z-index:-1;background:#040815;opacity:0;transition:opacity 260ms ease";
        root.appendChild(veil);
        var idle;
        function clearDim(){ clearTimeout(idle); veil.style.opacity="0"; }
        function dim(){
          if (document.hidden || !document.hasFocus()) return clearDim();
          clearTimeout(idle);
          veil.style.opacity=String(cfg.dim);
          idle=setTimeout(clearDim,cfg.idleMs);
        }
        var activity=["focus","wheel","pointerdown","keydown"];
        activity.forEach(function(name){window.addEventListener(name,dim,{passive:true})});
        window.addEventListener("blur",clearDim);
        document.addEventListener("visibilitychange",dim);
        window.__starveilStopDim=function(){
          clearDim();veil.remove();
          activity.forEach(function(name){window.removeEventListener(name,dim)});
          window.removeEventListener("blur",clearDim);
          document.removeEventListener("visibilitychange",dim);
          delete window.__starveilStopDim;
        };
        dim();
      }

      if (!document.getElementById(RAIL_ID)) {
        var rail = document.createElement("div");
        rail.id = RAIL_ID;
        rail.setAttribute("aria-hidden", "true");
        document.body.appendChild(rail);
      }

      if (cfg.scanlines) {
        if (!document.getElementById(SCAN_ID)) {
          var scan = document.createElement("div");
          scan.id = SCAN_ID;
          scan.setAttribute("aria-hidden", "true");
          document.body.appendChild(scan);
        }
      } else {
        removeById(SCAN_ID);
      }

      removeById(BADGE_ID);
    }

    applyTheme();
    if (!document.body) {
      document.addEventListener("DOMContentLoaded", applyTheme, { once: true });
    }
    return { injected: true, hasBody: Boolean(document.body), styleReady: ${skinStyleReady} };
  })();`;
}

function buildStyleUpdateScript(cssText, skinConfig = {}) {
  const payload = {
    css: String(cssText || ""),
    scanlines: skinConfig.scanlines !== false,
    accentColor: String(skinConfig.accentColor || "#f1acd3"),
    hasVideo: Boolean(skinConfig.hasVideo),
    videoKey: skinConfig.videoKey || "",
    videoPowerPaused: Boolean(skinConfig.videoPowerPaused)
  };

  return `(function () {
    var cfg = ${JSON.stringify(payload)};
    var STYLE_ID = "moss-codex-skin-style";
    var RAIL_ID = "moss-skin-top-rail";
    var SCAN_ID = "moss-skin-scanlines";
    var VIDEO_ID = "moss-video-wallpaper";
    var root = document.documentElement;
    var styleEl = document.getElementById(STYLE_ID);
    if (!root || root.getAttribute("data-moss-skin") !== "active" || !styleEl || !document.body) {
      return { updated: false, needsFull: true };
    }
    var existingVideo = document.getElementById(VIDEO_ID);
    var videoMatches = cfg.hasVideo
      ? Boolean(existingVideo && existingVideo.dataset.mediaKey === cfg.videoKey)
      : !existingVideo;
    if (!videoMatches) {
      return { updated: false, needsFull: true };
    }
    window.__mossVideoPowerPaused = Boolean(cfg.videoPowerPaused);
    if (cfg.hasVideo) {
      document.dispatchEvent(new Event("moss-video-state"));
    }
    root.style.setProperty("--moss-accent", cfg.accentColor);
    styleEl.textContent = cfg.css;
    if (!document.getElementById(RAIL_ID)) {
      var rail = document.createElement("div");
      rail.id = RAIL_ID;
      rail.setAttribute("aria-hidden", "true");
      document.body.appendChild(rail);
    }
    var scanEl = document.getElementById(SCAN_ID);
    if (cfg.scanlines) {
      if (!scanEl) {
        scanEl = document.createElement("div");
        scanEl.id = SCAN_ID;
        scanEl.setAttribute("aria-hidden", "true");
        document.body.appendChild(scanEl);
      }
    } else if (scanEl && scanEl.parentNode) {
      scanEl.parentNode.removeChild(scanEl);
    }
    var active = ${skinStyleReady};
    return { updated: active, needsFull: !active };
  })();`;
}

function buildCleanupScript() {
  return `(function () {
    if (typeof window.__MOSS_SKIN_CLEANUP__ === "function") {
      return window.__MOSS_SKIN_CLEANUP__();
    }
    return { cleaned: false };
  })();`;
}

module.exports = {
  skinStyleReady,
  buildInjectionScript,
  buildStyleUpdateScript,
  buildCleanupScript
};
