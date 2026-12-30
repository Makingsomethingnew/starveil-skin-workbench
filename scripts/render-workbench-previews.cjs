"use strict";

// Run in Electron during local packaging. No media is read from user settings.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { pathToFileURL } = require("node:url");
const root = path.resolve(__dirname, "..");
const output = path.join(root, "electron", "previews");
const manifest = path.join(output, "index.json");
const scratch = fs.mkdtempSync(path.join(app.getPath("temp"), "starveil-thumbs-"));
app.setPath("userData", scratch);
app.disableHardwareAcceleration();

// Serialized into an isolated, local, empty renderer with no Node integration.
async function capture(url, video) {
  const media = document.createElement(video ? "video" : "img");
  let timer;
  try {
    await Promise.race([
      new Promise((resolve, reject) => {
        media.onerror = () => reject(Error("Cannot load local media"));
        if (video) {
          media.muted = true;
          media.onloadedmetadata = () => { media.currentTime = Math.min(1.1, media.duration * .25); };
          media.onseeked = resolve;
        } else media.onload = resolve;
        media.src = url;
      }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(Error("Preview timeout")), 12000); })
    ]);
    const width = media.naturalWidth || media.videoWidth;
    const height = media.naturalHeight || media.videoHeight;
    if (!width || !height) throw Error("Empty media frame");
    const canvas = document.createElement("canvas");
    const ratio = Math.min(1, 480 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    const ctx = canvas.getContext("2d");
    let stage = null;
    if (!video && width > 1120) {
      const w = canvas.width, h = canvas.height;
      canvas.width = 1120;
      canvas.height = Math.max(1,Math.round(height * 1120 / width));
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(media,0,0,canvas.width,canvas.height);
      stage = canvas.toDataURL("image/webp",.89);
      canvas.width = w;
      canvas.height = h;
    }
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(media, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL("image/webp", .86);
    canvas.width = canvas.height = 16;
    ctx.drawImage(media, 0, 0, 16, 16);
    const pixels = ctx.getImageData(0, 0, 16, 16).data;
    let dark = 0, green = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      if (r * .21 + g * .72 + b * .07 < 75) dark++;
      if (g > r * 1.18 && g > b * 1.1 && g > 40) green++;
    }
    return { width, height, image, stage, dark: dark > 154, green: green > 45 };
  } finally {
    clearTimeout(timer);
    media.removeAttribute("src");
    if (video) media.load();
  }
}

async function build() {
  const win = new BrowserWindow({ show: false, webPreferences: {
    sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false
  }});
  const page = path.join(scratch,"capture.html");
  fs.writeFileSync(page, "<!doctype html><title>Local media</title>");
  await win.loadFile(page);
  fs.mkdirSync(output, { recursive: true });
  const files = ["assets/startup-video.mp4", "assets/startup-video-alternate.mp4",
    "skin/codex-sakura-background.webp", "skin/space-elevator.webp",
    "skin/planetary-engine.webp", "skin/moss-lens.webp",
    ...fs.readdirSync(path.join(root, "wallpapers")).filter(n => /\.(webp|jpe?g|png)$/i.test(n)).sort().map(n => "wallpapers/" + n)];
  let previous = {};
  try { previous = JSON.parse(fs.readFileSync(manifest, "utf8")); } catch {}
  const index = {};
  let generated = 0;
  for (const name of files) {
    const file = path.join(root, name);
    const key = crypto.createHash("sha256").update("webp480-v1").update(fs.readFileSync(file)).digest("hex");
    const target = name.startsWith("assets/") ? path.basename(name, ".mp4") + ".webp" : key.slice(0, 18) + ".webp";
    const dest = path.join(output, target);
    const old = previous[name];
    const stageFile = key.slice(0,18)+"-1120.webp";
    const stageDest = path.join(output,stageFile);
    const hasStage = name.endsWith(".mp4") || old?.width<=1120 ||
      (old?.stage===stageFile && fs.existsSync(stageDest) &&
       old.stageDigest===crypto.createHash("sha256").update(fs.readFileSync(stageDest)).digest("hex"));
    if (old?.key === key && old.file === target && hasStage && fs.existsSync(dest) &&
        old.digest === crypto.createHash("sha256").update(fs.readFileSync(dest)).digest("hex")) {
      index[name] = old;
      continue;
    }
    const url = JSON.stringify(pathToFileURL(file).href);
    const { image, stage, ...metadata } = await win.webContents.executeJavaScript(
      "(" + capture.toString() + ")(" + url + "," + name.endsWith(".mp4") + ")"
    );
    if (!image.startsWith("data:image/webp;base64,")) throw Error("Unexpected preview encoding");
    const bytes = Buffer.from(image.split(",")[1], "base64");
    fs.writeFileSync(dest, bytes);
    if(stage){
      if(!stage.startsWith("data:image/webp;base64,"))throw Error("Unexpected preview encoding");
      const middle=Buffer.from(stage.split(",")[1],"base64");
      fs.writeFileSync(stageDest,middle);
      metadata.stage=stageFile;
      metadata.stageDigest=crypto.createHash("sha256").update(middle).digest("hex");
    }
    index[name] = { ...metadata, key, file: target, digest: crypto.createHash("sha256").update(bytes).digest("hex") };
    generated++;
  }
  const json = JSON.stringify(index, null, 2) + "\n";
  if (json !== JSON.stringify(previous, null, 2) + "\n") fs.writeFileSync(manifest, json);
  console.log("Previews:", files.length, "generated:", generated);
}
app.whenReady().then(build).then(() => app.exit(0), err => { console.error(err); app.exit(1); });
