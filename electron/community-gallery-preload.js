const { contextBridge, ipcRenderer } = require("electron");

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
