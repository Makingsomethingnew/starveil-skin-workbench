const { contextBridge, ipcRenderer, webUtils, webFrame } = require("electron");

// Only this workbench renderer owns the decoded wallpaper cache. Release
// unused entries after a long browsing run, outside any visible transition.
window.addEventListener("DOMContentLoaded",()=>{
  if (typeof webFrame?.clearCache !== "function") return;
  const poster=document.getElementById("wallpaper");
  const seen=new Set();
  let idle, lastRelease=-Infinity;
  function release(){
    if(seen.size<12 || performance.now()-lastRelease<30000)return;
    if(!document.hidden && (document.querySelector("dialog[open]") ||
       Array.from(document.querySelectorAll("video")).some(v=>!v.paused)))return;
    seen.clear();
    webFrame.clearCache();
    lastRelease=performance.now();
  }
  poster?.addEventListener("load",()=>{
    if(seen.size<12)seen.add(poster.currentSrc);
    clearTimeout(idle);
    if(seen.size>=12)idle=setTimeout(release,6000);
  });
  document.addEventListener("visibilitychange",()=>{if(document.hidden)release();});
},{once:true});

const trustedDroppedPaths = new Map();
window.addEventListener("drop", (event) => {
  if (!event.isTrusted) return;
  const now = Date.now();
  for (const [k, exp] of trustedDroppedPaths) {
    if (exp <= now) trustedDroppedPaths.delete(k);
  }
  const files = event.dataTransfer?.files;
  if (!files) return;
  for (const file of files) {
    try {
      const filePath = webUtils.getPathForFile(file);
      if (filePath) trustedDroppedPaths.set(filePath, now + 5000);
    } catch {}
  }
}, true);

contextBridge.exposeInMainWorld("themePreview", {
  scene: value=>ipcRenderer.invoke("theme-preview:scene",value),
  clipAnalysis: ()=>ipcRenderer.invoke("theme-preview:clip-analysis"),
  onSceneChanged: callback=>ipcRenderer.on("studio:scene-changed",(_,state)=>callback(state)),
  performanceMode: mode=>ipcRenderer.invoke("theme-preview:performance",mode),
  safety: (key,value) => ipcRenderer.invoke("theme-preview:safety",key,value),
  profiles: (action,arg) => ipcRenderer.invoke("theme-preview:profiles",action,arg),
  list: () => ipcRenderer.invoke("theme-preview:list"),
  apply: (draft) => ipcRenderer.invoke("theme-preview:apply", draft),
  livePreview: (draft) => ipcRenderer.invoke("theme-preview:live-preview", draft),
  revertLivePreview: () => ipcRenderer.invoke("theme-preview:live-preview-revert"),
  undoApply: () => ipcRenderer.invoke("theme-preview:undo-apply"),
  retrySkin: () => ipcRenderer.invoke("theme-preview:retry-skin"),
  currentAppearance: () => ipcRenderer.invoke("theme-preview:current-appearance"),
  pick: (kind) => ipcRenderer.invoke("theme-preview:pick", kind),
  importDroppedFile: (file) => {
    try {
      const filePath = file ? webUtils.getPathForFile(file) : "";
      const exp = filePath ? trustedDroppedPaths.get(filePath) : 0;
      if (!filePath || !exp || exp <= Date.now()) {
        return Promise.resolve({ error: "无法读取拖入的本地路径，请使用「导入图片 / 视频」按钮选择。" });
      }
      trustedDroppedPaths.delete(filePath);
      return ipcRenderer.invoke("theme-preview:import-dropped", filePath);
    } catch {
      return Promise.resolve({ error: "无法读取拖入的本地路径，请使用「导入图片 / 视频」按钮选择。" });
    }
  },
  importDroppedStartupVideo: (file) => {
    try {
      const filePath = file ? webUtils.getPathForFile(file) : "";
      const exp = filePath ? trustedDroppedPaths.get(filePath) : 0;
      if (!filePath || !exp || exp <= Date.now()) {
        return Promise.resolve({ error: "无法读取拖入的视频路径，请点击「选择自定义视频」按钮选择。" });
      }
      trustedDroppedPaths.delete(filePath);
      return ipcRenderer.invoke("theme-preview:import-dropped-startup-video", filePath);
    } catch {
      return Promise.resolve({ error: "无法读取拖入的视频路径，请点击「选择自定义视频」按钮选择。" });
    }
  },
  importPastedImage: (payload) => ipcRenderer.invoke("theme-preview:import-pasted-image", payload),
  importPreset: () => ipcRenderer.invoke("theme-preview:import-preset"),
  openCommunity: () => ipcRenderer.invoke("theme-preview:open-community"),
  onOpenSaved: (callback) => { ipcRenderer.on("theme-preview:open-saved", (_event, key) => callback(key)); },
  onAppliedSkin: (callback) => { ipcRenderer.on("theme-preview:applied-skin", (_event, value) => callback(value)); },
  onExternalSkinChanged: (callback) => { ipcRenderer.on("theme-preview:external-skin-changed", (_event, value) => callback(value)); },
  syncCurrentWallpaper: () => ipcRenderer.invoke("theme-preview:sync-current-wallpaper"),
  onWorkbenchStatus: (callback) => { ipcRenderer.on("theme-preview:workbench-status", (_event, value) => callback(value)); },
  onStartupDiagnostics: (callback) => { ipcRenderer.on("theme-preview:startup-diagnostics", (_event, value) => callback(value)); },
  onLibraryChanged: (callback) => {
    ipcRenderer.on("theme-preview:library-changed", () => callback());
  },
  communityImport: () => ipcRenderer.invoke("theme-preview:community-import"),
  library: (action, data) => ipcRenderer.invoke("theme-preview:library", action, data),
  setLibrarySort: (section, sort) => ipcRenderer.invoke("theme-preview:library-sort", section, sort),
  exportPreset: (draft) => ipcRenderer.invoke("theme-preview:export-preset", draft),
  resetVideo: () => ipcRenderer.invoke("theme-preview:reset-video"),
  setBuiltinStartup: (choice) => ipcRenderer.invoke("theme-preview:builtin-startup", choice),
  bootOverlay: (action, payload) => ipcRenderer.invoke("theme-preview:boot-overlay", action, payload),
  launchPreferences: (key, value) => ipcRenderer.invoke("theme-preview:launch-preferences", key, value),
  checkCdpPort: (port) => ipcRenderer.invoke("theme-preview:check-cdp-port", port),
  desktopClient: (action) => ipcRenderer.invoke("theme-preview:desktop-client", action),
  materials: () => ipcRenderer.invoke("theme-preview:materials"),
  previewCleanup: () => ipcRenderer.invoke("theme-preview:cleanup-preview"),
  commitCleanup: (token) => ipcRenderer.invoke("theme-preview:cleanup-commit", token),
  relinkMaterial: (file, useAsDraft = false) => ipcRenderer.invoke("theme-preview:relink-material", file, useAsDraft),
  maintenance: (action, value) => ipcRenderer.invoke("theme-preview:maintenance", action, value),
  onUpdateDownloadProgress: (callback) => { ipcRenderer.on("theme-preview:update-download-progress", (_event, value) => callback(value)); },
  onLaunchPreferences: (callback) => ipcRenderer.on("theme-preview:launch-preferences-changed", (_event, value) => callback(value)),
  setCompact: (compact) => ipcRenderer.invoke("theme-preview:compact", compact),
  saveAppearance: (appearance) => ipcRenderer.invoke("theme-preview:save-appearance", appearance),
  appearancePresets: (action, payload) => ipcRenderer.invoke("theme-preview:appearance-presets", action, payload),
  saveDraft: (key, appearance) => ipcRenderer.send("theme-preview:appearance-draft", key, appearance),
  exportBackup: (full = false) => ipcRenderer.invoke("theme-preview:backup-export", full),
  openBackup: () => ipcRenderer.invoke("theme-preview:backup-open"),
  cancelBackup: (token) => ipcRenderer.send("theme-preview:backup-cancel", token),
  restoreBackup: (token, restoreOpacity) => ipcRenderer.invoke("theme-preview:backup-restore", token, restoreOpacity),
  rollbackBackup: () => ipcRenderer.invoke("theme-preview:backup-rollback"),
  restore: () => ipcRenderer.invoke("theme-preview:restore"),
  launch: () => ipcRenderer.invoke("theme-preview:launch")
});

contextBridge.exposeInMainWorld("communityGallery", {
  list: (offset, query) => ipcRenderer.invoke("theme-preview:community-list", offset, query),
  download: (id) => ipcRenderer.invoke("theme-preview:community-download", id),
  downloadAndApply: (id) => ipcRenderer.invoke("theme-preview:community-download-apply", id),
  preview: (id) => ipcRenderer.invoke("community-gallery:preview", id),
  site: () => ipcRenderer.invoke("theme-preview:community-site"),
  onProgress: fn => ipcRenderer.on("community-gallery:progress",(_,data)=>fn(data)),
  onSyncSaved: (callback) => { ipcRenderer.on("community-gallery:sync-saved", (_event, value) => callback(value)); }
});
contextBridge.exposeInMainWorld("studioWindow",{action:name=>ipcRenderer.invoke("studio:window",name)});
