"use strict";
const { randomUUID } = require("node:crypto");
const { normalizeBootOverlayConfig } = require("./boot-overlay-config");

function capture(config) {
  return {
    skin: {...config.skin},
    startupVideo: config.startupVideo || "",
    startupVideoName: config.startupVideoName || "",
    builtinStartupVideo: config.builtinStartupVideo === "alternate" ? "alternate" : "original",
    startupEnabled: config.startupEnabled !== false,
    bootOverlay: normalizeBootOverlayConfig(config.bootOverlay)
  };
}
function recordChange(before, patch) {
  const previous = capture(before);
  const after = capture({...before,...patch,skin:{...before.skin,...patch.skin}});
  if (JSON.stringify(previous) === JSON.stringify(after)) return patch;
  const history = before.studioHistory || [];
  return {...patch, studioHistory:[{id:randomUUID(),time:Date.now(),settings:previous},
    ...history.filter(item=>JSON.stringify(item.settings)!==JSON.stringify(previous))].slice(0,5)};
}
function mapVideos(overlay, convert) {
  const result = normalizeBootOverlayConfig(overlay);
  for (const item of [...Object.values(result.appSettings),...result.customApps]) {
    if (item.videoMode !== "custom") continue;
    item.videoPath = convert(item.videoPath);
    if (!item.videoPath) { item.videoMode="global"; item.videoName=""; }
  }
  return result;
}
function portableProfiles(config) {
  const extraFiles = [];
  const reference = file => {
    if (!file) return "";
    if (file === config.startupVideo) return "@startup";
    if (file === config.skin.customBackground) return "@background";
    let index = extraFiles.indexOf(file);
    if (index < 0) index = extraFiles.push(file)-1;
    return "@"+index;
  };
  const suites = (config.studioSuites || []).map(({name,settings})=>{
    const profile = capture(settings);
    profile.skin.customBackground = reference(profile.skin.customBackground);
    profile.startupVideo = reference(profile.startupVideo);
    profile.bootOverlay = mapVideos(profile.bootOverlay,reference);
    return {name,settings:profile};
  });
  return {suites, bootOverlay:mapVideos(config.bootOverlay,reference), extraFiles};
}
function restoreProfiles(preferences, resolve, normalizePreset) {
  const video = ref => resolve(ref,"video");
  const bootOverlay = mapVideos(preferences.launch?.bootOverlay,video);
  const patch = {bootOverlay};
  if (!Array.isArray(preferences.suites)) return patch;
  if (preferences.suites.length>20) throw Error("套装数量超限");
  patch.studioSuites = preferences.suites.map(({name,settings})=>{
    const skin = settings?.skin;
    const framing = normalizePreset({...skin?.framing,id:skin?.theme,accent:skin?.accentColor});
    if (!framing || typeof name!=="string" || !name.trim()) throw Error("套装无效");
    return {id:randomUUID(), name:name.trim().slice(0,36), settings:{
      skin:{enabled:skin.enabled!==false,theme:framing.id,accentColor:framing.accent,framing,
        scanlines:skin.scanlines===true, customBackground:resolve(skin.customBackground,"image")},
      startupVideo:video(settings.startupVideo), startupVideoName:String(settings.startupVideoName||"").slice(0,260),
      startupEnabled:settings.startupEnabled!==false,
      builtinStartupVideo:settings.builtinStartupVideo==="alternate"?"alternate":"original",
      bootOverlay:mapVideos(settings.bootOverlay,video)
    }};
  });
  return patch;
}
module.exports={capture,recordChange,mapVideos,portableProfiles,restoreProfiles};
