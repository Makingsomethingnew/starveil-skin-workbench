"use strict";
const {contextBridge,ipcRenderer}=require("electron");
contextBridge.exposeInMainWorld("picker",{invoke:(action,key)=>ipcRenderer.invoke("studio:picker",action,key)});
