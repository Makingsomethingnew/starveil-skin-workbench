"use strict";
const fs = require("fs");
const path = require("path");
const exec = require("util").promisify(require("child_process").execFile);
const system = path.join(process.env.SystemRoot || "C:\\Windows", "System32");
const options = { windowsHide:true, timeout:12000, maxBuffer:4194304 };
function denied(message) {
  return Object.assign(new Error(message), {code:"CLIENT_UNTRUSTED"});
}
function validPublisher(subject) {
  return /^(?:CN="OpenAI (?:OpCo, LLC|OpCo LLC|L\.L\.C\.|Inc\.)"|CN="OpenAI, (?:L\.L\.C\.|Inc\.)"|CN=OpenAI)(?:, |$)/i.test(subject);
}
let reportVersion;
function onVerifiedVersion(callback){reportVersion=callback;}
async function verifyClient(file, pid = 0) {
  if (file && !/^[a-z]:\\/i.test(file)) throw denied("仅允许本机客户端");
  const script = [
    "$ErrorActionPreference='Stop'",
    "$env:PSModulePath=Join-Path $PSHOME 'Modules'",
    "$f=$env:STARVEIL_FILE",
    "if ($env:STARVEIL_PID -ne '0') { $f=(Get-Process -Id ([int]$env:STARVEIL_PID)).Path }",
    "if ($f -notmatch '^[a-z]:\\\\.*\\\\(ChatGPT|Codex)\\.exe$') { throw 'invalid client' }",
    "$s=Get-AuthenticodeSignature -LiteralPath $f",
    "if ($s.Status -eq 'Valid') { $s.SignerCertificate.Subject; [IO.Path]::GetFileNameWithoutExtension($f); $v=(Get-Item -LiteralPath $f).VersionInfo; @($v.FileMajorPart,$v.FileMinorPart,$v.FileBuildPart,$v.FilePrivatePart) -join '.' }"
  ].join("; ");
  let subject,product,version;
  try {
    const result = await exec(path.join(system,"WindowsPowerShell","v1.0","powershell.exe"),
      ["-NonInteractive","-NoProfile","-Command",script],
      {...options,env:{...process.env,STARVEIL_FILE:file||"",STARVEIL_PID:String(pid)}});
    [subject,product,version] = result.stdout.trim().split(/\r?\n/);
  } catch {}
  if (!validPublisher(subject)) throw denied("无法确认客户端的 OpenAI 数字签名，已停止连接。请检查客户端版本或安装位置。");
  if (reportVersion) {
    if(!/^(ChatGPT|Codex)$/i.test(product)||!/^\d+(?:\.\d+){3}$/.test(version)||version==="0.0.0.0")
      throw denied("无法核对客户端版本，已暂停连接。");
    reportVersion(product.toLowerCase(), version);
  }
}
function owner(output,port) {
  const rows = output.split(/\r?\n/).map(line=>line.trim().split(/\s+/))
    .filter(r=>r[0]==="TCP" && r[1].endsWith(":"+port) && r[2]==="0.0.0.0:0");
  if (rows.length!==1 || rows[0][1]!=="127.0.0.1:"+port || !/^[1-9]\d*$/.test(rows[0][4]))
    throw denied("端口未独占绑定到本机，已暂停连接。");
  return Number(rows[0][4]);
}
let trusted;
async function verifyPort(port) {
  let pid;
  try {
    const {stdout}=await exec(path.join(system,"netstat.exe"),["-ano","-p","tcp"],options);
    pid=owner(stdout,port);
  } catch(e) { throw denied("无法核对端口所属进程，已取消连接。"); }
  if (trusted?.pid===pid && trusted.port===port && Date.now()<trusted.until) return;
  await verifyClient("",pid);
  trusted={pid,port,until:Date.now()+60000};
}
function recovery(dir,forced=false) {
  const file=path.join(dir,"startup-safety.json");
  let last={};
  try { last=JSON.parse(fs.readFileSync(file,"utf8"))||{}; } catch {}
  const count=Number.isInteger(last.count) && last.count>0 ? last.count : 0;
  const safe=forced || last.next===true || count>=2;
  const state={count:safe?0:count+1,next:false,cleanup:last.cleanup===true};
  function save() {
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(file+".tmp",JSON.stringify(state));
    fs.renameSync(file+".tmp",file);
  }
  save();
  return {safe,state,save,healthy(){state.count=0;save();}};
}
module.exports={onVerifiedVersion,verifyClient,verifyPort,owner,validPublisher,recovery,denied};
