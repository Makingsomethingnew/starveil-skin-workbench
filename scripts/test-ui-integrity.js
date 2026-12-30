"use strict";

const assert = require("assert");
const { EventEmitter } = require("events");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const utils = require("../electron/workbench-utils");
const { writeLibraryBackup, readLibraryBackup } = require("../electron/theme-library-backup");
const { createConfigStore } = require("../electron/config-store");
const { buildSkinCss } = require("../electron/skin-builder");
const {
  normalizeAutoRotateMinutes,
  normalizeAutoRotateScope,
  buildRotationCandidates,
  pickNextRotationCandidate
} = require("../electron/theme-rotation");
const {
  normalizeDayNightConfig,
  resolveDayNightPeriod,
  resolveThemeRefSkinPatch,
  remapDayNightRefsForRestore
} = require("../electron/day-night-schedule");
const {
  OVERLAY_APPS,
  MAX_CUSTOM_OVERLAY_APPS,
  DEFAULT_BOOT_OVERLAY,
  sanitizeCustomProcessName,
  normalizeCustomApps,
  isHourInQuietHours,
  normalizeBootOverlayConfig,
  listAllOverlayApps,
  hasAnyEnabledOverlayApp,
  matchesOverlayProcess,
  isNativeOverlayVideoPath
} = require("../electron/boot-overlay-config");
const { buildInjectionScript, buildStyleUpdateScript } = require("../skin/codex-moss-inject");
const { CdpSession } = require("../electron/cdp-client");
const {
  parseSemverTag,
  compareSemverTags,
  extractReleaseAssetSha256,
  selectPreferredReleaseAsset,
  createUpdateController
} = require("../electron/updater");
const { buildTrayTooltip } = require("../electron/tray-controller");
const { sanitizeLogText, createCrashLogger } = require("../electron/crash-logger");
const { materialPathKey, sameMaterial, relinkMaterialSettings } = require("../electron/media-manager");
const {
  normalizeBuiltinStars,
  normalizeQuickBarOrder,
  normalizeLibraryManualOrder,
  encodeQuickBarOrderForBackup,
  remapQuickBarOrderForRestore,
  inferCommunityMediaKind
} = require("../electron/library-store");
const { runHealthDiagnosis } = require("../electron/diagnostics-runner");

const ROOT = path.resolve(__dirname, "..");

function readUtf8(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function checkIdsMatch(htmlPath, jsPaths, pattern) {
  const html = readUtf8(htmlPath);
  const sources = Array.isArray(jsPaths) ? jsPaths : [jsPaths];
  const ids = new Set(Array.from(html.matchAll(/id="([^"]+)"/g), (m) => m[1]));
  const allRefs = new Set();
  for (const jsPath of sources) {
    const js = readUtf8(jsPath);
    for (const m of js.matchAll(pattern)) allRefs.add(m[1]);
  }
  const refs = Array.from(allRefs);
  const missing = refs.filter((id) => !ids.has(id));
  assert.deepStrictEqual(missing, [], `${sources.join(", ")} reference missing IDs in ${htmlPath}: ${missing.join(", ")}`);
  return refs.length;
}

function checkNoInlineStyles(htmlPath) {
  const html = readUtf8(htmlPath);
  const matches = html.match(/\sstyle=/g) || [];
  assert.strictEqual(matches.length, 0, `${htmlPath} contains inline style= attributes (violates CSP style-src 'self')`);
}

function checkCssBraces(cssPath) {
  const css = readUtf8(cssPath);
  let balance = 0;
  for (const ch of css) {
    if (ch === "{") balance++;
    else if (ch === "}") balance--;
    assert.ok(balance >= 0, `${cssPath} has stray closing brace`);
  }
  assert.strictEqual(balance, 0, `${cssPath} has unclosed CSS braces (balance=${balance})`);
}

function checkLocalAssetRefs(filePath) {
  const text = readUtf8(filePath);
  const baseDir = path.dirname(path.join(ROOT, filePath));
  const refs = [
    ...Array.from(text.matchAll(/\b(?:src|href)="([^"]+)"/g), (m) => m[1]),
    ...Array.from(text.matchAll(/url\(["']?([^"')]+)["']?\)/g), (m) => m[1])
  ];
  for (const ref of refs) {
    if (/^(?:https?:|data:|blob:|#)/i.test(ref)) continue;
    const resolved = path.resolve(baseDir, ref);
    assert.ok(fs.existsSync(resolved), `${filePath} references missing asset: ${ref}`);
  }
}

function checkWorkbenchUtils() {
  assert.strictEqual(utils.normalizeHexColor("#abc"), "#aabbcc");
  assert.strictEqual(utils.normalizeHexColor("91C9ED"), "#91c9ed");
  assert.strictEqual(utils.normalizeHexColor("zzz"), "");

  assert.strictEqual(utils.contrastInkForHex("#ffffff"), "#1b1026");
  assert.strictEqual(utils.contrastInkForHex("#0f172a"), "#ffffff");

  const darkAccentBtn = utils.resolvePrimaryButtonPalette("#0f172a");
  assert.strictEqual(darkAccentBtn.ink, "#ffffff", "Dark accent primary button should switch to white text");
  const lightAccentBtn = utils.resolvePrimaryButtonPalette("#f7d9f2");
  assert.strictEqual(lightAccentBtn.ink, "#1f1229", "Light accent primary button should keep dark text");

  const veil = utils.directionalVeilGradient(36);
  assert.ok(veil.startsWith("linear-gradient(108deg,"), "Directional veil should use 108deg gradient");

  const bootSegments = utils.computeStartupTimelineSegments({
    endingAtMs: 5000,
    fadeStartedAtMs: 6500,
    fadeMs: 500,
    totalMs: 7000
  });
  assert.strictEqual(bootSegments.length, 3);
  assert.deepStrictEqual(bootSegments.map((s) => s.ms), [5000, 1500, 500]);

  const fastSegments = utils.computeStartupTimelineSegments({
    clientReadyMs: 800,
    totalMs: 1100
  });
  assert.strictEqual(fastSegments.length, 2);
  assert.deepStrictEqual(fastSegments.map((s) => s.ms), [800, 300]);

  assert.deepStrictEqual(utils.summarizeOverlayEvents([]), {
    total: 0,
    completed: 0,
    skipped: 0,
    failed: 0,
    mutedCount: 0,
    avgDurationMs: null
  });
  assert.deepStrictEqual(utils.summarizeOverlayEvents([
    { outcome: "completed", durationMs: 10000, muted: false },
    { outcome: "ambient", durationMs: 8000, muted: true },
    { outcome: "skipped", durationMs: 3000, muted: true },
    { outcome: "preview_minimized", durationMs: 0, muted: false },
    { outcome: "preview_not_running", durationMs: 0, muted: false },
    { outcome: "preview_no_video", durationMs: 0, muted: false },
    { outcome: "failed", durationMs: 0, muted: false }
  ]), {
    total: 7,
    completed: 2,
    skipped: 3,
    failed: 2,
    mutedCount: 2,
    avgDurationMs: 7000
  });

  const hist = utils.createAppearanceHistory(3);
  hist.reset({ shade: 36, blur: 16 });
  assert.strictEqual(hist.canUndo(), false);
  assert.strictEqual(hist.push({ shade: 36, blur: 16 }), false);
  assert.strictEqual(hist.push({ shade: 45, blur: 16 }), true);
  assert.strictEqual(hist.push({ shade: 55, blur: 20 }), true);
  assert.strictEqual(hist.canUndo(), true);
  assert.deepStrictEqual(hist.undo(), { shade: 45, blur: 16 });
  assert.strictEqual(hist.canRedo(), true);
  assert.deepStrictEqual(hist.redo(), { shade: 55, blur: 20 });
  assert.deepStrictEqual(hist.undo(), { shade: 45, blur: 16 });
  assert.strictEqual(hist.push({ shade: 60, blur: 12 }), true);
  assert.strictEqual(hist.canRedo(), false);
  assert.strictEqual(hist.push({ shade: 70, blur: 8 }), true);
  assert.strictEqual(hist.size(), 3);

  assert.strictEqual(utils.evaluateWallpaperReadability(0.75, 30).bright, true);
  assert.strictEqual(utils.evaluateWallpaperReadability(0.75, 48).bright, false);
  assert.strictEqual(utils.evaluateWallpaperReadability(0.35, 20).bright, false);
}

async function checkBmpBackupRoundtrip() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "starveil-bmp-"));
  try {
    const bmpPath = path.join(tempDir, "sample.bmp");
    const backupPath = path.join(tempDir, "backup.json");
    // Minimal valid 1x1 24-bit BMP (58 bytes: 14-byte file header + 40-byte DIB header + 4-byte padded pixel)
    const bmpBytes = Buffer.alloc(58, 0);
    bmpBytes.write("BM", 0, "ascii");
    bmpBytes.writeUInt32LE(58, 2);
    bmpBytes.writeUInt32LE(54, 10);
    bmpBytes.writeUInt32LE(40, 14);
    bmpBytes.writeInt32LE(1, 18);
    bmpBytes.writeInt32LE(1, 22);
    bmpBytes.writeUInt16LE(1, 26);
    bmpBytes.writeUInt16LE(24, 28);
    bmpBytes.writeUInt32LE(4, 34);
    bmpBytes[54] = 0xff;
    fs.writeFileSync(bmpPath, bmpBytes);

    const normalizePreset = (preset) => preset && typeof preset === "object" ? { ...preset } : null;
    const library = [{
      key: "k1",
      name: "BMP Test Theme",
      preset: { id: "sakura", accent: "#f1acd3", shade: 36, x: 50, y: 50, fit: "cover", sidebar: 50, composer: 50, bubble: 50 },
      wallpaper: bmpPath,
      favorite: true
    }];

    const written = await writeLibraryBackup(backupPath, library, null, normalizePreset, null);
    assert.strictEqual(written.count, 1);
    assert.strictEqual(written.missing, 0);

    const parsed = await readLibraryBackup(backupPath, normalizePreset, (v) => v || null);
    assert.strictEqual(parsed.entries.length, 1);
    assert.strictEqual(parsed.entries[0].missingWallpaper, false);
    assert.strictEqual(parsed.media.length, 1);
    assert.strictEqual(parsed.media[0].ext, ".bmp");
    assert.strictEqual(parsed.media[0].bytes.length, 58);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function checkVideoCleanupScript() {
  const script = buildInjectionScript("", {
    accentColor: "#ffffff",
    videoUrl: "file:///demo.mp4",
    videoPowerPaused: true
  });
  assert.ok(script.includes('video.removeAttribute("src")'), "Injector cleanup should clear video src");
  assert.ok(script.includes("video.load()"), "Injector cleanup should call video.load()");
  assert.ok(script.includes("__mossVideoPowerPaused"), "Injector should support power-saver video pause flag");
  assert.ok(script.includes('"videoPowerPaused":true'), "Injector should serialize videoPowerPaused flag");

  const delta = buildStyleUpdateScript("", {
    accentColor: "#ffffff",
    hasVideo: true,
    videoPowerPaused: true
  });
  assert.ok(delta.includes("__mossVideoPowerPaused"), "Style update script should sync power-saver video pause flag");
}

async function checkCdpEarlyClose() {
  const originalCreateConnection = net.createConnection;
  let fakeSocket = null;
  let wrote = false;
  let destroyed = false;

  net.createConnection = () => {
    fakeSocket = new EventEmitter();
    fakeSocket.write = () => {
      wrote = true;
      process.nextTick(() => fakeSocket.emit("close"));
      return true;
    };
    fakeSocket.destroy = () => {
      destroyed = true;
    };
    process.nextTick(() => fakeSocket.emit("connect"));
    return fakeSocket;
  };

  try {
    const startedAt = Date.now();
    await assert.rejects(
      () => CdpSession.connect("ws://127.0.0.1:9229/devtools/page/test", 3500),
      /closed during handshake/i
    );
    const elapsed = Date.now() - startedAt;
    assert.ok(elapsed < 500, `Expected immediate close rejection (<500ms), got ${elapsed}ms`);
    assert.strictEqual(wrote, true, "Expected handshake request to be written before close");
    assert.strictEqual(destroyed, true, "Expected socket.destroy() on failed handshake");
    for (const evt of ["error", "close", "end", "data"]) {
      assert.strictEqual(fakeSocket.listenerCount(evt), 0, `Expected ${evt} listener to be cleaned up`);
    }
  } finally {
    net.createConnection = originalCreateConnection;
  }
}

function checkConfigStore() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "starveil-cfg-"));
  try {
    const configPath = path.join(tempDir, "config.json");
    const defaults = {
      cdpPort: 9229,
      audio: { sfxEnabled: true, volume: 0.85 },
      skin: { enabled: true, theme: "sakura" }
    };
    let savedNotifications = 0;
    const store = createConfigStore({
      configPath,
      defaultConfig: defaults,
      onSave: () => { savedNotifications++; }
    });

    const initial = store.load();
    assert.strictEqual(initial.cdpPort, 9229);
    assert.strictEqual(initial.skin.theme, "sakura");
    assert.strictEqual(store.getRecovery(), "");

    const afterSave = store.save({ skin: { theme: "moss" } });
    assert.strictEqual(afterSave.skin.theme, "moss");
    assert.strictEqual(savedNotifications, 1);
    assert.ok(fs.existsSync(configPath + ".last-good"), "Expected .last-good backup file");

    // Mutating returned object must not pollute in-memory cache
    const cached = store.load();
    cached.skin.theme = "mutated";
    assert.strictEqual(store.load().skin.theme, "moss");

    // External modification with different size invalidates cache
    const external = JSON.parse(fs.readFileSync(configPath, "utf8"));
    external.cdpPort = 9333;
    fs.writeFileSync(configPath, JSON.stringify(external, null, 4), "utf8");
    assert.strictEqual(store.load().cdpPort, 9333);

    // Corrupt primary config falls back to .last-good and next save quarantines .damaged
    fs.writeFileSync(configPath, "{broken-json", "utf8");
    const recovered = store.load();
    assert.strictEqual(store.getRecovery(), "backup");
    assert.strictEqual(recovered.skin.theme, "moss");
    store.save({ cdpPort: 9230 });
    const damagedFiles = fs.readdirSync(tempDir).filter((name) => name.endsWith(".damaged"));
    assert.strictEqual(damagedFiles.length, 1, "Expected corrupted config quarantine file");
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function checkSkinBuilder() {
  const mossCss = readUtf8("skin/codex-moss-skin.css");
  const sakuraCss = readUtf8("skin/codex-sakura-skin.css");
  const samplePng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";

  // 1. Non-MOSS theme with teal accent should leave zero MOSS reds behind
  const elevatorOut = buildSkinCss({
    cssText: mossCss,
    themeId: "elevator",
    themeDef: { defaultAccent: "#91c9ed", wallpaper: "space-elevator.webp", accentRgb: "145, 201, 237" },
    accentColor: "#89e7d4",
    wallpaperDataUrl: samplePng,
    customBgMtime: 0,
    framing: { shade: 36, x: 50, y: 50, fit: "cover", sidebar: 74, composer: 84, bubble: 62 }
  });
  for (const redHex of ["#e52421", "#ff4b47", "#ff5854", "#ff8582", "#ef4444", "#dc2626", "#c81e1c", "#ff5a56", "#f87171"]) {
    assert.ok(!elevatorOut.toLowerCase().includes(redHex), `Unexpected residual MOSS red ${redHex} in non-MOSS CSS`);
  }
  assert.strictEqual(elevatorOut.split(samplePng).length - 1, 1, "Wallpaper data URL should appear only once in elevator CSS");
  assert.ok(elevatorOut.includes('[class*="ComposerLayoutBody"]'), "Framing composer rule should include ComposerLayoutBody");
  assert.ok(elevatorOut.includes("[data-composer-body]"), "Framing composer rule should include data-composer-body");

  // 2. Contrast ink adapts for pastel vs dark accents
  assert.ok(elevatorOut.includes("--color-text-on-accent: #1b1026 !important;"), "Light accent should use dark button ink");
  const darkOut = buildSkinCss({
    cssText: mossCss,
    themeId: "moss",
    themeDef: { defaultAccent: "#e52421" },
    accentColor: "#1d4ed8",
    wallpaperDataUrl: "",
    customBgMtime: 0,
    framing: null
  });
  assert.ok(darkOut.includes("--color-text-on-accent: #ffffff !important;"), "Dark accent should use white button ink");

  // 3. Sakura with framing also embeds wallpaper URL only once
  const sakuraOut = buildSkinCss({
    cssText: sakuraCss,
    themeId: "sakura",
    themeDef: { defaultAccent: "#f1acd3" },
    accentColor: "#f1acd3",
    wallpaperDataUrl: samplePng,
    customBgMtime: 0,
    framing: { shade: 36, x: 50, y: 50, fit: "cover", sidebar: 74, composer: 84, bubble: 62 }
  });
  assert.strictEqual(sakuraOut.split(samplePng).length - 1, 1, "Wallpaper data URL should appear only once in sakura CSS");

  // 4. Incremental style update script must not carry videoUrl base64
  const fakeVideoData = "data:video/mp4;base64,AAAAIGZ0eXBpc29t";
  const fullScript = buildInjectionScript(elevatorOut, { accentColor: "#89e7d4", videoUrl: fakeVideoData, videoKey: "k1" });
  const deltaScript = buildStyleUpdateScript(elevatorOut, { accentColor: "#89e7d4", hasVideo: true, videoKey: "k1" });
  assert.ok(fullScript.includes(fakeVideoData), "Full injection script should contain videoUrl");
  assert.ok(!deltaScript.includes(fakeVideoData), "Incremental style script must omit videoUrl");

  // 5. Frosted-glass blur radius control outputs none at 0 and custom blur at 20
  const zeroBlurOut = buildSkinCss({
    cssText: mossCss,
    themeId: "sakura",
    themeDef: { defaultAccent: "#f1acd3" },
    accentColor: "#f1acd3",
    wallpaperDataUrl: samplePng,
    customBgMtime: 0,
    framing: { shade: 36, x: 50, y: 50, fit: "cover", sidebar: 74, composer: 84, bubble: 62, blur: 0 }
  });
  assert.ok(zeroBlurOut.includes("backdrop-filter: none !important;"), "blur=0 should disable backdrop-filter");

  const highBlurOut = buildSkinCss({
    cssText: mossCss,
    themeId: "sakura",
    themeDef: { defaultAccent: "#f1acd3" },
    accentColor: "#f1acd3",
    wallpaperDataUrl: samplePng,
    customBgMtime: 0,
    framing: { shade: 36, x: 50, y: 50, fit: "cover", sidebar: 74, composer: 84, bubble: 62, blur: 20 }
  });
  assert.ok(highBlurOut.includes("backdrop-filter: blur(20px) saturate(1.15) !important;"), "blur=20 should emit 20px backdrop-filter");
  assert.ok(!highBlurOut.includes('html[data-moss-skin="active"]::before'), "Default bgBlur=0 bgBrightness=100 should omit ::before layer");

  // 6. Wallpaper background blur & brightness filters
  const filteredStaticOut = buildSkinCss({
    cssText: mossCss,
    themeId: "elevator",
    themeDef: { defaultAccent: "#91c9ed", wallpaper: "space-elevator.webp" },
    accentColor: "#91c9ed",
    wallpaperDataUrl: samplePng,
    customBgMtime: 0,
    framing: { shade: 36, x: 50, y: 50, fit: "cover", sidebar: 74, composer: 84, bubble: 62, blur: 16, bgBlur: 6, bgBrightness: 85 }
  });
  assert.ok(filteredStaticOut.includes('html[data-moss-skin="active"]::before'), "Non-default wallpaper filter should emit ::before pseudo-element");
  assert.ok(filteredStaticOut.includes("filter: blur(6px) brightness(85%);"), "Static wallpaper filter should emit blur & brightness");
  assert.ok(filteredStaticOut.includes('html[data-moss-skin="active"]::after'), "Non-default wallpaper filter should emit ::after veil");

  const filteredVideoOut = buildSkinCss({
    cssText: mossCss,
    themeId: "elevator",
    themeDef: { defaultAccent: "#91c9ed" },
    accentColor: "#91c9ed",
    wallpaperDataUrl: "",
    customBgMtime: 1234,
    framing: { shade: 36, x: 50, y: 50, fit: "cover", sidebar: 74, composer: 84, bubble: 62, blur: 16, bgBlur: 4, bgBrightness: 110 },
    videoWallpaper: true
  });
  assert.ok(filteredVideoOut.includes("filter: blur(4px) brightness(110%);"), "Video wallpaper filter should emit blur & brightness");
}

function checkSecurityAndPackaging() {
  const mainJs = readUtf8("electron/main.js");
  assert.ok(!/sandbox:\s*false/.test(mainJs), "electron/main.js should not disable BrowserWindow sandbox");
  assert.ok(!/ipcMain\.handle\("launcher:save-config"[\s\S]{0,240}saveConfig\(partial\s*\|\|\s*\{\}\)/.test(mainJs),
    "launcher:save-config must allowlist fields instead of calling saveConfig(partial || {})");
  const launcherJs = readUtf8("electron/codex-launcher.js");
  assert.ok(!launcherJs.includes("--remote-allow-origins=*"), "electron/codex-launcher.js must not allow wildcard CDP origins");
  const preloadJs = readUtf8("electron/theme-preview-preload.js");
  assert.ok(!preloadJs.includes("importDroppedMedia") && !preloadJs.includes("getDroppedFilePath"),
    "theme-preview-preload.js must not expose raw path drop IPC");
  assert.ok(preloadJs.includes("event.isTrusted"), "theme-preview-preload.js should verify trusted drop events");
  const pkg = JSON.parse(readUtf8("package.json"));
  assert.ok(!pkg.build.files.includes("config.json"), "package.json build.files should not bundle local config.json");
  assert.strictEqual(pkg.build.compression, "maximum", "package.json should enable maximum compression");
  assert.deepStrictEqual(pkg.build.electronLanguages, ["zh-CN", "en-US"],
    "package.json should trim unused Electron locales to zh-CN and en-US");

  const wallpaperFiles = fs.readdirSync(path.join(ROOT, "wallpapers"));
  const webpWallpapers = wallpaperFiles.filter((name) => /\.webp$/i.test(name));
  const jpgWallpapers = wallpaperFiles.filter((name) => /\.jpe?g$/i.test(name));
  assert.strictEqual(webpWallpapers.length, 33, "wallpapers/ should contain 33 built-in .webp files");
  assert.strictEqual(jpgWallpapers.length, 0, "wallpapers/ should not retain unconverted .jpg files");

  assert.ok(mainJs.includes("GEMINI_WALLPAPER_NAMES") && mainJs.includes("legacyIdSource"),
    "electron/main.js should preserve legacy Gemini wallpaper IDs");
  assert.ok(mainJs.includes("disk-cache-size") && mainJs.includes("media-cache-size"),
    "electron/main.js should cap Chromium disk and media caches");
  assert.ok(mainJs.includes("scheduleCachedSkinPayloadRelease"),
    "electron/main.js should release heavy cachedSkinPayload strings after idle");
  assert.ok(mainJs.includes("smoke-video.html"),
    "electron/main.js should use lightweight smoke-video.html for smoke/demo preview");
  assert.ok(mainJs.includes("app.disableHardwareAcceleration()"),
    "electron/main.js should disable hardware GPU acceleration by default to avoid GPU driver RAM bloat");

  const themeHtml = readUtf8("electron/theme-preview.html");
  assert.ok(/class="choice-thumb-video"[^>]*data-src="\.\.\/assets\/startup-video\.mp4"[^>]*preload="none"/.test(themeHtml),
    "electron/theme-preview.html should lazy-load startup video thumbnails with preload=none");
}

function checkThemeRotation() {
  assert.strictEqual(normalizeAutoRotateMinutes(30), 30);
  assert.strictEqual(normalizeAutoRotateMinutes("60"), 60);
  assert.strictEqual(normalizeAutoRotateMinutes(120), 120);
  assert.strictEqual(normalizeAutoRotateMinutes(45), 0);
  assert.strictEqual(normalizeAutoRotateMinutes("bad"), 0);

  assert.strictEqual(normalizeAutoRotateScope("favorites"), "favorites");
  assert.strictEqual(normalizeAutoRotateScope("builtin"), "builtin");
  assert.strictEqual(normalizeAutoRotateScope("library"), "library");
  assert.strictEqual(normalizeAutoRotateScope("unknown"), "all");

  const skinThemes = {
    sakura: { label: "Sakura", defaultAccent: "#f1acd3" },
    moss: { label: "MOSS", defaultAccent: "#e52421" }
  };
  const themeLibrary = [
    { key: "fav-ok", name: "Fav One", favorite: true, wallpaper: "C:\\wp\\one.jpg", preset: { id: "sakura", accent: "#aabbcc" } },
    { key: "lib-ok", name: "Lib Two", favorite: false, wallpaper: "", preset: { id: "moss", accent: "#112233" } },
    { key: "fav-missing", name: "Missing", favorite: true, wallpaper: "C:\\wp\\missing.jpg", preset: { id: "sakura", accent: "#ffffff" } }
  ];
  const available = (file) => file.endsWith("missing.jpg") ? 0 : 1234;
  const norm = (preset) => preset && skinThemes[preset.id] ? preset : null;

  assert.strictEqual(
    buildRotationCandidates({ skinThemes, themeLibrary, scope: "builtin", isWallpaperAvailable: available, normalizePreset: norm }).length,
    2
  );
  assert.strictEqual(
    buildRotationCandidates({ skinThemes, themeLibrary, scope: "library", isWallpaperAvailable: available, normalizePreset: norm }).length,
    2
  );
  const favPool = buildRotationCandidates({ skinThemes, themeLibrary, scope: "favorites", isWallpaperAvailable: available, normalizePreset: norm });
  assert.strictEqual(favPool.length, 1);
  assert.strictEqual(favPool[0].key, "library:fav-ok");
  assert.strictEqual(
    buildRotationCandidates({ skinThemes, themeLibrary, scope: "all", isWallpaperAvailable: available, normalizePreset: norm }).length,
    4
  );

  // Excludes current built-in theme when alternatives exist
  const nextBuiltin = pickNextRotationCandidate({
    skinThemes,
    themeLibrary,
    scope: "builtin",
    currentSkin: { theme: "sakura", customBackground: "", accentColor: "#f1acd3" },
    isWallpaperAvailable: available,
    normalizePreset: norm,
    random: () => 0
  });
  assert.strictEqual(nextBuiltin.candidate.id, "moss");

  // Single favorite currently active with skipIfSame returns alreadyCurrent=true
  const sameFav = pickNextRotationCandidate({
    skinThemes,
    themeLibrary,
    scope: "favorites",
    currentSkin: { theme: "sakura", customBackground: "c:\\wp\\one.jpg", accentColor: "#AABBCC" },
    isWallpaperAvailable: available,
    normalizePreset: norm,
    skipIfSame: true
  });
  assert.strictEqual(sameFav.candidate, null);
  assert.strictEqual(sameFav.alreadyCurrent, true);

  // Empty favorites behavior with/without fallback
  const emptyFavTimer = pickNextRotationCandidate({
    skinThemes,
    themeLibrary: [],
    scope: "favorites",
    currentSkin: { theme: "sakura", customBackground: "" },
    fallbackToBuiltin: false
  });
  assert.strictEqual(emptyFavTimer.candidate, null);
  assert.strictEqual(emptyFavTimer.empty, true);

  const emptyFavManual = pickNextRotationCandidate({
    skinThemes,
    themeLibrary: [],
    scope: "favorites",
    currentSkin: { theme: "sakura", customBackground: "" },
    fallbackToBuiltin: true,
    random: () => 0
  });
  assert.strictEqual(emptyFavManual.usedFallback, true);
  assert.strictEqual(emptyFavManual.candidate.id, "moss");
}

function checkDayNightSchedule() {
  const defaults = normalizeDayNightConfig({});
  assert.strictEqual(defaults.mode, "off");
  assert.strictEqual(defaults.dayStartHour, 7);
  assert.strictEqual(defaults.nightStartHour, 19);
  assert.strictEqual(defaults.dayThemeRef, "builtin:elevator");
  assert.strictEqual(defaults.nightThemeRef, "builtin:sakura");

  const resetSameHours = normalizeDayNightConfig({
    mode: "schedule",
    dayStartHour: 12,
    nightStartHour: 12,
    dayThemeRef: "invalid-ref",
    nightThemeRef: "builtin:moss"
  });
  assert.strictEqual(resetSameHours.dayStartHour, 7);
  assert.strictEqual(resetSameHours.nightStartHour, 19);
  assert.strictEqual(resetSameHours.dayThemeRef, "builtin:elevator");
  assert.strictEqual(resetSameHours.nightThemeRef, "builtin:moss");

  assert.strictEqual(resolveDayNightPeriod({ mode: "off", systemDark: true }), null);
  assert.strictEqual(resolveDayNightPeriod({ mode: "system", systemDark: true }), "night");
  assert.strictEqual(resolveDayNightPeriod({ mode: "system", systemDark: false }), "day");

  assert.strictEqual(resolveDayNightPeriod({ mode: "schedule", dayStartHour: 7, nightStartHour: 19, now: 7 }), "day");
  assert.strictEqual(resolveDayNightPeriod({ mode: "schedule", dayStartHour: 7, nightStartHour: 19, now: 18 }), "day");
  assert.strictEqual(resolveDayNightPeriod({ mode: "schedule", dayStartHour: 7, nightStartHour: 19, now: 19 }), "night");
  assert.strictEqual(resolveDayNightPeriod({ mode: "schedule", dayStartHour: 7, nightStartHour: 19, now: 2 }), "night");

  // Inverted range: day starts 20:00, night starts 06:00
  assert.strictEqual(resolveDayNightPeriod({ mode: "schedule", dayStartHour: 20, nightStartHour: 6, now: 22 }), "day");
  assert.strictEqual(resolveDayNightPeriod({ mode: "schedule", dayStartHour: 20, nightStartHour: 6, now: 10 }), "night");

  const skinThemes = { sakura: { label: "Sakura", defaultAccent: "#f1acd3" } };
  const libKey = "11111111-1111-1111-1111-111111111111";
  const missKey = "22222222-2222-2222-2222-222222222222";
  const themeLibrary = [
    { key: libKey, name: "Night Lib", wallpaper: "ok.jpg", preset: { id: "sakura", accent: "#123456" } },
    { key: missKey, name: "Missing Lib", wallpaper: "missing.jpg", preset: { id: "sakura", accent: "#654321" } }
  ];
  const isAvailable = (f) => f === "ok.jpg" ? 1 : 0;
  const normPreset = (p) => p && skinThemes[p.id] ? p : null;

  const resolvedBuiltin = resolveThemeRefSkinPatch("builtin:sakura", {
    skinThemes, themeLibrary, isWallpaperAvailable: isAvailable, normalizePreset: normPreset
  });
  assert.strictEqual(resolvedBuiltin.skinPatch.theme, "sakura");
  assert.strictEqual(resolvedBuiltin.skinPatch.accentColor, "#f1acd3");

  const resolvedLib = resolveThemeRefSkinPatch("library:" + libKey, {
    skinThemes, themeLibrary, isWallpaperAvailable: isAvailable, normalizePreset: normPreset
  });
  assert.strictEqual(resolvedLib.kind, "library");
  assert.strictEqual(resolvedLib.skinPatch.customBackground, "ok.jpg");

  assert.strictEqual(
    resolveThemeRefSkinPatch("library:" + missKey, {
      skinThemes, themeLibrary, isWallpaperAvailable: isAvailable, normalizePreset: normPreset
    }),
    null
  );
  assert.strictEqual(
    resolveThemeRefSkinPatch("bad-ref", {
      skinThemes, themeLibrary, isWallpaperAvailable: isAvailable, normalizePreset: normPreset
    }),
    null
  );

  // Backup restore remapping preserves valid indexes, keeps built-ins, and resets dangling library keys
  const newUuidDay = "33333333-3333-3333-3333-333333333333";
  const newUuidNight = "44444444-4444-4444-4444-444444444444";
  const remapped = remapDayNightRefsForRestore(
    { mode: "schedule", dayStartHour: 8, nightStartHour: 20, dayThemeRef: "library:" + libKey, nightThemeRef: "builtin:sakura" },
    { day: 1, night: -1 },
    [{ key: newUuidNight }, { key: newUuidDay }],
    []
  );
  assert.strictEqual(remapped.dayThemeRef, "library:" + newUuidDay);
  assert.strictEqual(remapped.nightThemeRef, "builtin:sakura");

  const dangling = remapDayNightRefsForRestore(
    { mode: "system", dayThemeRef: "library:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", nightThemeRef: "library:" + libKey },
    null,
    [{ key: newUuidNight }],
    [{ key: libKey }]
  );
  assert.strictEqual(dangling.dayThemeRef, "builtin:elevator");
  assert.strictEqual(dangling.nightThemeRef, "library:" + libKey);
}

function checkBootOverlay() {
  const def = normalizeBootOverlayConfig();
  assert.deepStrictEqual(def, DEFAULT_BOOT_OVERLAY);
  assert.strictEqual(hasAnyEnabledOverlayApp(def), true);
  assert.strictEqual(hasAnyEnabledOverlayApp({ enabled: false, apps: { codex: true } }), false);
  assert.strictEqual(hasAnyEnabledOverlayApp({ enabled: true, apps: { codex: false, gemini: false, deepseek: false, claude: false } }), false);

  const clamped = normalizeBootOverlayConfig({
    enabled: false,
    apps: { claude: true },
    keepAmbientBackground: true,
    ambientSkipCodex: false,
    ambientOpacity: 99,
    volume: -5,
    clickToSkip: false
  });
  assert.strictEqual(clamped.enabled, false);
  assert.strictEqual(clamped.apps.claude, true);
  assert.strictEqual(clamped.apps.codex, true);
  assert.strictEqual(clamped.ambientOpacity, 40);
  assert.strictEqual(clamped.volume, 0);
  assert.strictEqual(clamped.clickToSkip, false);

  const byId = Object.fromEntries(OVERLAY_APPS.map((item) => [item.id, item]));
  assert.strictEqual(matchesOverlayProcess(byId.codex, "chatgpt"), true);
  assert.strictEqual(matchesOverlayProcess(byId.codex, "Codex.exe"), true);
  assert.strictEqual(matchesOverlayProcess(byId.gemini, "Antigravity"), true);
  assert.strictEqual(matchesOverlayProcess(byId.deepseek, "DeepSeek-Harness"), true);
  assert.strictEqual(matchesOverlayProcess(byId.deepseek, "deepseek_harness.exe"), true);
  assert.strictEqual(matchesOverlayProcess(byId.claude, "claude"), true);
  assert.strictEqual(matchesOverlayProcess(byId.claude, "codex"), false);

  assert.strictEqual(isNativeOverlayVideoPath("startup.mp4"), true);
  assert.strictEqual(isNativeOverlayVideoPath("intro.WMV"), true);
  assert.strictEqual(isNativeOverlayVideoPath("clip.webm"), false);

  const pkg = JSON.parse(readUtf8("package.json"));
  assert.ok(Array.isArray(pkg.build.asarUnpack) && pkg.build.asarUnpack.includes("native/StarveilBootOverlay.exe"),
    "package.json should unpack native/StarveilBootOverlay.exe from asar");
  assert.ok(pkg.build.asarUnpack.includes("assets/startup-video.mp4"),
    "package.json should unpack startup-video.mp4 for native overlay playback");
  assert.ok(fs.existsSync(path.join(ROOT, "native", "StarveilBootOverlay.exe")),
    "native/StarveilBootOverlay.exe must be compiled and present");

  const html = readUtf8("electron/theme-preview.html");
  for (const deprecatedAttr of [
    'id="startup-enabled"',
    'id="rehearse-launch"',
    'class="settings startup"',
    'id="startup-sfx"',
    'id="startup-music"',
    'id="startup-volume"',
    'id="startup-window"'
  ]) {
    assert.ok(!html.includes(deprecatedAttr), `Deprecated legacy startup control still present: ${deprecatedAttr}`);
  }
  const panelStart = html.indexOf('<section class="settings boot-overlay-panel">');
  const panelEnd = html.indexOf('</section>', panelStart);
  assert.ok(panelStart >= 0 && panelEnd > panelStart, "boot-overlay-panel section must exist in theme-preview.html");
  const bootPanelHtml = html.slice(panelStart, panelEnd);
  for (const mergedId of ['id="startup-choice-cards"', 'id="import-video"', 'id="preview-video"']) {
    assert.ok(bootPanelHtml.includes(mergedId), `boot-overlay-panel must contain merged video control ${mergedId}`);
  }

  assert.strictEqual(DEFAULT_BOOT_OVERLAY.volume, 85, "Native boot overlay should default to audible volume (85%)");
  const startupVideoPath = path.join(ROOT, "assets", "startup-video.mp4");
  assert.ok(fs.existsSync(startupVideoPath), "assets/startup-video.mp4 must exist");
  const startupMp4 = fs.readFileSync(startupVideoPath);
  assert.ok(startupMp4.includes(Buffer.from("vide")) && startupMp4.includes(Buffer.from("soun")),
    "assets/startup-video.mp4 must include both video and audio tracks");
  const alternateVideoPath = path.join(ROOT, "assets", "startup-video-alternate.mp4");
  assert.ok(fs.existsSync(alternateVideoPath), "assets/startup-video-alternate.mp4 must exist");
  const alternateMp4 = fs.readFileSync(alternateVideoPath);
  assert.ok(alternateMp4.includes(Buffer.from("vide")) && alternateMp4.includes(Buffer.from("soun")),
    "assets/startup-video-alternate.mp4 must include both video and audio tracks");
  assert.ok(pkg.build.asarUnpack.includes("assets/startup-video-alternate.mp4"),
    "package.json should unpack startup-video-alternate.mp4 for native overlay playback");
  assert.ok(pkg.build.files.includes("assets/startup-video-alternate.mp4"),
    "package.json build.files should include startup-video-alternate.mp4");
  assert.ok(/class="choice-thumb-video"[^>]*data-src="\.\.\/assets\/startup-video-alternate\.mp4"[^>]*preload="none"/.test(html),
    "electron/theme-preview.html should lazy-load startup-video-alternate.mp4 with preload=none");

  // Batch 1 enhancements: per-app config, welcome text, custom process whitelist, quiet hours, maxDuration
  assert.strictEqual(def.welcomeTitleEnabled, true);
  assert.strictEqual(def.maxDurationSec, 0);
  assert.strictEqual(def.appSettings.codex.welcomeText, "Welcome to GPT World");
  assert.strictEqual(def.appSettings.gemini.welcomeText, "Welcome to Gemini World");
  assert.strictEqual(def.appSettings.deepseek.welcomeText, "Welcome to DeepSeek World");
  assert.deepStrictEqual(def.quietHours, { enabled: false, startHour: 23, endHour: 7 });

  assert.strictEqual(sanitizeCustomProcessName("Cursor.exe"), "cursor");
  assert.strictEqual(sanitizeCustomProcessName("C:\\Program Files\\Code\\Code.exe"), "code");
  assert.strictEqual(sanitizeCustomProcessName("explorer.exe"), "");
  assert.strictEqual(sanitizeCustomProcessName("dwm"), "");
  assert.strictEqual(sanitizeCustomProcessName("StarveilBootOverlay.exe"), "");
  assert.strictEqual(sanitizeCustomProcessName("chatgpt"), "");

  const dedupedCustom = normalizeCustomApps([
    { processName: "Cursor.exe", label: "Cursor", welcomeText: "" },
    { processName: "cursor", label: "Duplicate" },
    ...Array.from({ length: 20 }, (_, idx) => ({ processName: `app${idx}`, label: `App ${idx}` }))
  ]);
  assert.strictEqual(dedupedCustom.length, MAX_CUSTOM_OVERLAY_APPS);
  assert.strictEqual(dedupedCustom[0].processName, "cursor");
  assert.strictEqual(dedupedCustom[0].welcomeText, "");

  assert.strictEqual(hasAnyEnabledOverlayApp({
    enabled: true,
    apps: { codex: false, gemini: false, deepseek: false, claude: false },
    customApps: [{ processName: "cursor", enabled: true }]
  }), true, "Enabled custom app should keep daemon active even if all built-in apps are unchecked");

  assert.strictEqual(isHourInQuietHours({ enabled: true, startHour: 23, endHour: 7 }, 23), true);
  assert.strictEqual(isHourInQuietHours({ enabled: true, startHour: 23, endHour: 7 }, 2), true);
  assert.strictEqual(isHourInQuietHours({ enabled: true, startHour: 23, endHour: 7 }, 7), false);
  assert.strictEqual(isHourInQuietHours({ enabled: true, startHour: 23, endHour: 7 }, 14), false);
  assert.strictEqual(isHourInQuietHours({ enabled: true, startHour: 12, endHour: 14 }, 13), true);
  assert.strictEqual(isHourInQuietHours({ enabled: true, startHour: 12, endHour: 14 }, 15), false);

  const clampedExtended = normalizeBootOverlayConfig({
    maxDurationSec: 2,
    appSettings: {
      codex: { videoMode: "alternate", welcomeText: "", volume: 120 },
      gemini: { videoMode: "custom", videoPath: "", volume: null }
    },
    customApps: [{ processName: "code", label: "VS Code", volume: 0 }]
  });
  assert.strictEqual(clampedExtended.maxDurationSec, 3);
  assert.strictEqual(clampedExtended.appSettings.codex.videoMode, "alternate");
  assert.strictEqual(clampedExtended.appSettings.codex.welcomeText, "");
  assert.strictEqual(clampedExtended.appSettings.codex.volume, 100);
  assert.strictEqual(clampedExtended.appSettings.gemini.videoMode, "global");
  assert.strictEqual(clampedExtended.appSettings.gemini.volume, null);
  assert.strictEqual(listAllOverlayApps(clampedExtended).length, 5);

  // Batch 3 & 4 checks: ambient readability style, random shuffle pool, and safe installer launch
  assert.strictEqual(def.ambientStyle, "vignette");
  assert.strictEqual(def.randomVideoEnabled, false);
  assert.strictEqual(def.fitMode, "smart");
  assert.strictEqual(def.welcomePosition, "top");
  assert.strictEqual(def.muted, false);
  assert.strictEqual(def.skipFullscreen, true);
  assert.strictEqual(def.muteOnMeeting, false);
  assert.strictEqual(def.progressBar, false);
  assert.strictEqual(normalizeBootOverlayConfig({ ambientStyle: "dark-veil", randomVideoEnabled: true }).ambientStyle, "dark-veil");
  assert.strictEqual(normalizeBootOverlayConfig({ ambientStyle: "uniform" }).ambientStyle, "uniform");
  assert.strictEqual(normalizeBootOverlayConfig({ ambientStyle: "invalid-style" }).ambientStyle, "vignette");
  assert.strictEqual(normalizeBootOverlayConfig({ randomVideoEnabled: true }).randomVideoEnabled, true);
  assert.strictEqual(normalizeBootOverlayConfig({ fitMode: "cover" }).fitMode, "cover");
  assert.strictEqual(normalizeBootOverlayConfig({ fitMode: "contain" }).fitMode, "contain");
  assert.strictEqual(normalizeBootOverlayConfig({ fitMode: "bad-fit" }).fitMode, "smart");
  assert.strictEqual(normalizeBootOverlayConfig({ welcomePosition: "top-right" }).welcomePosition, "top-right");
  assert.strictEqual(normalizeBootOverlayConfig({ welcomePosition: "bottom" }).welcomePosition, "bottom");
  assert.strictEqual(normalizeBootOverlayConfig({ welcomePosition: "center" }).welcomePosition, "top");
  assert.strictEqual(normalizeBootOverlayConfig({ muted: true, skipFullscreen: false, muteOnMeeting: true, progressBar: true }).muted, true);
  assert.strictEqual(normalizeBootOverlayConfig({ muted: true, skipFullscreen: false, muteOnMeeting: true, progressBar: true }).skipFullscreen, false);
  assert.strictEqual(normalizeBootOverlayConfig({ muted: true, skipFullscreen: false, muteOnMeeting: true, progressBar: true }).muteOnMeeting, true);
  assert.strictEqual(normalizeBootOverlayConfig({ muted: true, skipFullscreen: false, muteOnMeeting: true, progressBar: true }).progressBar, true);

  const { BOOT_OVERLAY_MAX_RESTARTS, mergeBootOverlayConfig } = require("../electron/boot-overlay-daemon");
  assert.strictEqual(BOOT_OVERLAY_MAX_RESTARTS, 3);
  const mergedOverlay = mergeBootOverlayConfig(
    { fitMode: "smart", welcomePosition: "top" },
    { fitMode: "contain", welcomePosition: "bottom", muted: true, appPatch: { id: "codex", patch: { welcomeText: "Hi GPT" } } }
  );
  assert.strictEqual(mergedOverlay.fitMode, "contain");
  assert.strictEqual(mergedOverlay.welcomePosition, "bottom");
  assert.strictEqual(mergedOverlay.muted, true);
  assert.strictEqual(mergedOverlay.appSettings.codex.welcomeText, "Hi GPT");

  const mainJsSource = readUtf8("electron/main.js");
  const updaterJsSource = readUtf8("electron/updater.js");
  const daemonJsSource = readUtf8("electron/boot-overlay-daemon.js");
  const injectJsSource = readUtf8("skin/codex-moss-inject.js");
  assert.ok(mainJsSource.includes("createUpdateController"),
    "electron/main.js must delegate release updates to updater.js");
  assert.ok(mainJsSource.includes("createTrayController"),
    "electron/main.js must delegate system tray menu to tray-controller.js");
  assert.ok(/runInstaller\([\s\S]{0,420}shell\.openPath\(lastDownloadedInstallerPath\)/.test(updaterJsSource),
    "electron/updater.js runInstaller must open only server-tracked lastDownloadedInstallerPath");
  assert.ok(updaterJsSource.includes("lastDownloadedInstallerVerified"),
    "electron/updater.js must enforce lastDownloadedInstallerVerified before runInstaller");
  assert.ok(/runInstaller\([\s\S]{0,600}stopBootOverlayDaemon\(\)[\s\S]{0,120}app\.quit\(\)/.test(updaterJsSource),
    "electron/updater.js runInstaller must stop overlay daemon and quit app cleanly");
  assert.ok(mainJsSource.includes("createBootOverlayDaemonController"),
    "electron/main.js must delegate overlay daemon lifecycle to boot-overlay-daemon.js");
  assert.ok(mainJsSource.includes("isPowerPaused"),
    "electron/main.js must pass isPowerPaused to boot-overlay-daemon.js");
  assert.ok(mainJsSource.includes("probeVideoCompatibility"),
    "electron/main.js must probe imported startup videos for iGPU compatibility");
  assert.ok(mainJsSource.includes("watcherPausedForLock"),
    "electron/main.js must pause CDP target watcher during lock/suspend");
  assert.ok(!mainJsSource.includes("captureAndSaveCodexBounds"),
    "electron/main.js must not poll Codex bounds over CDP");
  assert.ok(!mainJsSource.includes("__mossVideoHoldUntil"),
    "electron/main.js must not retain legacy __mossVideoHoldUntil freeze logic");
  assert.ok(!injectJsSource.includes("__mossVideoHoldUntil"),
    "skin/codex-moss-inject.js must not retain legacy __mossVideoHoldUntil freeze logic");
  assert.ok(daemonJsSource.includes("BOOT_OVERLAY_MAX_RESTARTS"),
    "electron/boot-overlay-daemon.js must configure bounded daemon auto-restart");
  const nativeOverlayCs = readUtf8("native/StarveilBootOverlay.cs");
  assert.ok(!nativeOverlayCs.includes("SuppressCodexUntilMs"),
    "native/StarveilBootOverlay.cs should not retain dead SuppressCodexUntilMs");
  assert.ok(nativeOverlayCs.includes("TryGetProcessBaseName"),
    "native/StarveilBootOverlay.cs must use TryGetProcessBaseName for lazy PID lookup");
  assert.ok(nativeOverlayCs.includes("ShouldContainForAspect"),
    "native/StarveilBootOverlay.cs must implement ShouldContainForAspect for smart fitMode");
  assert.ok(nativeOverlayCs.includes("SHQueryUserNotificationState") && nativeOverlayCs.includes("IsFullscreenOrPresentationActive"),
    "native/StarveilBootOverlay.cs must detect fullscreen/presentation mode via SHQueryUserNotificationState");
  assert.ok(nativeOverlayCs.includes("ComputeSkipHintOpacity") && nativeOverlayCs.includes("IsTargetForeground"),
    "native/StarveilBootOverlay.cs must implement corner skip hint fade and foreground-scoped Esc skip");
  assert.ok(nativeOverlayCs.includes("ComputeProgressFraction") && nativeOverlayCs.includes("preview_minimized"),
    "native/StarveilBootOverlay.cs must implement ComputeProgressFraction and preview failure feedback");
  assert.ok(nativeOverlayCs.includes("SetProcessWorkingSetSize") && nativeOverlayCs.includes("TrimWorkingSet"),
    "native/StarveilBootOverlay.cs must implement TrimWorkingSet via SetProcessWorkingSetSize");
  assert.ok(nativeOverlayCs.includes("IsMeetingOrRecordingProcess") && nativeOverlayCs.includes("MuteOnMeeting"),
    "native/StarveilBootOverlay.cs must support MuteOnMeeting detection");
  assert.ok(mainJsSource.includes("set-builtin-stars") && mainJsSource.includes("runHealthDiagnosis") && mainJsSource.includes("inferCommunityMediaKind"),
    "electron/main.js must delegate Batch 2/3 star sync, diagnostics-runner, and library-store");
  const previewJsSource = readUtf8("electron/theme-preview.js");
  assert.ok(previewJsSource.includes("createMaintenancePanel"),
    "electron/theme-preview.js must delegate maintenance dialog to maintenance-panel.js");
  const backupJsSource = readUtf8("electron/theme-library-backup.js");
  assert.ok(!backupJsSource.includes('require("yauzl")') && !backupJsSource.includes("require('yauzl')"),
    "electron/theme-library-backup.js (asarUnpack) must stay zero-dependency");
  assert.ok(mainJsSource.includes("createMediaManager") && mainJsSource.includes("createCrashLogger") && mainJsSource.includes("render-process-gone"),
    "electron/main.js must wire media-manager.js, crash-logger.js, and renderer crash recovery");
  const launcherSource = readUtf8("electron/codex-launcher.js");
  assert.ok(!launcherSource.includes("createWindowCloaker") && !launcherSource.includes("alignCodexWindow"),
    "electron/codex-launcher.js must not retain dead window-cloaker code");
}

function checkCrashLoggerAndMediaManager() {
  assert.strictEqual(
    sanitizeLogText("Error at C:\\Users\\Alice\\Desktop\\app.js and /Users/alice/test"),
    "Error at <USERPROFILE>\\Desktop\\app.js and <HOME>/test"
  );
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "starveil-crash-"));
  try {
    const logPath = path.join(tempDir, "crash.log");
    const logger = createCrashLogger({ logPath, maxBytes: 180 });
    assert.strictEqual(logger.hasLog(), false);
    assert.strictEqual(logger.record("uncaughtException", new Error("Boom at C:\\Users\\Alice\\file.js")), true);
    assert.strictEqual(logger.hasLog(), true);
    for (let i = 0; i < 6; i++) {
      logger.record("test", "Overflow payload line ".repeat(6));
    }
    const content = fs.readFileSync(logPath, "utf8");
    assert.ok(!content.includes("Alice"), "crash.log must redact usernames");
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  assert.strictEqual(sameMaterial("C:\\Temp\\Bg.webp", "c:\\temp\\bg.webp"), true);
  assert.ok(materialPathKey("C:\\Temp\\Bg.webp").endsWith("bg.webp"));
  const prevSkin = { theme: "sakura", customBackground: "C:\\old\\wall.png" };
  const relinked = relinkMaterialSettings(
    {
      startupVideo: "C:\\old\\intro.mp4",
      skin: prevSkin,
      skinUndo: { before: { customBackground: "C:\\old\\wall.png" }, after: JSON.stringify(prevSkin) }
    },
    "C:\\old\\wall.png",
    { file: "C:\\new\\wall.png", name: "wall.png" }
  );
  assert.strictEqual(relinked.skin.customBackground, "C:\\new\\wall.png");
  assert.strictEqual(relinked.skinUndo.before.customBackground, "C:\\new\\wall.png");
}

async function checkUpdaterAndTray() {
  assert.deepStrictEqual(parseSemverTag("v1.2.3"), [1, 2, 3]);
  assert.strictEqual(parseSemverTag("invalid"), null);
  assert.strictEqual(compareSemverTags("v1.1.1", "1.1.0"), 1);
  assert.strictEqual(compareSemverTags("v1.1.0", "1.1.0"), 0);
  assert.strictEqual(compareSemverTags("v1.0.9", "1.1.0"), -1);

  const hashA = "a".repeat(64);
  const hashB = "B".repeat(64);
  assert.strictEqual(extractReleaseAssetSha256({ name: "app.exe", digest: `sha256:${hashA}` }, ""), hashA);
  assert.strictEqual(
    extractReleaseAssetSha256({ name: "星幕皮肤工作台-安装版-1.1.0-win-x64.exe" }, `| 星幕皮肤工作台-安装版-1.1.0-win-x64.exe | 108 MB | \`${hashB}\` |`),
    hashB.toLowerCase()
  );

  const channel = "Makingsomethingnew/starveil-skin-workbench";
  const prefix = `https://github.com/${channel}/releases/download/v1.1.0/`;
  const assets = [
    { name: "evil-win-x64.exe", browser_download_url: "https://evil.example.com/evil-win-x64.exe" },
    { name: "星幕皮肤工作台-安装版-1.1.0-win-x64.exe", browser_download_url: `${prefix}installer.exe` },
    { name: "星幕皮肤工作台-1.1.0-win-x64.exe", browser_download_url: `${prefix}portable.exe` }
  ];
  assert.strictEqual(selectPreferredReleaseAsset(assets, { channel, isPortable: false })?.browser_download_url, `${prefix}installer.exe`);
  assert.strictEqual(selectPreferredReleaseAsset(assets, { channel, isPortable: true })?.browser_download_url, `${prefix}portable.exe`);

  const updater = createUpdateController({
    channel,
    app: { getVersion: () => "1.1.0", getPath: () => os.tmpdir(), quit: () => {} },
    dialog: { showSaveDialog: async () => ({ canceled: true }) },
    shell: { openPath: async () => "", showItemInFolder: () => {} },
    loadConfig: () => ({}),
    saveConfig: () => {},
    getWindow: () => null,
    getFileMtimeMs: () => 0,
    stopBootOverlayDaemon: () => {}
  });
  const installerRes = await updater.runInstaller();
  assert.strictEqual(installerRes.ok, false);

  assert.strictEqual(buildTrayTooltip("樱花夜色", { skinInjected: true, codexConnected: true }), "星幕皮肤工作台 · 樱花夜色 · 皮肤已注入");
  assert.strictEqual(buildTrayTooltip("樱花夜色", { skinInjected: false, codexConnected: true }), "星幕皮肤工作台 · 樱花夜色 · 已连接未注肤");
  assert.strictEqual(buildTrayTooltip("樱花夜色", { skinInjected: false, codexConnected: false }), "星幕皮肤工作台 · 樱花夜色 · 待连接");
}

async function main() {
  const themeRefs = checkIdsMatch(
    "electron/theme-preview.html",
    ["electron/theme-preview.js", "electron/boot-overlay-panel.js", "electron/startup-diagnostics-panel.js", "electron/maintenance-panel.js"],
    /field\("([^"]+)"\)/g
  );
  const galleryRefs = checkIdsMatch("electron/community-gallery.html", "electron/community-gallery.js", /getElementById\("([^"]+)"\)/g);
  const pickerRefs = checkIdsMatch("electron/quick-picker.html", "electron/quick-picker.js", /\bel\("([^"]+)"\)/g);
  checkNoInlineStyles("electron/theme-preview.html");
  checkNoInlineStyles("electron/community-gallery.html");
  checkNoInlineStyles("electron/quick-picker.html");
  checkNoInlineStyles("electron/smoke-video.html");
  checkCssBraces("electron/theme-preview.css");
  checkCssBraces("electron/theme-workbench.css");
  checkCssBraces("electron/community-gallery.css");
  checkCssBraces("electron/quick-picker.css");
  checkCssBraces("electron/smoke-video.css");
  checkLocalAssetRefs("electron/theme-preview.html");
  checkLocalAssetRefs("electron/community-gallery.html");
  checkLocalAssetRefs("electron/quick-picker.html");
  checkLocalAssetRefs("electron/smoke-video.html");
  checkLocalAssetRefs("electron/theme-workbench.css");

  // Batch 2 cleanup regressions: legacy MOSS splash files removed, theme skins preserved
  for (const removedRel of [
    "index.html",
    "electron/preload.js",
    "styles/moss-boot.css",
    "assets/moss-boot-rock-11s.wav",
    "assets/moss-station-observation-bay.webp",
    "moss-ending-preview.html",
    "electron/workbench-orbit-sakura.jpg",
    "scripts/moss-boot.js",
    "scripts/moss-3d-environment.js"
  ]) {
    assert.ok(!fs.existsSync(path.join(ROOT, removedRel)), `Legacy MOSS splash file should be removed: ${removedRel}`);
  }
  assert.ok(fs.existsSync(path.join(ROOT, "electron", "workbench-orbit-sakura.webp")),
    "electron/workbench-orbit-sakura.webp must exist");
  const pkgBuildFiles = JSON.parse(readUtf8("package.json")).build.files;
  for (const droppedPattern of ["index.html", "styles/**/*", "scripts/moss-boot.js", "assets/moss-boot-rock-11s.wav"]) {
    assert.ok(!pkgBuildFiles.includes(droppedPattern), `package.json build.files should omit ${droppedPattern}`);
  }
  assert.ok(fs.existsSync(path.join(ROOT, "skin", "codex-moss-skin.css")), "skin/codex-moss-skin.css theme must be preserved");
  assert.ok(fs.existsSync(path.join(ROOT, "skin", "codex-moss-inject.js")), "skin/codex-moss-inject.js injector must be preserved");
  checkWorkbenchUtils();
  checkConfigStore();
  checkSkinBuilder();
  checkSecurityAndPackaging();
  checkThemeRotation();
  checkDayNightSchedule();
  checkBootOverlay();
  await checkUpdaterAndTray();
  checkCrashLoggerAndMediaManager();
  await checkBmpBackupRoundtrip();
  checkVideoCleanupScript();
  await checkCdpEarlyClose();
  await checkLibraryStoreAndDiagnostics();

  console.log(`UI integrity OK (themeRefs=${themeRefs}, galleryRefs=${galleryRefs}, pickerRefs=${pickerRefs}, utils & runtime tests passed)`);
}

async function checkLibraryStoreAndDiagnostics() {
  const skinThemes = { sakura: { label: "Sakura" }, moss: { label: "MOSS" } };
  assert.deepStrictEqual(normalizeBuiltinStars(["sakura", "invalid", "sakura", 123, "moss"], skinThemes), ["sakura", "moss"]);
  assert.deepStrictEqual(
    normalizeQuickBarOrder({ featured: ["sakura", "sakura"], favorites: ["saved:k1"], extra: ["bad"] }),
    { featured: ["sakura"], favorites: ["saved:k1"] }
  );
  assert.deepStrictEqual(normalizeLibraryManualOrder(["a", "", "a", "b"]), ["a", "b"]);

  const encoded = encodeQuickBarOrderForBackup(
    { featured: ["sakura", "saved:old-k1", "saved:missing"], favorites: ["moss"] },
    [{ key: "old-k1" }],
    skinThemes
  );
  assert.deepStrictEqual(encoded, { featured: ["sakura", "saved-idx:0"], favorites: ["moss"] });
  assert.deepStrictEqual(
    remapQuickBarOrderForRestore(encoded, [{ key: "new-k1" }], skinThemes),
    { featured: ["sakura", "saved:new-k1"], favorites: ["moss"] }
  );

  assert.strictEqual(inferCommunityMediaKind(null, "C:\\x\\bg.mp4"), "video");
  assert.strictEqual(inferCommunityMediaKind(null, "C:\\x\\bg.gif"), "gif");
  assert.strictEqual(inferCommunityMediaKind(null, "C:\\x\\bg.webp"), "image");
  assert.strictEqual(inferCommunityMediaKind({ mediaType: "video" }, ""), "video");
  assert.strictEqual(inferCommunityMediaKind({}, ""), "unknown");

  const report = await runHealthDiagnosis({
    config: { cdpPort: 9229, skin: { enabled: true } },
    safeMode: false,
    pendingClient: null,
    currentStatus: { skinInjected: false },
    perfMode: "gpu",
    builtinStartupVideos: { original: "startup-video.mp4" },
    resolveCodexTarget: async () => ({ kind: "exe", exe: "C:\\SecretUser\\Codex.exe" }),
    verifyClient: async () => { throw new Error("Untrusted cert"); },
    fetchTargets: async () => { throw new Error("ECONNREFUSED"); },
    isEligiblePageTarget: () => false,
    buildBootOverlayStatus: () => ({ exeAvailable: false, allApps: [], config: { enabled: true } }),
    resolveUnpackedPath: (rel) => path.join(ROOT, rel),
    getVideoDecodeStatus: () => "disabled",
    probeTcpPort: async () => "free"
  });
  assert.deepStrictEqual(report.summary, { ok: 1, warn: 2, fail: 2 });
  assert.ok(!JSON.stringify(report).includes("SecretUser"), "Diagnostics report must not leak full paths");
  assert.strictEqual(report.items.find((x) => x.id === "cdp")?.fixAction, "launch-client");
  assert.strictEqual(report.items.find((x) => x.id === "gpu")?.fixAction, "set-balanced");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
