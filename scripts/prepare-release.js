"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex").toUpperCase();
}

function formatSize(bytes, includeExact = true) {
  const mb = (bytes / (1024 * 1024)).toFixed(1) + " MB";
  return includeExact ? `${mb} (${bytes.toLocaleString("en-US")} B)` : mb;
}

function readProductArtifacts(version) {
  const distDir = path.join(ROOT, require("../package.json").build.directories.output);
  const specs = [
    {
      prefix: "星幕皮肤工作台-安装版-",
      suffix: "-win-x64.exe",
      label: "NSIS 安装包",
      noteFull: "推荐日常使用，支持自定义安装路径、创建桌面快捷方式及开机自启",
      noteShort: "推荐日常使用，支持自定义安装目录、桌面快捷方式及开机自启"
    },
    {
      prefix: "星幕皮肤工作台-",
      suffix: "-win-x64.exe",
      label: "单文件便携版",
      noteFull: "免安装，双击即用（首次运行需短暂解压运行时）",
      noteShort: "免安装，单文件双击即用（首次运行需短暂解压运行时）"
    },
    {
      prefix: "星幕皮肤工作台-",
      suffix: "-win-x64.zip",
      label: "免安装绿色压缩包",
      noteFull: "解压后直接运行目录内主程序，启动最快",
      noteShort: "解压即用，启动最快"
    }
  ];

  return specs.map((spec) => {
    const fileName = `${spec.prefix}${version}${spec.suffix}`;
    const fullPath = path.join(distDir, fileName);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Missing release artifact: ${fullPath}`);
    }
    const bytes = fs.statSync(fullPath).size;
    return {
      ...spec,
      fileName,
      fullPath,
      bytes,
      hash: sha256File(fullPath)
    };
  });
}

function updateDownloadTable(markdown, artifacts, { includeExactBytes, useShortNote }) {
  let updated = markdown;
  for (const item of artifacts) {
    const escapedPrefix = item.prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const escapedSuffix = item.suffix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rowPattern = new RegExp(`^\\| \`${escapedPrefix}\\d+(?:\\.\\d+)+${escapedSuffix}\` \\|.*$`, "m");
    const nextRow = `| \`${item.fileName}\` | ${item.label} | ${formatSize(item.bytes, includeExactBytes)} | \`${item.hash}\` | ${useShortNote ? item.noteShort : item.noteFull} |`;
    if (rowPattern.test(updated)) {
      updated = updated.replace(rowPattern, nextRow);
    }
  }
  return updated;
}

function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const version = pkg.version;
  const artifacts = readProductArtifacts(version);

  const readmePath = path.join(ROOT, "github-upload-source", "README.md");
  if (fs.existsSync(readmePath)) {
    let text = fs.readFileSync(readmePath, "utf8");
    text = text.replace(/## 下载与安装（v[\d.]+）/g, `## 下载与安装（v${version}）`);
    text = updateDownloadTable(text, artifacts, { includeExactBytes: false, useShortNote: true });
    fs.writeFileSync(readmePath, text, "utf8");
  }

  for (const relPath of [
    `RELEASE_NOTES_v${version}.md`,
    path.join("github-upload-source", `RELEASE_NOTES_v${version}.md`)
  ]) {
    const full = path.join(ROOT, relPath);
    if (!fs.existsSync(full)) continue;
    let text = fs.readFileSync(full, "utf8");
    text = updateDownloadTable(text, artifacts, { includeExactBytes: true, useShortNote: false });
    fs.writeFileSync(full, text, "utf8");
  }

  const asarPath = path.join(ROOT, require("../package.json").build.directories.output, "win-unpacked", "resources", "app.asar");
  const asarSize = fs.existsSync(asarPath) ? fs.statSync(asarPath).size : 0;

  console.log(`Prepared release v${version}:`);
  for (const item of artifacts) {
    console.log(`  - ${item.fileName}: ${formatSize(item.bytes, true)} | SHA256=${item.hash}`);
  }
  if (asarSize) console.log(`  - app.asar: ${formatSize(asarSize, true)}`);
}

main();
