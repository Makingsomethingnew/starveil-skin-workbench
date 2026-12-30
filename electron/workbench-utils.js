(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module && module.exports) {
    module.exports = api;
  } else {
    root.WorkbenchUtils = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
  "use strict";

  function normalizeHexColor(raw) {
    const cleaned = String(raw || "").trim().replace(/^#/, "");
    if (/^[\da-f]{6}$/i.test(cleaned)) return "#" + cleaned.toLowerCase();
    if (/^[\da-f]{3}$/i.test(cleaned)) {
      return "#" + cleaned.split("").map((ch) => ch + ch).join("").toLowerCase();
    }
    return "";
  }

  function hexToRgb(hex) {
    const norm = normalizeHexColor(hex) || "#eac0ed";
    return [
      parseInt(norm.slice(1, 3), 16),
      parseInt(norm.slice(3, 5), 16),
      parseInt(norm.slice(5, 7), 16)
    ];
  }

  function rgbToHex(r, g, b) {
    const toHex = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
    return "#" + toHex(r) + toHex(g) + toHex(b);
  }

  function mixHex(hexA, hexB, weightA) {
    const [r1, g1, b1] = hexToRgb(hexA);
    const [r2, g2, b2] = hexToRgb(hexB);
    const w = Math.max(0, Math.min(1, Number(weightA) || 0));
    return rgbToHex(
      r1 * w + r2 * (1 - w),
      g1 * w + g2 * (1 - w),
      b1 * w + b2 * (1 - w)
    );
  }

  function relativeLuminance(hex) {
    const [r, g, b] = hexToRgb(hex).map((c) => {
      const srgb = c / 255;
      return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrastInkForHex(hex) {
    return relativeLuminance(hex) >= 0.36 ? "#1b1026" : "#ffffff";
  }

  function resolvePrimaryButtonPalette(accentHex) {
    const accent = normalizeHexColor(accentHex) || "#eac0ed";
    const bg1 = mixHex(accent, "#fbf1fe", 0.46);
    const bg2 = mixHex(accent, "#dfc6f2", 0.72);
    const hover1 = mixHex(accent, "#ffffff", 0.40);
    const hover2 = mixHex(accent, "#eedaf9", 0.64);
    const border = mixHex(accent, "#f8e4fa", 0.68);
    const darkInk = relativeLuminance(bg2) >= 0.34;
    return {
      bg1,
      bg2,
      hover1,
      hover2,
      border,
      ink: darkInk ? "#1f1229" : "#ffffff",
      kbdBg: darkInk ? "rgba(36, 19, 45, 0.14)" : "rgba(255, 255, 255, 0.18)",
      kbdBorder: darkInk ? "rgba(36, 19, 45, 0.24)" : "rgba(255, 255, 255, 0.30)"
    };
  }

  function directionalVeilGradient(shadePercent, rgb = "6 8 15") {
    const alpha = Math.max(0, Math.min(1, (Number(shadePercent) || 0) / 100));
    const left = Math.min(0.92, +(alpha * 1.25).toFixed(3));
    const mid = +(alpha * 0.65).toFixed(3);
    const right = +(alpha * 0.85).toFixed(3);
    return `linear-gradient(108deg, rgb(${rgb} / ${left}) 0%, rgb(${rgb} / ${mid}) 50%, rgb(${rgb} / ${right}) 100%)`;
  }

  function computeStartupTimelineSegments(data) {
    if (!data || !Number.isFinite(data.totalMs) || data.totalMs <= 0) return [];
    const segments = Number.isFinite(data.endingAtMs) && data.endingAtMs > 0
      ? [
        { label: "动画播放", ms: data.endingAtMs, cls: "tl-seg--boot" },
        {
          label: "等待交接",
          ms: Number.isFinite(data.fadeStartedAtMs) ? Math.max(0, data.fadeStartedAtMs - data.endingAtMs) : 0,
          cls: "tl-seg--wait"
        },
        {
          label: "淡出收尾",
          ms: Number.isFinite(data.fadeMs)
            ? Math.max(0, data.fadeMs)
            : Math.max(0, data.totalMs - (data.fadeStartedAtMs || data.endingAtMs)),
          cls: "tl-seg--fade"
        }
      ]
      : [
        {
          label: "客户端就绪",
          ms: Number.isFinite(data.clientReadyMs) ? Math.max(0, data.clientReadyMs) : data.totalMs,
          cls: "tl-seg--wait"
        },
        {
          label: "皮肤与收尾",
          ms: Math.max(0, data.totalMs - (Number.isFinite(data.clientReadyMs) ? data.clientReadyMs : 0)),
          cls: "tl-seg--fade"
        }
      ];
    return segments.filter((seg) => Number.isFinite(seg.ms) && seg.ms > 0);
  }

  function summarizeOverlayEvents(events) {
    const list = Array.isArray(events) ? events : [];
    let completed = 0;
    let skipped = 0;
    let failed = 0;
    let mutedCount = 0;
    let durSum = 0;
    let durCount = 0;
    for (const ev of list) {
      if (!ev || typeof ev !== "object") continue;
      if (ev.outcome === "skipped" || ev.outcome === "preview_minimized" || ev.outcome === "preview_not_running") skipped++;
      else if (ev.outcome === "failed" || ev.outcome === "preview_no_video") failed++;
      else if (ev.outcome === "completed" || ev.outcome === "ambient") completed++;
      if (ev.muted === true) mutedCount++;
      if (Number.isFinite(ev.durationMs) && ev.durationMs > 0) {
        durSum += ev.durationMs;
        durCount++;
      }
    }
    return {
      total: list.length,
      completed,
      skipped,
      failed,
      mutedCount,
      avgDurationMs: durCount > 0 ? Math.round(durSum / durCount) : null
    };
  }

  function createAppearanceHistory(limit = 30) {
    const cap = Math.max(2, Number(limit) || 30);
    let entries = [];
    let index = -1;

    const cloneSnapshot = (snap) => (snap && typeof snap === "object" ? { ...snap } : null);
    const sameSnapshot = (a, b) => {
      if (!a || !b) return false;
      const keysA = Object.keys(a);
      const keysB = Object.keys(b);
      if (keysA.length !== keysB.length) return false;
      return keysA.every((k) => String(a[k]) === String(b[k]));
    };

    function reset(snapshot) {
      const next = cloneSnapshot(snapshot);
      entries = next ? [next] : [];
      index = entries.length ? 0 : -1;
    }

    function push(snapshot) {
      const next = cloneSnapshot(snapshot);
      if (!next) return false;
      if (index >= 0 && sameSnapshot(entries[index], next)) return false;
      entries = entries.slice(0, index + 1);
      entries.push(next);
      if (entries.length > cap) {
        entries.shift();
      }
      index = entries.length - 1;
      return true;
    }

    function canUndo() {
      return index > 0;
    }

    function canRedo() {
      return index >= 0 && index < entries.length - 1;
    }

    function undo() {
      if (!canUndo()) return null;
      index -= 1;
      return cloneSnapshot(entries[index]);
    }

    function redo() {
      if (!canRedo()) return null;
      index += 1;
      return cloneSnapshot(entries[index]);
    }

    return {
      reset,
      push,
      undo,
      redo,
      canUndo,
      canRedo,
      size: () => entries.length
    };
  }

  function evaluateWallpaperReadability(avgLuminance, currentShade) {
    const shadeNum = Number(currentShade) || 0;
    if (Number.isFinite(avgLuminance) && avgLuminance >= 0.62 && shadeNum < 46) {
      return {
        bright: true,
        recommendedShade: 48,
        message: "当前壁纸整体偏亮，建议适当提高遮罩深度至 48% 以保证文字清晰可读。"
      };
    }
    return {
      bright: false,
      recommendedShade: shadeNum,
      message: ""
    };
  }

  return {
    normalizeHexColor,
    hexToRgb,
    rgbToHex,
    mixHex,
    relativeLuminance,
    contrastInkForHex,
    resolvePrimaryButtonPalette,
    directionalVeilGradient,
    computeStartupTimelineSegments,
    summarizeOverlayEvents,
    createAppearanceHistory,
    evaluateWallpaperReadability
  };
});
