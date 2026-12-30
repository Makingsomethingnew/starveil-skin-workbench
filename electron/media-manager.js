"use strict";

const nodeCrypto = require("crypto");
const nodeFs = require("fs");
const nodePath = require("path");
const { pathToFileURL: nodePathToFileURL } = require("url");

/**
 * Verify that the leading bytes of a file or buffer match the claimed image or video extension.
 */
function matchesMediaSignature(ext, head) {
  const normalized = String(ext || "").toLowerCase();
  const buf = Buffer.isBuffer(head) ? head : Buffer.from(head || "");
  if (buf.length < 2) return false;
  switch (normalized) {
    case ".png":
      return buf.length >= 8
        && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
        && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
    case ".jpg":
    case ".jpeg":
      return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case ".gif":
      return buf.length >= 6 && (buf.toString("ascii", 0, 6) === "GIF87a" || buf.toString("ascii", 0, 6) === "GIF89a");
    case ".bmp":
      return buf.toString("ascii", 0, 2) === "BM";
    case ".webp":
      return buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
    case ".mp4":
    case ".m4v":
    case ".mov":
      return buf.length >= 12 && ["ftyp", "moov", "mdat", "wide", "free"].includes(buf.toString("ascii", 4, 8));
    case ".webm":
      return buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    case ".avi":
      return buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "AVI ";
    case ".wmv":
      return buf.length >= 8
        && buf[0] === 0x30 && buf[1] === 0x26 && buf[2] === 0xb2 && buf[3] === 0x75
        && buf[4] === 0x8e && buf[5] === 0x66 && buf[6] === 0xcf && buf[7] === 0x11;
    default:
      return false;
  }
}

function materialPathKey(file, path = nodePath) {
  return process.platform === "win32" ? path.resolve(file).toLowerCase() : path.resolve(file);
}

function sameMaterial(first, second, path = nodePath) {
  return Boolean(first && second && materialPathKey(first, path) === materialPathKey(second, path));
}

function relinkMaterialSettings(settings, original, media, path = nodePath) {
  const patch = {};
  if (sameMaterial(settings.startupVideo, original, path)) {
    Object.assign(patch, { startupVideo: media.file, startupVideoName: media.name });
  }
  if (sameMaterial(settings.skin?.customBackground, original, path)) {
    patch.skin = { ...settings.skin, customBackground: media.file };
  }
  if(settings.bootOverlay) {
    let changed=false;
    const overlay=require("./studio-profiles").mapVideos(settings.bootOverlay,file=>{
      if (!sameMaterial(file,original,path)) return file;
      changed=true; return media.file;
    });
    if(changed) patch.bootOverlay=overlay;
  }
  for (const key of ["studioSuites","studioHistory"]) {
    if(Array.isArray(settings[key])) patch[key]=settings[key].map(entry=>({...entry,
      settings:{...entry.settings,...relinkMaterialSettings(entry.settings,original,media,path)}}));
  }
  const undo = settings.skinUndo;
  const replaceUndo = sameMaterial(undo?.before?.customBackground, original, path);
  if (undo && undo.after === JSON.stringify(settings.skin) && (patch.skin || replaceUndo)) {
    patch.skinUndo = {
      before: replaceUndo ? { ...undo.before, customBackground: media.file } : undo.before,
      after: JSON.stringify(patch.skin || settings.skin)
    };
  }
  return patch;
}

/**
 * Manage imported media files, oversized image compression, video compatibility probing, and material references.
 */
function createMediaManager({
  configPath,
  wallpaperMimeByExt,
  fs = nodeFs,
  path = nodePath,
  crypto = nodeCrypto,
  nativeImage,
  pathToFileURL = nodePathToFileURL,
  normalizeBootOverlayConfig,
  listAllOverlayApps,
  isNativeOverlayVideoPath
}) {
  function getFileMtimeMs(filePath) {
    try {
      return fs.statSync(filePath).mtimeMs;
    } catch (_err) {
      return 0;
    }
  }

  function getImageDataUrl(filePath) {
    const ext = path.extname(String(filePath || "")).toLowerCase();
    const mime = wallpaperMimeByExt[ext] || "image/png";
    return `data:${mime};base64,${fs.readFileSync(filePath).toString("base64")}`;
  }

  async function compressOversizedImageDataUrl(contents, dataUrl, maxBytes) {
    const encoded = await contents.executeJavaScript(`new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const limits = [2560, 1920, 1440];
        const qualities = [0.88, 0.80, 0.72];
        for (const maxEdge of limits) {
          const ratio = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
          const w = Math.max(1, Math.round((img.naturalWidth || 1) * ratio));
          const h = Math.max(1, Math.round((img.naturalHeight || 1) * ratio));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) break;
          ctx.drawImage(img, 0, 0, w, h);
          for (const q of qualities) {
            const out = canvas.toDataURL("image/webp", q);
            const idx = out.indexOf(",");
            if (idx > 0 && Math.floor((out.length - idx - 1) * 0.75) <= ${Number(maxBytes)}) {
              return resolve(out.slice(idx + 1));
            }
          }
        }
        resolve("");
      };
      img.onerror = () => resolve("");
      img.src = ${JSON.stringify(dataUrl)};
    })`);
    if (!encoded) return null;
    const buf = Buffer.from(encoded, "base64");
    return buf.length > 0 && buf.length <= maxBytes ? { ext: ".webp", buffer: buf } : null;
  }

  function encodeNativeImageWithinLimit(img, maxBytes) {
    if (!img || img.isEmpty()) return null;
    const { width, height } = img.getSize();
    for (const maxEdge of [2560, 1920, 1440]) {
      let candidate = img;
      if (width > maxEdge || height > maxEdge) {
        candidate = width >= height
          ? img.resize({ width: maxEdge, quality: "best" })
          : img.resize({ height: maxEdge, quality: "best" });
      }
      for (const quality of [88, 80, 74]) {
        const buf = candidate.toJPEG(quality);
        if (buf.length > 0 && buf.length <= maxBytes) return { ext: ".jpg", buffer: buf };
      }
    }
    return null;
  }

  async function compressOversizedImageBuffer(contents, buffer, mime, maxBytes) {
    if (buffer.length > 64 * 1024 * 1024) return { error: "图片体积过大（最大支持 64 MB 原图自动优化）。" };
    let optimized = encodeNativeImageWithinLimit(nativeImage.createFromBuffer(buffer), maxBytes);
    if (!optimized && contents && !contents.isDestroyed()) {
      optimized = await compressOversizedImageDataUrl(contents, `data:${mime || "image/png"};base64,${buffer.toString("base64")}`, maxBytes);
    }
    if (!optimized) return { error: "无法将超大图片压缩至 12 MB 以内，请换一张分辨率更低的图片。" };
    return optimized;
  }

  async function compressOversizedImageFile(contents, sourcePath, maxBytes) {
    if (/\.gif$/i.test(sourcePath)) {
      return { error: "动图 GIF 超过 12 MB，请先裁剪或转为 MP4/WebM 动态壁纸。" };
    }
    let optimized = encodeNativeImageWithinLimit(nativeImage.createFromPath(sourcePath), maxBytes);
    if (!optimized && contents && !contents.isDestroyed()) {
      optimized = await compressOversizedImageDataUrl(contents, pathToFileURL(sourcePath).href, maxBytes);
    }
    if (!optimized) return { error: "无法将超大图片压缩至 12 MB 以内，请换一张分辨率更低的图片。" };
    return optimized;
  }

  async function copyLocalMedia(source, limitMB, canUseCopy = () => true, compressContents = null) {
    const maxBytes = limitMB * 1024 * 1024;
    const maxRawImageBytes = 64 * 1024 * 1024;
    const sourceInfo = await fs.promises.stat(source);
    if (!sourceInfo.isFile() || sourceInfo.size === 0) {
      return { error: `请选择有效的文件，大小上限为 ${limitMB} MB。` };
    }
    const folder = path.join(path.dirname(configPath), "local-media");
    const name = path.basename(source);
    let ext = path.extname(name).toLowerCase();
    const head = Buffer.alloc(16);
    let headLen = 0;
    const reader = await fs.promises.open(source, "r");
    try {
      const res = await reader.read(head, 0, head.length, 0);
      headLen = res.bytesRead;
    } finally {
      await reader.close();
    }
    if (!matchesMediaSignature(ext, head.subarray(0, headLen))) {
      return { error: "文件内容与扩展名不符，请确认是有效的图片或视频文件。" };
    }
    let compressedResult = null;
    if (sourceInfo.size > maxBytes) {
      if (!compressContents || sourceInfo.size > maxRawImageBytes) {
        return {
          error: compressContents && sourceInfo.size > maxRawImageBytes
            ? "图片体积过大（最大支持 64 MB 原图自动优化）。"
            : `请选择有效的文件，大小上限为 ${limitMB} MB。`
        };
      }
      compressedResult = await compressOversizedImageFile(compressContents, source, maxBytes);
      if (compressedResult.error) return compressedResult;
      ext = compressedResult.ext;
    }
    const file = path.join(folder, crypto.randomUUID() + ext);
    await fs.promises.mkdir(folder, { recursive: true });
    let accepted = false;
    try {
      if (compressedResult) {
        await fs.promises.writeFile(file, compressedResult.buffer, { flag: "wx" });
      } else {
        await fs.promises.copyFile(source, file, fs.constants.COPYFILE_EXCL);
      }
      const size = (await fs.promises.stat(file)).size;
      if (!size || size > maxBytes) return { error: `文件无效或超过 ${limitMB} MB。` };
      const url = pathToFileURL(file).href;
      if (!await canUseCopy(url)) {
        return { error: "无法解码视频首帧，请换用可播放的 MP4 或 WebM 文件。" };
      }
      accepted = true;
      return compressedResult
        ? { file, name, url, compressed: true, originalBytes: sourceInfo.size, compressedBytes: size }
        : { file, name, url };
    } finally {
      if (!accepted) await fs.promises.unlink(file).catch(() => {});
    }
  }

  function canDecodeVideo(contents, url) {
    return contents.executeJavaScript(`new Promise(resolve => {
      const video = document.createElement("video");
      video.preload = "auto";
      video.muted = true;
      const complete = (ok) => {
        clearTimeout(timer);
        video.onloadeddata = null;
        video.onerror = null;
        video.removeAttribute("src");
        video.load();
        resolve(ok);
      };
      const timer = setTimeout(() => complete(false), 8000);
      video.onloadeddata = () => complete(video.videoWidth > 0 && video.videoHeight > 0);
      video.onerror = () => complete(false);
      video.src = ${JSON.stringify(url)};
      video.load();
    })`);
  }

  async function probeVideoCompatibility(contents, filePath, url) {
    try {
      const ext = path.extname(String(filePath || "")).slice(1).toLowerCase();
      let bytes = 0;
      try {
        bytes = fs.statSync(filePath).size || 0;
      } catch {}
      const reasons = [];
      if (["mov", "avi", "wmv"].includes(ext)) {
        reasons.push(`当前为 .${ext.toUpperCase()} 封装格式`);
      }
      if (bytes > 45 * 1024 * 1024) {
        reasons.push(`文件体积较大（${(bytes / 1024 / 1024).toFixed(1)} MB）`);
      }
      if ((ext === "mp4" || ext === "webm") && contents && !contents.isDestroyed() && url) {
        const dims = await contents.executeJavaScript(`new Promise(resolve => {
          const v = document.createElement("video");
          v.preload = "metadata";
          v.muted = true;
          const done = (w, h) => {
            clearTimeout(t);
            v.onloadedmetadata = null;
            v.onerror = null;
            v.removeAttribute("src");
            v.load();
            resolve({ w: w || 0, h: h || 0 });
          };
          const t = setTimeout(() => done(0, 0), 3000);
          v.onloadedmetadata = () => done(v.videoWidth, v.videoHeight);
          v.onerror = () => done(0, 0);
          v.src = ${JSON.stringify(url)};
          v.load();
        })`).catch(() => ({ w: 0, h: 0 }));
        if (dims && (dims.w > 2560 || dims.h > 1440)) {
          reasons.push(`分辨率过高（${dims.w}×${dims.h}）`);
        }
      }
      if (!reasons.length) return "";
      return `核显兼容提醒：${reasons.join("、")}，部分核显电脑可能解码吃力或掉帧，建议转为 1080p H.264 MP4。`;
    } catch {
      return "";
    }
  }

  function materialReferences(config) {
    const sources = new Map();
    const paths = new Map();
    const add = (file, use, name) => {
      if (!file) return;
      const identity = materialPathKey(file, path);
      if (!paths.has(identity)) paths.set(identity, file);
      file = paths.get(identity);
      if (!sources.has(file)) sources.set(file, { uses: [], name: name || path.basename(file) });
      if (use) sources.get(file).uses.push(use);
    };
    add(config.startupVideo, "启动视频", config.startupVideoName);
    const bootCfg = normalizeBootOverlayConfig(config.bootOverlay);
    for (const appEntry of listAllOverlayApps(bootCfg)) {
      if (appEntry.videoMode === "custom" && appEntry.videoPath) {
        add(appEntry.videoPath, `${appEntry.label} · 启动视频`, appEntry.videoName);
      }
    }
    add(config.skin.customBackground, "当前外观");
    add(config.skinUndo?.before?.customBackground, "换肤撤回");
    for (const entry of config.themeLibrary || []) add(entry.wallpaper, "主题 · " + entry.name);
    for (const entry of config.themeTrash || []) add(entry.wallpaper, "回收站 · " + entry.name);
    const recovery = config.backupRecovery?.settings;
    for(const item of [...(config.studioSuites||[]),...(config.studioHistory||[]),...(recovery?.studioSuites||[]),{name:"回退",settings:recovery}]) {
      const profile=item.settings;
      if(!profile) continue;
      const label=item.name || "历史记录";
      add(profile.skin?.customBackground,label+" · 外观");
      add(profile.startupVideo,label+" · 启动视频");
      for(const entry of listAllOverlayApps(normalizeBootOverlayConfig(profile.bootOverlay))) {
        if(entry.videoPath) add(entry.videoPath,label+" · "+entry.label+" · 启动视频");
      }
    }
    add(recovery?.startupVideo, "恢复前的启动视频", recovery?.startupVideoName);
    add(recovery?.skin?.customBackground, "恢复前的外观");
    add(recovery?.skinUndo?.before?.customBackground, "恢复前的换肤撤回");
    return { sources, add };
  }

  function managedMaterialFiles() {
    const files = new Set();
    for (const name of ["local-media", "theme-media"]) {
      const folder = path.join(path.dirname(configPath), name);
      try {
        const info = fs.lstatSync(folder);
        if (!info.isDirectory() || info.isSymbolicLink()) continue;
        for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
          if (entry.isFile() && (
            Object.hasOwn(wallpaperMimeByExt, path.extname(entry.name).toLowerCase()) ||
            isNativeOverlayVideoPath(entry.name)
          )) {
            files.add(path.join(folder, entry.name));
          }
        }
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
    return files;
  }

  return {
    getFileMtimeMs,
    getImageDataUrl,
    compressOversizedImageBuffer,
    compressOversizedImageFile,
    copyLocalMedia,
    canDecodeVideo,
    probeVideoCompatibility,
    materialReferences,
    managedMaterialFiles,
    materialPathKey: (file) => materialPathKey(file, path),
    relinkMaterialSettings: (settings, original, media) => relinkMaterialSettings(settings, original, media, path),
    sameMaterial: (first, second) => sameMaterial(first, second, path)
  };
}

module.exports = {
  matchesMediaSignature,
  materialPathKey,
  sameMaterial,
  relinkMaterialSettings,
  createMediaManager
};
