"use strict";

const nodeCrypto = require("crypto");
const nodeFs = require("fs");
const nodePath = require("path");

/**
 * Parse a semantic version tag like "v1.1.0" or "1.1.0" into [major, minor, patch].
 */
function parseSemverTag(tag) {
  const match = /^v?(\d{1,8})\.(\d{1,8})\.(\d{1,8})$/.exec(String(tag || "").trim());
  return match ? match.slice(1).map(Number) : null;
}

/**
 * Compare two semver tags; returns 1 if latest > installed, -1 if latest < installed, 0 if equal, null if invalid.
 */
function compareSemverTags(latestTag, installedTag) {
  const latest = parseSemverTag(latestTag);
  const installed = parseSemverTag(installedTag);
  if (!latest || !installed) return null;
  for (let i = 0; i < 3; i++) {
    if (latest[i] > installed[i]) return 1;
    if (latest[i] < installed[i]) return -1;
  }
  return 0;
}

/**
 * Extract the expected lowercase SHA-256 hex digest for a release asset from GitHub metadata or release body.
 */
function extractReleaseAssetSha256(asset, fullReleaseBody) {
  if (typeof asset?.digest === "string") {
    const match = /^sha256:([a-f\d]{64})$/i.exec(asset.digest.trim());
    if (match) return match[1].toLowerCase();
  }
  if (typeof asset?.name === "string" && typeof fullReleaseBody === "string" && fullReleaseBody) {
    for (const line of fullReleaseBody.split(/\r?\n/)) {
      if (!line.includes(asset.name)) continue;
      const match = /\b([a-f\d]{64})\b/i.exec(line);
      if (match) return match[1].toLowerCase();
    }
  }
  return "";
}

const ALLOWED_RELEASE_DOWNLOAD_HOSTS = new Set([
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "github-releases.githubusercontent.com"
]);

/**
 * Verify that an update download or final redirect URL uses HTTPS on an official GitHub release host.
 */
function isAllowedReleaseDownloadUrl(rawUrl, channel) {
  try {
    const parsed = new URL(String(rawUrl || ""));
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_RELEASE_DOWNLOAD_HOSTS.has(host)) return false;
    if (host === "github.com") {
      return parsed.pathname.startsWith(`/${channel}/releases/download/`);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Select the preferred official GitHub release asset matching installer vs portable runtime.
 */
function selectPreferredReleaseAsset(assets, { channel, isPortable = false } = {}) {
  const list = Array.isArray(assets) ? assets : [];
  const downloadPrefix = `https://github.com/${channel}/releases/download/`;
  const validAssets = list.filter((item) =>
    typeof item?.name === "string" &&
    typeof item?.browser_download_url === "string" &&
    item.browser_download_url.startsWith(downloadPrefix)
  );
  return (isPortable
    ? validAssets.find((a) => /-win-x64\.exe$/i.test(a.name) && !a.name.includes("安装版"))
    : validAssets.find((a) => a.name.includes("安装版") && /-win-x64\.exe$/i.test(a.name)))
    || validAssets.find((a) => /-win-x64\.exe$/i.test(a.name))
    || validAssets.find((a) => /-win-x64\.zip$/i.test(a.name))
    || null;
}

/**
 * Create the GitHub Release update checker, verified downloader, and safe installer launcher.
 */
function createUpdateController({
  channel = "Makingsomethingnew/starveil-skin-workbench",
  app,
  dialog,
  shell,
  fs = nodeFs,
  path = nodePath,
  crypto = nodeCrypto,
  loadConfig,
  saveConfig,
  getWindow,
  getFileMtimeMs,
  stopBootOverlayDaemon,
  fetchImpl = globalThis.fetch
}) {
  let latestVerifiedRelease = null;
  let lastDownloadedInstallerPath = "";
  let installerDigest = "";

  async function fetchLatestRelease() {
    let response;
    try {
      response = await fetchImpl(`https://api.github.com/repos/${channel}/releases/latest`, {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "StarveilWorkbench" },
        signal: AbortSignal.timeout(8000),
        redirect: "error"
      });
    } catch {
      return { state: "network" };
    }
    if (!response.ok) {
      if (response.status === 404) return { state: "missing" };
      if (response.status === 429 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0")) {
        return { state: "limited" };
      }
      return { state: "unavailable" };
    }
    const releaseData = await response.json().catch(() => null);
    const version = releaseData?.tag_name;
    const fullBody = typeof releaseData?.body === "string" ? releaseData.body : "";
    const notes = fullBody.trim().slice(0, 1500);
    const publishedAt = typeof releaseData?.published_at === "string" ? releaseData.published_at : "";
    const installedVersion = app.getVersion();
    const cmp = compareSemverTags(version, installedVersion);
    if (cmp === null) return { state: "unavailable" };
    const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
    const preferred = selectPreferredReleaseAsset(releaseData?.assets, { channel, isPortable });
    const result = {
      state: cmp > 0 ? "available" : "current",
      version,
      notes,
      publishedAt,
      downloadUrl: preferred?.browser_download_url || "",
      downloadName: preferred?.name || "",
      downloadSize: Number.isFinite(preferred?.size) ? preferred.size : 0,
      downloadSha256: preferred ? extractReleaseAssetSha256(preferred, fullBody) : ""
    };
    latestVerifiedRelease = result;
    saveConfig({
      lastUpdateCheck: {
        checkedAt: Date.now(),
        installedVersion,
        result
      }
    });
    return result;
  }

  async function checkSilent(config = loadConfig()) {
    const cached = config.lastUpdateCheck;
    if (cached?.result && cached.installedVersion === app.getVersion() &&
        Date.now() - Number(cached.checkedAt || 0) < 12 * 60 * 60 * 1000) {
      return cached.result;
    }
    return fetchLatestRelease();
  }

  async function downloadUpdate(event, value, config = loadConfig()) {
    const url = String(value?.url || "");
    const downloadPrefix = `https://github.com/${channel}/releases/download/`;
    const trusted = latestVerifiedRelease?.downloadUrl === url
      ? latestVerifiedRelease
      : config.lastUpdateCheck?.result?.downloadUrl === url
        ? config.lastUpdateCheck.result
        : null;
    if (!url.startsWith(downloadPrefix) || !trusted) {
      return { ok: false, error: "下载链接未通过官方版本校验，请重新点击「检查更新」。" };
    }
    const expectedSha256 = typeof trusted.downloadSha256 === "string" ? trusted.downloadSha256.toLowerCase() : "";
    const rawName = path.basename(String(trusted.downloadName || value.name || "").trim()) || "starveil-update-win-x64.exe";
    const safeName = rawName.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
    const choice = await dialog.showSaveDialog(getWindow ? getWindow() : undefined, {
      title: "保存新版安装包",
      defaultPath: path.join(app.getPath("downloads"), safeName),
      filters: [{ name: "安装程序 / 压缩包", extensions: ["exe", "zip"] }]
    });
    if (choice.canceled || !choice.filePath) return { ok: false, canceled: true };
    const destPath = choice.filePath;
    const partPath = destPath + "." + crypto.randomUUID() + ".part";
    try {
      let total=Number(trusted.downloadSize)||0;
      let received=0, lastEmit=0;
      let hasher=crypto.createHash("sha256");
      const handle=await fs.promises.open(partPath,"wx");
      try {
        for(let attempt=0;attempt<3;attempt++){
          if(attempt) await new Promise(resolve=>setTimeout(resolve,400*attempt));
          try {
            const headers={"User-Agent":"StarveilWorkbench","Accept-Encoding":"identity"};
            if(received && expectedSha256) headers.Range="bytes="+received+"-";
            const res=await fetchImpl(url,{headers,redirect:"follow",signal:AbortSignal.timeout(180000)});
            if(!res.ok || !res.body || !isAllowedReleaseDownloadUrl(res.url || url, channel)) throw Error("Download failed");
            if(res.status===206){
              const match=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(res.headers.get("content-range")||"");
              if(!headers.Range||!match||Number(match[1])!==received||(total&&Number(match[3])!==total)) throw Error("Invalid range");
              total=Number(match[3]);
            } else {
              if(received) {await handle.truncate(0);received=0;hasher=crypto.createHash("sha256")}
              total=Number(trusted.downloadSize)||Number(res.headers.get("content-length"))||0;
            }
            for await(const chunk of res.body) {
              const buf=Buffer.from(chunk);
              if(received+buf.length>(total||1024*1024*1024)) throw Error("Size limit");
              let offset=0;
              while(offset<buf.length) {
                const {bytesWritten}=await handle.write(buf,offset,buf.length-offset,received+offset);
                if(!bytesWritten) throw Error("Incomplete write");
                offset+=bytesWritten;
              }
              hasher.update(buf);
              received+=buf.length;
              const now=Date.now();
              if(now-lastEmit>=120 && event?.sender && !event.sender.isDestroyed()){
                lastEmit=now;
                event.sender.send("theme-preview:update-download-progress",{received,total,
                  percent:total?Math.min(99,Math.round(received*100/total)):null});
              }
            }
            if(received && (!total||received===total)) break;
            throw Error("Incomplete download");
          } catch(error) {
            if(attempt===2) throw error;
          }
        }
      } finally {await handle.close()}
      if (total > 0 && received !== total) {
        await fs.promises.unlink(partPath).catch(() => {});
        return { ok: false, error: "安装包下载不完整，请重试或前往发行页下载。" };
      }
      const actualSha256 = hasher.digest("hex").toUpperCase();
      if (expectedSha256 && actualSha256.toLowerCase() !== expectedSha256) {
        await fs.promises.unlink(partPath).catch(() => {});
        return { ok: false, error: "安装包 SHA-256 校验未通过，文件可能已损坏或被篡改，请重试或前往发行页手动下载。" };
      }
      await fs.promises.rename(partPath, destPath);
      const verifiedSha256 = Boolean(expectedSha256);
      const canRunInstaller = verifiedSha256 && /\.exe$/i.test(destPath);
      lastDownloadedInstallerPath = canRunInstaller ? destPath : "";
      installerDigest = canRunInstaller ? expectedSha256 : "";
      if (event?.sender && !event.sender.isDestroyed()) {
        event.sender.send("theme-preview:update-download-progress", {
          received,
          total: total || received,
          percent: 100
        });
      }
      shell.showItemInFolder(destPath);
      return {
        ok: true,
        filePath: destPath,
        verifiedSha256,
        actualSha256,
        canRunInstaller
      };
    } catch {
      await fs.promises.unlink(partPath).catch(() => {});
      return { ok: false, error: "下载新版失败，可点击「打开发行页」前往浏览器下载。" };
    }
  }

  async function lastDownloadedInstallerVerified() {
    const file = lastDownloadedInstallerPath;
    if (!file || !/\.exe$/i.test(file) || !getFileMtimeMs(file)) return {ok:false,error:'安装程序不存在，请重新下载。'};
    const expected = installerDigest;
    try {
      const hash = crypto.createHash("sha256");
      for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
      if (file !== lastDownloadedInstallerPath || expected !== installerDigest || hash.digest("hex") !== expected) {
        return { ok: false, error: "安装包已变更，请重新下载。" };
      }
    } catch {
      return { ok: false, error: "无法复核安装包，请重新下载。" };
    }
    return { file, expected };
  }

  async function runInstaller() {
    if (!installerDigest) return {ok:false,error: '请重新下载并校验安装程序。'};
    const v = await lastDownloadedInstallerVerified();
    if (v.error) return v;
    if (v.file !== lastDownloadedInstallerPath || v.expected !== installerDigest) return {ok:false};
    installerDigest = String();
    const openErr = await shell.openPath(lastDownloadedInstallerPath);
    if (openErr) return { ok: false, error: openErr };
    lastDownloadedInstallerPath = "";

    stopBootOverlayDaemon();
    setTimeout(() => app.quit(), 450);
    return { ok: true, quitting: true };
  }

  return {
    channel,
    fetchLatestRelease,
    checkSilent,
    downloadUpdate,
    runInstaller
  };
}

module.exports = {
  parseSemverTag,
  compareSemverTags,
  extractReleaseAssetSha256,
  isAllowedReleaseDownloadUrl,
  selectPreferredReleaseAsset,
  createUpdateController
};
