"use strict";

const fs = require("fs");
const path = require("path");
const { spawn, execFile } = require("child_process");
const { fetchTargets, isEligiblePageTarget } = require("./cdp-client");

function getSystemExe(subPath, fallbackName) {
  const sysRoot = process.env.SystemRoot || process.env.WINDIR || "C:\\Windows";
  const candidate = path.join(sysRoot, "System32", subPath);
  return fs.existsSync(candidate) ? candidate : fallbackName;
}

const POWERSHELL_EXE = getSystemExe(path.join("WindowsPowerShell", "v1.0", "powershell.exe"), "powershell.exe");

function runPowerShell(scriptText, timeoutMs = 10000, extraEnv = null) {
  return new Promise((resolve, reject) => {
    execFile(
      POWERSHELL_EXE,
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", scriptText],
      {
        timeout: timeoutMs,
        windowsHide: true,
        ...(extraEnv ? { env: { ...process.env, ...extraEnv } } : {})
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error((stderr || stdout || err.message || "").trim()));
          return;
        }
        resolve(String(stdout || "").trim());
      }
    );
  });
}

/**
 * 探测 Windows Store / MSIX 版 OpenAI.Codex 包信息
 */
async function discoverCodexTargets() {
  const script = [
    "$env:PSModulePath=Join-Path $PSHOME 'Modules'",
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
    "$results = @()",
    "$packages = Get-AppxPackage -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(OpenAI[.-])?(ChatGPT(-Desktop)?|Codex(_Desktop)?)$' }",
    "foreach ($pkg in $packages) {",
    "  try {",
    "    $manifest = Get-AppxPackageManifest -Package $pkg -ErrorAction Stop",
    "    foreach ($app in $manifest.Package.Applications.Application) {",
    "      $rel = [string]$app.Executable",
    "      if ($rel -notmatch '(^|[\\/])(ChatGPT|Codex)\\.exe$') { continue }",
    "      $exe = Join-Path $pkg.InstallLocation $rel",
    "      $results += [pscustomobject]@{kind='msix'; exe=$exe; family=$pkg.PackageFamilyName; appId=[string]$app.Id; version=[string]$pkg.Version}",
    "    }",
    "  } catch {}",
    "}",
    "foreach ($process in (Get-Process -Name ChatGPT,Codex -ErrorAction SilentlyContinue)) {",
    "  if ($process.Path -and $process.MainWindowHandle -ne 0) { $results += [pscustomobject]@{kind='exe'; exe=$process.Path} }",
    "}",
    "foreach ($root in @('HKCU:\\Software','HKLM:\\Software','HKLM:\\Software\\WOW6432Node')) {",
    "  foreach ($name in @('ChatGPT.exe','Codex.exe')) {",
    "    $key = Get-Item -LiteralPath \"$root\\Microsoft\\Windows\\CurrentVersion\\App Paths\\$name\" -ErrorAction SilentlyContinue",
    "    if ($key) { $results += [pscustomobject]@{kind='exe'; exe=[Environment]::ExpandEnvironmentVariables([string]$key.GetValue('')).Trim('\"')} }",
    "  }",
    "}",
    "ConvertTo-Json -InputObject @($results) -Compress"
  ].join("\n");
  let discovered = [];
  try {
    discovered = JSON.parse(await runPowerShell(script, 8000));
  } catch {}
  const dirs = [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs"),
    process.env.LOCALAPPDATA, process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].filter(Boolean);
  const known = dirs.flatMap(root => [
    ["Codex", "Codex.exe"], ["ChatGPT", "ChatGPT.exe"], ["OpenAI", "ChatGPT", "ChatGPT.exe"],
    ["OpenAI", "Codex", "Codex.exe"], ["openai-codex", "Codex.exe"]
  ].map(parts => ({ kind: "exe", exe: path.join(root, ...parts) })));
  const unique = new Map();
  for (const item of [...discovered, ...known]) {
    if (!isDesktopExecutable(item.exe) || (item.kind === "msix" && (!item.family || !item.appId)) ||
        (item.kind === "exe" && /[\\/]WindowsApps[\\/]/i.test(item.exe))) continue;
    const key = item.exe.toLowerCase();
    if (!unique.has(key)) unique.set(key, item);
  }
  return [...unique.values()];
}

function isDesktopExecutable(file) {
  if (typeof file !== "string" || !/^[a-z]:\\/i.test(file) || !/^(ChatGPT|Codex)\.exe$/i.test(path.basename(file))) return false;
  try { return Boolean(fs.statSync(file, { throwIfNoEntry: false })?.isFile()); }
  catch { return false; }
}

async function resolveCodexTarget(config, options = {}) {
  const custom = config?.codexExecutable;
  if (custom && custom !== "auto") {
    if (!isDesktopExecutable(custom)) return null;
    if (!/[\\/]WindowsApps[\\/]/i.test(custom)) return { kind: "exe", exe: custom };
    return (await discoverCodexTargets()).find(item => item.exe.toLowerCase() === custom.toLowerCase()) || null;
  }
  const cached = config?.cachedCodexTarget;
  if (!options.bypassCache && isDesktopExecutable(cached?.exe) &&
      (cached.kind === "exe" || (cached.kind === "msix" && cached.family && cached.appId))) {
    return { ...cached, fromCache: true };
  }
  return (await discoverCodexTargets())[0] || null;
}

function runCommandChecked(command, args, timeoutMs = 15000, extraEnv = null) {
  return new Promise((resolve, reject) => {
    // 不可使用 detached: true，否则 Windows 上 Invoke-CommandInDesktopPackage 会在控制台分离后静默退出而不激活应用
    const child = spawn(command, args, {
      detached: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      ...(extraEnv ? { env: { ...process.env, ...extraEnv } } : {})
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill();
        } catch (_err) {}
        reject(new Error(`Launch helper timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
    child.on("exit", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve(stdout.trim());
      } else {
        reject(new Error((stderr || stdout || `Exit code ${code}`).trim()));
      }
    });
  });
}

function spawnAndDetach(command, args, options) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(command, args, options);
    } catch (err) {
      reject(err);
      return;
    }

    let didSpawn = false;
    child.once("error", (err) => {
      if (!didSpawn) reject(err);
    });
    child.once("spawn", () => {
      didSpawn = true;
      child.unref();
      resolve(child);
    });
  });
}

/**
 * 以开启本地 CDP 调试端口的方式拉起 Codex Desktop
 */
async function launchCodexWithCdp(targetInfo, port) {
  if (!Number.isInteger(port) || port<1024 || port>65535 || !isDesktopExecutable(targetInfo.exe)) throw Error("客户端或端口无效");
  await require("./client-safety").verifyClient(fs.realpathSync.native(targetInfo.exe));
  if (targetInfo.kind==="msix" && targetInfo.fromCache) {
    const matches=await discoverCodexTargets();
    if (!matches.some(x=>x.exe===targetInfo.exe && x.family===targetInfo.family && x.appId===targetInfo.appId))
      throw Error("客户端安装信息发生变化");
  }
  const debugArgs = `--remote-debugging-port=${Number(port)} --remote-debugging-address=127.0.0.1`;

  if (targetInfo.kind === "msix") {
    const psLaunch = "Invoke-CommandInDesktopPackage -PackageFamilyName $env:STARVEIL_FAMILY -AppId $env:STARVEIL_APPID -Command $env:STARVEIL_EXE -Args $env:STARVEIL_ARGS";

    await runCommandChecked(
      POWERSHELL_EXE,
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", psLaunch],
      15000,
      {
        STARVEIL_FAMILY: String(targetInfo.family || ""),
        STARVEIL_APPID: String(targetInfo.appId || "App"),
        STARVEIL_EXE: String(targetInfo.exe || ""),
        STARVEIL_ARGS: debugArgs
      }
    );
    return;
  }

  await spawnAndDetach(
    targetInfo.exe,
    [
      `--remote-debugging-port=${Number(port)}`,
      "--remote-debugging-address=127.0.0.1"
    ],
    { cwd: path.dirname(targetInfo.exe), detached: true, stdio: "ignore", windowsHide: false }
  );
}

async function matchingDesktopPids(target) {
  if (!target?.exe) return [];
  try {
    const out = await runPowerShell(
      "Get-Process -Name ChatGPT,Codex -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:STARVEIL_EXE } | ForEach-Object Id",
      5000,
      { STARVEIL_EXE: target.exe }
    );
    return out.split(/\r?\n/).map(Number).filter(id => Number.isInteger(id) && id > 0);
  } catch {
    return [];
  }
}

async function detectRunningCodexProcess(target) {
  return (await matchingDesktopPids(target)).length > 0;
}


/**
 * 轮询本地 CDP 端口直到 Codex 渲染页面就绪
 */
async function waitForCdpPage(port, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const targets = await fetchTargets(port, 900);
      const eligible = targets.filter(isEligiblePageTarget);
      if (eligible.length > 0) {
        return eligible;
      }
    } catch (_err) {
      if (_err.code === "CLIENT_UNTRUSTED") throw _err;
      // CDP 尚未监听，继续轮询
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return null;
}


module.exports = {
  discoverCodexTargets,
  isDesktopExecutable,
  resolveCodexTarget,
  launchCodexWithCdp,
  detectRunningCodexProcess,
  waitForCdpPage
};
