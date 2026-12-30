"use strict";

/**
 * Format the system tray tooltip text from the active skin label and connection state.
 */
function buildTrayTooltip(themeLabel, currentStatus = {}) {
  const stateLabel = currentStatus.skinInjected
    ? "皮肤已注入"
    : currentStatus.codexConnected
      ? "已连接未注肤"
      : "待连接";
  return `星幕皮肤工作台 · ${themeLabel} · ${stateLabel}`;
}

/**
 * Manage the system tray icon, tooltip, and dynamic context menu for Starveil Workbench.
 */
function createTrayController({
  app,
  dialog,
  Menu,
  Tray,
  nativeImage,
  appIconPath,
  skinThemes,
  overlayApps,
  loadConfig,
  saveConfig,
  getCurrentStatus,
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
}) {
  let tray = null;

  function hasTray() {
    return Boolean(tray);
  }

  function rebuildTrayMenu(config = loadConfig()) {
    if (!tray) return;
    const statusSnapshot = getCurrentStatus();
    const { id: themeId, def: themeDef } = resolveSkinTheme(config.skin);
    const hasCustomWallpaper = Boolean(config.skin.customBackground);
    const statusSummary = statusSnapshot.skinInjected
      ? `状态：已注入 · ${themeDef.label}`
      : statusSnapshot.codexConnected
        ? "状态：已连接 Codex（未启用皮肤）"
        : "状态：等待 Codex 连接";

    const favoriteItems = (Array.isArray(config.themeLibrary) ? config.themeLibrary : [])
      .filter((entry) => {
        if (entry?.favorite !== true) return false;
        const preset = normalizePreset(entry.preset);
        if (!preset) return false;
        return !entry.wallpaper || Boolean(getFileMtimeMs(entry.wallpaper));
      })
      .slice(0, 10);
    const curBgKey = config.skin?.customBackground ? materialPathKey(config.skin.customBackground) : "";
    const favoriteSubmenu = favoriteItems.length
      ? favoriteItems.map((entry) => {
        const preset = normalizePreset(entry.preset);
        const entryBg = entry.wallpaper ? materialPathKey(entry.wallpaper) : "";
        const isChecked = config.skin?.enabled !== false &&
          themeId === preset.id &&
          curBgKey === entryBg &&
          String(config.skin?.accentColor || "").toLowerCase() === preset.accent.toLowerCase();
        return {
          label: entry.name || preset.id,
          type: "radio",
          checked: isChecked,
          click: () => applyExternalSkinAndSync({
            enabled: true,
            theme: preset.id,
            accentColor: preset.accent,
            customBackground: entry.wallpaper || "",
            framing: preset
          })
        };
      })
      : [{ label: "暂无收藏主题（可在主题库中点 ★ 收藏）", enabled: false }];

    const bo = normalizeBootOverlayConfig(config.bootOverlay);
    const updateBo = (patch) => {
      const next = mergeBootOverlayConfig(loadConfig().bootOverlay, patch);
      const saved = saveConfig({ bootOverlay: next });
      syncBootOverlayDaemon(saved);
      updateTrayState(saved);
      publishLaunchPreferences(saved);
    };
    const customMenuItems = bo.customApps.map((item) => ({
      label: `${item.label} (${item.processName}.exe)`,
      type: "checkbox",
      checked: Boolean(item.enabled),
      click: (menuItem) => updateBo({ appPatch: { id: item.id, patch: { enabled: menuItem.checked } } })
    }));

    const contextMenu = Menu.buildFromTemplate([
      { label: statusSummary, enabled: false },
      { type: "separator" },
      {
        label: "🚀 启动 / 连接 ChatGPT",
        click: () => {
          void launchCodexDirectly();
        }
      },
      {
        label: "🎬 无感贴窗开机动画",
        submenu: [
          {
            label: "启用后台无感贴窗监听",
            type: "checkbox",
            checked: bo.enabled,
            click: (item) => updateBo({ enabled: item.checked })
          },
          {
            label: "🔇 临时静音开屏动画",
            type: "checkbox",
            checked: Boolean(bo.muted),
            click: (item) => updateBo({ muted: item.checked })
          },
          {
            label: "🖥️ 全屏 / 演示模式免打扰",
            type: "checkbox",
            checked: bo.skipFullscreen !== false,
            click: (item) => updateBo({ skipFullscreen: item.checked })
          },
          { type: "separator" },
          ...overlayApps.map((appDef) => ({
            label: appDef.label,
            type: "checkbox",
            checked: Boolean(bo.apps[appDef.id]),
            click: (item) => updateBo({ apps: { [appDef.id]: item.checked } })
          })),
          ...(customMenuItems.length ? [{ type: "separator" }, ...customMenuItems] : []),
          { type: "separator" },
          {
            label: "🎲 随机轮播开屏视频",
            type: "checkbox",
            checked: Boolean(bo.randomVideoEnabled),
            click: (item) => updateBo({ randomVideoEnabled: item.checked })
          },
          {
            label: `🌙 夜间自动静音 (${String(bo.quietHours.startHour).padStart(2, "0")}:00–${String(bo.quietHours.endHour).padStart(2, "0")}:00)`,
            type: "checkbox",
            checked: Boolean(bo.quietHours.enabled),
            click: (item) => updateBo({ quietHours: { enabled: item.checked } })
          },
          {
            label: "播完保留低透明度点击穿透背景",
            type: "checkbox",
            checked: bo.keepAmbientBackground,
            click: (item) => updateBo({ keepAmbientBackground: item.checked })
          }
        ]
      },
      {
        label: "🔇 开屏动画静音",
        type: "checkbox",
        checked: Boolean(bo.muted),
        click: (item) => updateBo({ muted: item.checked })
      },
      { type: "separator" },
      {
        label: "🎨 主题与壁纸",
        submenu: [
          { label: "打开皮肤工作台…", click: openThemePreview },
          { label: "🎲 随机换一套皮肤", click: () => rotateRandomThemeNow() },
          {
            label: "⏱ 定时轮播换肤",
            submenu: [
              { label: "关闭", value: 0 },
              { label: "每 30 分钟", value: 30 },
              { label: "每 60 分钟", value: 60 },
              { label: "每 120 分钟", value: 120 }
            ].map((item) => ({
              label: item.label,
              type: "radio",
              checked: normalizeAutoRotateMinutes(config.autoRotateMinutes) === item.value,
              click: () => setAutoRotateMinutes(item.value)
            }))
          },
          {
            label: favoriteItems.length ? `⭐ 我的收藏 (${favoriteItems.length})` : "⭐ 我的收藏",
            submenu: favoriteSubmenu
          },
          { type: "separator" },
          ...Object.entries(skinThemes).map(([id, theme]) => ({
            label: theme.label,
            type: "radio",
            checked: themeId === id,
            click: () => selectBuiltInSkin(id)
          })),
          { type: "separator" },
          {
            label: "🖼 选择自定义壁纸...",
            click: async () => {
              const res = await dialog.showOpenDialog({
                title: "选择 Codex 皮肤自定义壁纸",
                properties: ["openFile"],
                filters: [{ name: "图片壁纸", extensions: ["webp", "png", "jpg", "jpeg", "gif", "bmp"] }]
              });
              if (res.canceled || !res.filePaths || !res.filePaths[0]) return;
              const chosen = res.filePaths[0];
              try {
                const media = await copyLocalMedia(chosen, 12);
                if (media.error) {
                  await dialog.showMessageBox({
                    type: "warning",
                    buttons: ["确定"],
                    title: "无法导入壁纸",
                    message: media.error
                  });
                  return;
                }
                await applyExternalSkinAndSync({ enabled: true, customBackground: media.file });
              } catch (_err) {
                return;
              }
            }
          },
          {
            label: "↺ 恢复默认内置壁纸",
            enabled: hasCustomWallpaper,
            click: () => applyExternalSkinAndSync({ customBackground: "" })
          },
          { type: "separator" },
          {
            label: "✨ 启用皮肤注入",
            type: "checkbox",
            checked: config.skin.enabled !== false,
            click: (menuItem) => applyExternalSkinAndSync({ enabled: menuItem.checked })
          },
          {
            label: "📺 CRT 扫描线质感",
            type: "checkbox",
            checked: Boolean(config.skin.scanlines),
            click: (menuItem) => applyExternalSkinAndSync({ scanlines: menuItem.checked })
          }
        ]
      },
      { type: "separator" },
      {
        label: "🎨 重新注入当前皮肤",
        click: async () => {
          try {
            await performSkinInjection(true);
          } catch (_err) {}
        }
      },
      {
        label: "🧹 还原 Codex 原版界面",
        click: () => applyExternalSkinAndSync({ enabled: false })
      },
      { type: "separator" },
      {
        label: "❌ 退出启动器",
        click: () => {
          app.quit();
        }
      }
    ]);

    tray.setContextMenu(contextMenu);
  }

  function updateTrayState(config = loadConfig()) {
    if (!tray) return;
    const { def: themeDef } = resolveSkinTheme(config.skin);
    tray.setToolTip(buildTrayTooltip(themeDef.label, getCurrentStatus()));
    rebuildTrayMenu(config);
  }

  function setupTray() {
    tray = new Tray(nativeImage.createFromPath(appIconPath).resize({ width: 24, height: 24 }));
    updateTrayState();
    tray.on("double-click", openThemePreview);
  }

  return {
    hasTray,
    setupTray,
    updateTrayState,
    rebuildTrayMenu
  };
}

module.exports = {
  buildTrayTooltip,
  createTrayController
};
