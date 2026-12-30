"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const zlib = require("node:zlib");
const { Worker, workerData, parentPort } = require("node:worker_threads");

const FORMAT = "moss-theme-library";
const MAX_BACKUP_BYTES = 128 * 1024 * 1024;
const MAX_FULL_BYTES = 384 * 1024 * 1024;
const MAX_WALLPAPER_BYTES = 12 * 1024 * 1024;
const MAX_FULL_ASSET_BYTES = 150 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
const MAX_ENTRIES = 512;
const MEDIA_EXTENSION = /^\.(png|jpe?g|webp|gif|bmp|mp4|webm)$/i;
const EXTRA_ASSET_EXTENSION = /^\.(png|jpe?g|webp|gif|bmp|mp4|webm|mov|m4v|wmv|avi)$/i;
const VIDEO_ASSET_EXTENSION = /^\.(mp4|webm|mov|m4v|wmv|avi)$/i;
const COMMUNITY_VERSION = /^ver_[a-z0-9]{8,64}$/;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Update(crc, buf, length = buf.length) {
  let c = crc >>> 0;
  for (let i = 0; i < length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return c >>> 0;
}

function crc32Buffer(buf) {
  return (crc32Update(0xffffffff, buf, buf.length) ^ 0xffffffff) >>> 0;
}

function currentDosDateTime() {
  const now = new Date();
  const year = Math.max(1980, now.getFullYear());
  const dosDate = ((year - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  return { dosDate, dosTime };
}

function buildLocalHeader(nameBuf, method, dosTime, dosDate, crc32, compSize, uncompSize) {
  const buf = Buffer.alloc(30);
  buf.writeUInt32LE(0x04034b50, 0);
  buf.writeUInt16LE(20, 4);
  buf.writeUInt16LE(0x0800, 6);
  buf.writeUInt16LE(method, 8);
  buf.writeUInt16LE(dosTime, 10);
  buf.writeUInt16LE(dosDate, 12);
  buf.writeUInt32LE(crc32 >>> 0, 14);
  buf.writeUInt32LE(compSize >>> 0, 18);
  buf.writeUInt32LE(uncompSize >>> 0, 22);
  buf.writeUInt16LE(nameBuf.length, 26);
  buf.writeUInt16LE(0, 28);
  return buf;
}

function buildCentralHeader(entry) {
  const buf = Buffer.alloc(46);
  buf.writeUInt32LE(0x02014b50, 0);
  buf.writeUInt16LE(20, 4);
  buf.writeUInt16LE(20, 6);
  buf.writeUInt16LE(0x0800, 8);
  buf.writeUInt16LE(entry.method, 10);
  buf.writeUInt16LE(entry.dosTime, 12);
  buf.writeUInt16LE(entry.dosDate, 14);
  buf.writeUInt32LE(entry.crc32 >>> 0, 16);
  buf.writeUInt32LE(entry.compSize >>> 0, 20);
  buf.writeUInt32LE(entry.uncompSize >>> 0, 24);
  buf.writeUInt16LE(entry.nameBuf.length, 28);
  buf.writeUInt16LE(0, 30);
  buf.writeUInt16LE(0, 32);
  buf.writeUInt16LE(0, 34);
  buf.writeUInt16LE(0, 36);
  buf.writeUInt32LE(0, 38);
  buf.writeUInt32LE(entry.lfhOffset >>> 0, 42);
  return buf;
}

function buildEocdRecord(entryCount, cdSize, cdOffset) {
  const buf = Buffer.alloc(22);
  buf.writeUInt32LE(0x06054b50, 0);
  buf.writeUInt16LE(0, 4);
  buf.writeUInt16LE(0, 6);
  buf.writeUInt16LE(entryCount, 8);
  buf.writeUInt16LE(entryCount, 10);
  buf.writeUInt32LE(cdSize >>> 0, 12);
  buf.writeUInt32LE(cdOffset >>> 0, 16);
  buf.writeUInt16LE(0, 20);
  return buf;
}

async function readFullAsset(file, pattern, maxBytes) {
  if (!file) return null;
  const ext = path.extname(file).toLowerCase();
  const size = (await fs.stat(file)).size;
  if (!pattern.test(ext) || size === 0 || size > maxBytes) throw new Error("完整备份的当前素材无效或过大。");
  return { ext, file, size };
}

// Every full chunk is divisible by three, so only the final chunk has padding.
async function streamBackup(handle, backup, limit) {
  let total = 0;
  async function put(text) {
    total += Buffer.byteLength(text);
    if (total > limit) throw new Error("备份超过大小上限。");
    await handle.writeFile(text);
  }
  const chunk = Buffer.allocUnsafe(192 * 1024);
  async function asset(item) {
    if (!item) return put("null");
    await put('{"ext":' + JSON.stringify(item.ext) + ',"data":"');
    const input = await fs.open(item.file, "r");
    try {
      const initial = await input.stat();
      if (initial.size !== item.size) throw new Error("备份期间素材发生变化。");
      for (let remaining = item.size; remaining > 0;) {
        const length = Math.min(remaining, chunk.length);
        let offset = 0;
        while (offset < length) {
          const { bytesRead } = await input.read(chunk, offset, length - offset, null);
          if (!bytesRead) throw new Error("备份期间素材被截断。");
          offset += bytesRead;
        }
        await put(chunk.toString("base64", 0, length));
        remaining -= length;
      }
      const final = await input.stat();
      if (final.size !== initial.size || final.mtimeMs !== initial.mtimeMs) throw new Error("备份期间素材发生变化。");
    } finally { await input.close(); }
    await put('"}');
  }
  const { media, workbench, ...header } = backup;
  await put(JSON.stringify(header).slice(0, -1) + ',"media":[');
  for (let i = 0; i < media.length; i++) {
    if (i) await put(",");
    await asset(media[i]);
  }
  await put("]");
  if (workbench) {
    await put(',"workbench":{"preferences":' + JSON.stringify(workbench.preferences) + ',"wallpaper":');
    await asset(workbench.wallpaper);
    await put(',"video":');
    await asset(workbench.video);
    await put(',"extras":[');
    for (let i = 0; i < workbench.extras.length; i++) {
      if (i) await put(",");
      await asset(workbench.extras[i]);
    }
    await put("]");
    await put("}");
  }
  await put("}");
}

async function writeZipBackup(handle, backup, limit) {
  let cursor = 0;
  const cdEntries = [];
  const { dosDate, dosTime } = currentDosDateTime();
  const chunk = Buffer.allocUnsafe(192 * 1024);

  async function writeAtCursor(buf) {
    if (cursor + buf.length > limit) throw new Error("备份超过大小上限。");
    let offset = 0;
    while (offset < buf.length) {
      const { bytesWritten } = await handle.write(buf, offset, buf.length - offset, cursor + offset);
      offset += bytesWritten;
    }
    cursor += buf.length;
  }

  async function addBufferEntry(zipPath, rawBuf, compress) {
    const nameBuf = Buffer.from(zipPath, "utf8");
    const method = compress ? 8 : 0;
    const payload = compress ? zlib.deflateRawSync(rawBuf) : rawBuf;
    const crc32 = crc32Buffer(rawBuf);
    const lfhOffset = cursor;
    await writeAtCursor(buildLocalHeader(nameBuf, method, dosTime, dosDate, crc32, payload.length, rawBuf.length));
    await writeAtCursor(nameBuf);
    await writeAtCursor(payload);
    cdEntries.push({
      nameBuf,
      method,
      dosTime,
      dosDate,
      crc32,
      compSize: payload.length,
      uncompSize: rawBuf.length,
      lfhOffset
    });
  }

  async function addFileEntry(zipPath, item) {
    if (!item) return null;
    if (item.ext === ".bmp") {
      const rawBuf = await fs.readFile(item.file);
      if (rawBuf.length !== item.size) throw new Error("备份期间素材发生变化。");
      await addBufferEntry(zipPath, rawBuf, true);
      return { ext: item.ext, path: zipPath, size: item.size };
    }
    const nameBuf = Buffer.from(zipPath, "utf8");
    const lfhOffset = cursor;
    await writeAtCursor(buildLocalHeader(nameBuf, 0, dosTime, dosDate, 0, item.size, item.size));
    await writeAtCursor(nameBuf);
    let crc = 0xffffffff;
    const input = await fs.open(item.file, "r");
    try {
      const initial = await input.stat();
      if (initial.size !== item.size) throw new Error("备份期间素材发生变化。");
      for (let remaining = item.size; remaining > 0;) {
        const length = Math.min(remaining, chunk.length);
        let offset = 0;
        while (offset < length) {
          const { bytesRead } = await input.read(chunk, offset, length - offset, null);
          if (!bytesRead) throw new Error("备份期间素材被截断。");
          offset += bytesRead;
        }
        crc = crc32Update(crc, chunk, length);
        await writeAtCursor(chunk.subarray(0, length));
        remaining -= length;
      }
      const final = await input.stat();
      if (final.size !== initial.size || final.mtimeMs !== initial.mtimeMs) throw new Error("备份期间素材发生变化。");
    } finally {
      await input.close();
    }
    const crc32 = (crc ^ 0xffffffff) >>> 0;
    const crcBuf = Buffer.allocUnsafe(4);
    crcBuf.writeUInt32LE(crc32, 0);
    await handle.write(crcBuf, 0, 4, lfhOffset + 14);
    cdEntries.push({
      nameBuf,
      method: 0,
      dosTime,
      dosDate,
      crc32,
      compSize: item.size,
      uncompSize: item.size,
      lfhOffset
    });
    return { ext: item.ext, path: zipPath, size: item.size };
  }

  const mediaManifest = [];
  for (let i = 0; i < backup.media.length; i++) {
    const item = backup.media[i];
    if (!item) {
      mediaManifest.push(null);
      continue;
    }
    mediaManifest.push(await addFileEntry(`media/${i}${item.ext}`, item));
  }

  let workbenchManifest = null;
  if (backup.workbench) {
    const wb = backup.workbench;
    const wallpaperRef = wb.wallpaper ? await addFileEntry(`workbench/wallpaper${wb.wallpaper.ext}`, wb.wallpaper) : null;
    const videoRef = wb.video ? await addFileEntry(`workbench/video${wb.video.ext}`, wb.video) : null;
    const extrasRef = [];
    for (let i = 0; i < wb.extras.length; i++) {
      const ex = wb.extras[i];
      extrasRef.push(ex ? await addFileEntry(`workbench/extras/${i}${ex.ext}`, ex) : null);
    }
    workbenchManifest = {
      preferences: wb.preferences,
      wallpaper: wallpaperRef,
      video: videoRef,
      extras: extrasRef
    };
  }

  const manifestJson = Buffer.from(JSON.stringify({
    format: FORMAT,
    version: 3,
    opacityPreset: backup.opacityPreset,
    entries: backup.entries,
    media: mediaManifest,
    workbench: workbenchManifest
  }), "utf8");
  await addBufferEntry("manifest.json", manifestJson, true);

  const cdOffset = cursor;
  for (const entry of cdEntries) {
    await writeAtCursor(buildCentralHeader(entry));
    await writeAtCursor(entry.nameBuf);
  }
  const cdSize = cursor - cdOffset;
  await writeAtCursor(buildEocdRecord(cdEntries.length, cdSize, cdOffset));
}

async function writeLibraryBackup(file, library, opacityPreset, normalizePreset, full) {
  if (library.length > MAX_ENTRIES) throw new Error("备份最多支持 512 套皮肤。");
  const isZip = path.extname(file).toLowerCase() === ".zip";
  const media = [];
  const entries = [];
  const wallpaperIndexes = new Map();
  let mediaLength = 0;
  for (const item of library) {
    const preset = normalizePreset(item.preset);
    if (!preset || typeof item.name !== "string") throw new Error("皮肤库中存在无法识别的主题。");
    let wallpaper = null;
    if (item.wallpaper) {
      if (!wallpaperIndexes.has(item.wallpaper)) {
        let index = null;
        const ext = path.extname(item.wallpaper).toLowerCase();
        const stat = MEDIA_EXTENSION.test(ext) ? await fs.stat(item.wallpaper).catch((error) => {
          if (error.code !== "ENOENT") throw error;
          return null;
        }) : null;
        if (stat?.isFile() && stat.size > 0) {
          if (stat.size > MAX_WALLPAPER_BYTES) throw new Error("单份壁纸不能超过 12 MB。");
          const limit = MAX_BACKUP_BYTES - 1024 * 1024;
          const encodedLen = isZip ? stat.size : Math.ceil(stat.size / 3) * 4;
          if (mediaLength + encodedLen > limit) throw new Error("皮肤备份不能超过 128 MB。");
          mediaLength += encodedLen;
          index = media.push({ ext, file: item.wallpaper, size: stat.size }) - 1;
        }
        wallpaperIndexes.set(item.wallpaper, index);
      }
      wallpaper = wallpaperIndexes.get(item.wallpaper);
    }
    entries.push({
      name: item.name, preset, favorite: item.favorite === true,
      communityId: COMMUNITY_VERSION.test(item.communityId || "") ? item.communityId : undefined,
      wallpaper, missingWallpaper: Boolean(item.wallpaper && wallpaper === null)
    });
  }
  const backup = { format: FORMAT, version: 1, opacityPreset, entries, media };
  if (full) {
    const { wallpaper, video, extraFiles = [], ...preferences } = full;
    backup.version = 2;
    if (extraFiles.length > 380) throw Error("套装素材过多");
    const extras = [];
    for (const source of extraFiles) {
      extras.push(await readFullAsset(source, EXTRA_ASSET_EXTENSION, MAX_FULL_ASSET_BYTES));
    }
    backup.workbench = {
      preferences,
      extras,
      wallpaper: await readFullAsset(wallpaper, MEDIA_EXTENSION, MAX_WALLPAPER_BYTES),
      video: await readFullAsset(video, VIDEO_ASSET_EXTENSION, MAX_FULL_ASSET_BYTES)
    };
  }
  const staged = file + "." + randomUUID() + ".tmp";
  try {
    const handle = await fs.open(staged, "wx");
    try {
      const limit = full ? MAX_FULL_BYTES : MAX_BACKUP_BYTES;
      if (isZip) await writeZipBackup(handle, backup, limit);
      else await streamBackup(handle, backup, limit);
    } finally {
      await handle.close();
    }
    await fs.rename(staged, file);
  } catch (error) {
    await fs.unlink(staged).catch(() => {});
    throw error;
  }
  return { count: entries.length, missing: entries.filter((entry) => entry.missingWallpaper).length };
}

function isAllowedZipEntryName(name) {
  if (typeof name !== "string" || !name || name.includes("\\") || name.includes("\0") || name.startsWith("/") || name.includes("..")) {
    return false;
  }
  if (name === "manifest.json") return true;
  if (/^media\/(?:0|[1-9]\d*)\.(png|jpe?g|webp|gif|bmp|mp4|webm)$/i.test(name)) return true;
  if (/^workbench\/wallpaper\.(png|jpe?g|webp|gif|bmp|mp4|webm)$/i.test(name)) return true;
  if (/^workbench\/video\.(mp4|webm|mov|m4v|wmv|avi)$/i.test(name)) return true;
  if (/^workbench\/extras\/(?:0|[1-9]\d*)\.(png|jpe?g|webp|gif|bmp|mp4|webm|mov|m4v|wmv|avi)$/i.test(name)) return true;
  return false;
}

function validateAndNormalizeEntries(rawEntries, mediaLength, normalizePreset) {
  return rawEntries.map((item) => {
    const preset = normalizePreset(item?.preset);
    const name = typeof item?.name === "string" ? item.name.trim().slice(0, 60) : "";
    const wallpaper = item?.wallpaper;
    if (!preset || !name || (wallpaper !== null &&
        (!Number.isInteger(wallpaper) || wallpaper < 0 || wallpaper >= mediaLength))) {
      throw new Error("备份中的主题设置无效。");
    }
    return {
      name,
      preset,
      wallpaper,
      favorite: item.favorite === true,
      communityId: COMMUNITY_VERSION.test(item.communityId || "") ? item.communityId : undefined,
      missingWallpaper: item.missingWallpaper === true && wallpaper === null
    };
  });
}

async function readZipBackup(file, normalizePreset, normalizeOpacityPreset) {
  const handle = await fs.open(file, "r");
  try {
    const stat = await handle.stat();
    if (stat.size < 22 || stat.size > MAX_FULL_BYTES) throw new Error("备份大小超出范围。");

    const tailLen = Math.min(stat.size, 65557);
    const tail = Buffer.allocUnsafe(tailLen);
    await handle.read(tail, 0, tailLen, stat.size - tailLen);
    let eocdPos = -1;
    for (let pos = tailLen - 22; pos >= 0; pos--) {
      if (tail.readUInt32LE(pos) === 0x06054b50 && tail.readUInt16LE(pos + 20) === tailLen - pos - 22) {
        eocdPos = pos;
        break;
      }
    }
    if (eocdPos < 0) throw new Error("无法识别此压缩备份结构。");

    const eocdOffset = stat.size - tailLen + eocdPos;
    const entryCount = tail.readUInt16LE(eocdPos + 10);
    const cdSize = tail.readUInt32LE(eocdPos + 12);
    const cdOffset = tail.readUInt32LE(eocdPos + 16);
    if (entryCount > MAX_ENTRIES + 400 || cdSize > 4 * 1024 * 1024 || cdOffset + cdSize !== eocdOffset) {
      throw new Error("压缩备份目录无效或超出限制。");
    }

    const cdBuf = Buffer.allocUnsafe(cdSize);
    await handle.read(cdBuf, 0, cdSize, cdOffset);
    const index = new Map();
    let cdPos = 0;
    for (let i = 0; i < entryCount; i++) {
      if (cdPos + 46 > cdSize || cdBuf.readUInt32LE(cdPos) !== 0x02014b50) {
        throw new Error("压缩备份索引损坏。");
      }
      const flags = cdBuf.readUInt16LE(cdPos + 8);
      const method = cdBuf.readUInt16LE(cdPos + 10);
      const crc32 = cdBuf.readUInt32LE(cdPos + 16);
      const compSize = cdBuf.readUInt32LE(cdPos + 20);
      const uncompSize = cdBuf.readUInt32LE(cdPos + 24);
      const nameLen = cdBuf.readUInt16LE(cdPos + 28);
      const extraLen = cdBuf.readUInt16LE(cdPos + 30);
      const commentLen = cdBuf.readUInt16LE(cdPos + 32);
      const lfhOffset = cdBuf.readUInt32LE(cdPos + 42);
      if (cdPos + 46 + nameLen + extraLen + commentLen > cdSize) {
        throw new Error("压缩备份索引越界。");
      }
      const name = cdBuf.toString("utf8", cdPos + 46, cdPos + 46 + nameLen);
      if ((flags & 1) !== 0 || (method !== 0 && method !== 8) || !isAllowedZipEntryName(name) || index.has(name)) {
        throw new Error("压缩备份包含不受支持的条目。");
      }
      index.set(name, { method, crc32, compSize, uncompSize, lfhOffset });
      cdPos += 46 + nameLen + extraLen + commentLen;
    }

    async function readEntryBuffer(entryName, maxBytes) {
      const meta = index.get(entryName);
      if (!meta || meta.uncompSize <= 0 || meta.uncompSize > maxBytes ||
          meta.compSize > maxBytes + Math.ceil(maxBytes * 0.01) + 4096) {
        throw new Error("备份中的资源缺失或超出大小限制。");
      }
      const lfh = Buffer.allocUnsafe(30);
      if (meta.lfhOffset + 30 > cdOffset) throw new Error("压缩备份头越界。");
      await handle.read(lfh, 0, 30, meta.lfhOffset);
      if (lfh.readUInt32LE(0) !== 0x04034b50) throw new Error("压缩备份文件头无效。");
      const nameLen = lfh.readUInt16LE(26);
      const extraLen = lfh.readUInt16LE(28);
      const payloadOffset = meta.lfhOffset + 30 + nameLen + extraLen;
      if (payloadOffset + meta.compSize > cdOffset) throw new Error("压缩备份内容越界。");

      const raw = Buffer.allocUnsafe(meta.compSize);
      let readOff = 0;
      while (readOff < meta.compSize) {
        const { bytesRead } = await handle.read(raw, readOff, meta.compSize - readOff, payloadOffset + readOff);
        if (!bytesRead) throw new Error("压缩备份读取被截断。");
        readOff += bytesRead;
      }
      const out = meta.method === 0
        ? (meta.compSize === meta.uncompSize ? raw : (() => { throw new Error("压缩备份长度不匹配。"); })())
        : zlib.inflateRawSync(raw, { maxOutputLength: maxBytes });
      if (out.length !== meta.uncompSize || crc32Buffer(out) !== meta.crc32) {
        throw new Error("压缩备份校验和失败。");
      }
      return out;
    }

    const manifestBuf = await readEntryBuffer("manifest.json", MAX_MANIFEST_BYTES);
    const data = JSON.parse(manifestBuf.toString("utf8"));
    if (data?.format !== FORMAT || data.version !== 3 || !Array.isArray(data.entries) ||
        data.entries.length > MAX_ENTRIES || !Array.isArray(data.media) || data.media.length > MAX_ENTRIES) {
      throw new Error("无法识别此皮肤备份。");
    }
    if (!data.workbench && stat.size > MAX_BACKUP_BYTES) throw new Error("皮肤备份不能超过 128 MB。");

    const media = [];
    for (let i = 0; i < data.media.length; i++) {
      const ref = data.media[i];
      if (ref === null) {
        media.push(null);
        continue;
      }
      if (!ref || typeof ref.ext !== "string" || !MEDIA_EXTENSION.test(ref.ext) ||
          ref.path !== `media/${i}${ref.ext.toLowerCase()}`) {
        throw new Error("备份中的壁纸索引无效。");
      }
      const bytes = await readEntryBuffer(ref.path, MAX_WALLPAPER_BYTES);
      media.push({ ext: ref.ext.toLowerCase(), bytes });
    }

    const entries = validateAndNormalizeEntries(data.entries, media.length, normalizePreset);
    let workbench = null;
    if (data.workbench) {
      const wb = data.workbench;
      if (!wb.preferences || typeof wb.preferences !== "object" || Array.isArray(wb.preferences)) {
        throw new Error("完整备份缺少工作台设置。");
      }
      async function readWbAsset(ref, expectedPrefix, extPattern, maxBytes) {
        if (ref === null || ref === undefined) return null;
        if (!ref || typeof ref.ext !== "string" || !extPattern.test(ref.ext) ||
            ref.path !== expectedPrefix + ref.ext.toLowerCase()) {
          throw new Error("完整备份包含无效素材引用。");
        }
        const bytes = await readEntryBuffer(ref.path, maxBytes);
        return { ext: ref.ext.toLowerCase(), bytes };
      }
      const rawExtras = Array.isArray(wb.extras) ? wb.extras : [];
      if (rawExtras.length > 380) throw new Error("套装素材过多。");
      const extras = [];
      for (let i = 0; i < rawExtras.length; i++) {
        if (!rawExtras[i]) throw new Error("套装素材无效。");
        extras.push(await readWbAsset(rawExtras[i], `workbench/extras/${i}`, EXTRA_ASSET_EXTENSION, MAX_FULL_ASSET_BYTES));
      }
      workbench = {
        preferences: wb.preferences,
        wallpaper: await readWbAsset(wb.wallpaper, "workbench/wallpaper", MEDIA_EXTENSION, MAX_WALLPAPER_BYTES),
        video: await readWbAsset(wb.video, "workbench/video", VIDEO_ASSET_EXTENSION, MAX_FULL_ASSET_BYTES),
        extras
      };
    }

    return { entries, media, opacityPreset: normalizeOpacityPreset(data.opacityPreset), workbench };
  } finally {
    await handle.close();
  }
}

async function parseBackup(file, normalizePreset, normalizeOpacityPreset) {
  if ((await fs.stat(file)).size > MAX_FULL_BYTES) throw new Error("备份超过大小上限。");
  const source = await fs.readFile(file, "utf8");
  const byteLength = Buffer.byteLength(source);
  if (byteLength > MAX_FULL_BYTES) throw new Error("备份超过大小上限。");
  const data = JSON.parse(source);
  if (data?.format !== FORMAT || ![1, 2].includes(data.version) || !Array.isArray(data.entries) ||
      data.entries.length > MAX_ENTRIES || !Array.isArray(data.media) || data.media.length > MAX_ENTRIES) {
    throw new Error("无法识别此皮肤备份。");
  }
  if (data.version === 1 && byteLength > MAX_BACKUP_BYTES) throw new Error("皮肤备份不能超过 128 MB。");
  const media = data.media.map(({ ext, data: encoded }) => {
    if (typeof ext !== "string" || !MEDIA_EXTENSION.test(ext) || typeof encoded !== "string" ||
        encoded.length > MAX_WALLPAPER_BYTES * 4 / 3 || encoded.length % 4 !== 0 ||
        !/^[A-Za-z\d+/]*={0,2}$/.test(encoded)) throw new Error("备份中的壁纸无效。");
    const bytes = Buffer.from(encoded, "base64");
    if (!bytes.length || bytes.length > MAX_WALLPAPER_BYTES) throw new Error("备份中的壁纸大小无效。");
    return { ext: ext.toLowerCase(), bytes };
  });
  const entries = validateAndNormalizeEntries(data.entries, media.length, normalizePreset);
  const workbench = data.version === 2 ? data.workbench : null;
  if (data.version === 2 && (!workbench?.preferences || typeof workbench.preferences !== "object" ||
      Array.isArray(workbench.preferences))) throw new Error("完整备份缺少工作台设置。");
  function readAsset(asset, pattern, maxBytes) {
    if (asset === null) return null;
    if (!asset || typeof asset.ext !== "string" || !pattern.test(asset.ext) ||
        typeof asset.data !== "string" || asset.data.length > Math.ceil(maxBytes / 3) * 4 ||
        asset.data.length % 4 || !/^[A-Za-z\d+/]*={0,2}$/.test(asset.data)) throw new Error("完整备份包含无效素材。");
    const bytes = Buffer.from(asset.data, "base64");
    if (!bytes.length || bytes.length > maxBytes) throw new Error("完整备份的素材大小无效。");
    return { ext: asset.ext.toLowerCase(), bytes };
  }
  return {
    entries,
    media,
    opacityPreset: normalizeOpacityPreset(data.opacityPreset),
    workbench: workbench && {
      extras: (workbench.extras ?? []).map((item, i) => {
        if (i >= 380 || !item) throw Error("套装素材无效");
        return readAsset(item, EXTRA_ASSET_EXTENSION, MAX_FULL_ASSET_BYTES);
      }),
      preferences: workbench.preferences,
      wallpaper: readAsset(workbench.wallpaper, MEDIA_EXTENSION, MAX_WALLPAPER_BYTES),
      video: readAsset(workbench.video, VIDEO_ASSET_EXTENSION, MAX_FULL_ASSET_BYTES)
    }
  };
}

if (workerData?.starveilBackupFile && parentPort) {
  parseBackup(workerData.starveilBackupFile, (value) => value, (value) => value).then((result) => {
    const assets = [...result.media, ...(result.workbench?.extras || []), result.workbench?.video, result.workbench?.wallpaper].filter(Boolean);
    const transfer = assets.map((a) => a.bytes.buffer).filter((b, i) => b.byteLength === assets[i].bytes.length && b.byteLength >= 8192);
    parentPort.postMessage({ result }, transfer);
  }).catch((error) => parentPort.postMessage({ error: error.message }));
}

async function isZipFile(file) {
  const handle = await fs.open(file, "r");
  try {
    const head = Buffer.allocUnsafe(4);
    const { bytesRead } = await handle.read(head, 0, 4, 0);
    return bytesRead === 4 && head.readUInt32LE(0) === 0x04034b50;
  } finally {
    await handle.close();
  }
}

async function readLibraryBackup(file, normalizePreset, normalizeOpacityPreset) {
  if (await isZipFile(file)) {
    return readZipBackup(file, normalizePreset, normalizeOpacityPreset);
  }
  const result = await new Promise((resolve, reject) => {
    const script = __filename.split(path.sep).map((part) => part === "app.asar" ? "app.asar.unpacked" : part).join(path.sep);
    const worker = new Worker(script, { workerData: { starveilBackupFile: file } });
    worker.once("error", reject);
    worker.once("exit", () => reject(new Error("备份解析线程已退出。")));
    worker.once("message", (msg) => msg.result ? resolve(msg.result) : reject(new Error(msg.error)));
  });
  for (const entry of result.entries) {
    entry.preset = normalizePreset(entry.preset);
    if (!entry.preset) throw new Error("备份中的主题设置无效。");
  }
  result.opacityPreset = normalizeOpacityPreset(result.opacityPreset);
  for (const asset of [...result.media, ...(result.workbench?.extras || []), result.workbench?.video, result.workbench?.wallpaper]) {
    if (asset) asset.bytes = Buffer.from(asset.bytes.buffer, asset.bytes.byteOffset, asset.bytes.byteLength);
  }
  return result;
}

function planLibraryRestore(backup, library) {
  const names = new Set(library.map(({ name }) => name.trim().toLocaleLowerCase()));
  const community = new Set(library.map(({ communityId }) => communityId).filter(Boolean));
  return backup.entries.map((entry) => {
    let name = entry.name;
    for (let index = 1; names.has(name.toLocaleLowerCase()); index++) {
      const suffix = index === 1 ? " · 导入" : " · 导入 " + index;
      name = entry.name.slice(0, 60 - suffix.length) + suffix;
    }
    names.add(name.toLocaleLowerCase());
    const duplicateCommunity = Boolean(entry.communityId && community.has(entry.communityId));
    const communityId = duplicateCommunity ? undefined : entry.communityId;
    if (communityId) community.add(communityId);
    return { ...entry, name, originalName: entry.name, communityId, duplicateCommunity };
  });
}

module.exports = { writeLibraryBackup, readLibraryBackup, planLibraryRestore };
