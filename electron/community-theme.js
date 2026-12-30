"use strict";

const path = require("path");
const yauzl = require("yauzl");
const { createHash } = require("crypto");
const { matchesMediaSignature } = require("./media-manager");

const MAX_MEDIA_BYTES = 12 * 1024 * 1024;

async function readCommunityWallpaper(filePath) {
  const options = { lazyEntries: true, validateEntrySizes: true };
  const zip = Buffer.isBuffer(filePath)
    ? await yauzl.fromBufferPromise(filePath, options)
    : await yauzl.openPromise(filePath, options);
  let wallpaper = null;
  try {
    if (zip.entryCount > 48) throw new Error("Too many archive entries");
    for await (const entry of zip.eachEntry()) {
      const name = path.posix.basename(entry.fileName);
      if (!/^background\.(png|jpe?g|webp|gif|mp4|webm)$/i.test(name)) continue;
      if (wallpaper || entry.uncompressedSize > MAX_MEDIA_BYTES) throw new Error("Invalid wallpaper count or size");
      const stream = await zip.openReadStreamPromise(entry);
      const chunks = [];
      let length = 0;
      for await (const chunk of stream) {
        length += chunk.length;
        if (length > MAX_MEDIA_BYTES) throw new Error("Wallpaper exceeds size limit");
        chunks.push(chunk);
      }
      if (!length) throw new Error("Empty wallpaper");
      const ext = path.extname(name).toLowerCase();
      const bytes = Buffer.concat(chunks);
      if (!matchesMediaSignature(ext, bytes)) throw new Error("Archive background signature mismatch");
      wallpaper = { ext, bytes };
    }
    if (!wallpaper) throw new Error("Archive does not contain a supported background");
    return wallpaper;
  } finally {
    zip.close();
  }
}

async function readPublicResource(route, maxBytes, progress) {
  const response = await fetch("https://api.dreamskin.cc" + route, {
    redirect: "error", signal: AbortSignal.timeout(15000)
  });
  if (!response.ok || !response.body) throw new Error("Community request failed");
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new Error("Community response exceeds size limit");
    progress?.(size,maxBytes);
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function listCommunity(offset, query) {
  const params = new URLSearchParams({ limit: "20", sort: "recent", offset: String(offset) });
  if (query) params.set("q", query);
  const data = JSON.parse(await readPublicResource("/v1/themes?" + params, 256 * 1024));
  if (!Array.isArray(data.items)) throw new Error("Invalid community catalog");
  const entries = data.items.filter((item) => item && /^ver_[a-z0-9]{8,64}$/.test(item.id)
    && typeof item.name === "string" && typeof item.packageSha256 === "string"
    && /^[\da-f]{64}$/i.test(item.packageSha256)
    && Number.isInteger(item.packageBytes) && item.packageBytes > 0 && item.packageBytes <= 17 * 1024 * 1024);
  return { entries, next: offset + data.items.length, more: data.items.length > 0 && offset + data.items.length < data.total };
}

async function downloadCommunity(entry, progress) {
  const bytes = await readPublicResource("/v1/themes/" + entry.id + "/download", entry.packageBytes, progress);
  if (bytes.length !== entry.packageBytes || createHash("sha256").update(bytes).digest("hex") !== entry.packageSha256.toLowerCase()) {
    throw new Error("Community package integrity mismatch");
  }
  return readCommunityWallpaper(bytes);
}

module.exports = { readCommunityWallpaper, listCommunity, downloadCommunity };
