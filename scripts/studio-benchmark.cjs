"use strict";
// Run with the project's Electron binary. Never load or attach to a real client.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {app,session}=require("electron");
const assert=require("node:assert/strict");
const repo=path.resolve(__dirname,"..");
const base=process.argv.includes("--source")?repo:path.join(repo,require("../package.json").build.directories.output,"win-unpacked/resources/app.asar");
const soak=process.argv.includes("--soak");
const label=process.argv.find(x=>/^--label=[a-zA-Z0-9-]{1,45}$/.test(x))?.slice(8)||"local";
const out=path.join(repo,"build-safety","metrics-"+label+".jsonl");
fs.mkdirSync(path.dirname(out),{recursive:true});
const root=fs.mkdtempSync(path.join(os.tmpdir(),"starveil-bench-"));
for(const key of ["userData","appData","sessionData"])app.setPath(key,root);
app.getLoginItemSettings=()=>({openAtLogin:false});
app.setLoginItemSettings=()=>{throw Error("login items disabled")};
Object.defineProperty(app,"isPackaged",{value:true});
fs.writeFileSync(path.join(root,"config.json"),JSON.stringify({
 bootOverlay:{enabled:false},bootOverlayAudioMigrated:true,globalShortcutsEnabled:false,autoStartTray:false
}));
require(path.join(base,"electron/cdp-client.js")).blockConnections();
process.argv.push("--tray");
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const epoch=performance.now();
fs.writeFileSync(out,"");
function record(event,fields={}){
 const row={event,elapsedS:Math.round((performance.now()-epoch)/1000),...fields};
 fs.appendFileSync(out,JSON.stringify(row)+"\n");
 console.log(JSON.stringify(row));
}
function metrics(){
 const all=app.getAppMetrics(), sum=f=>Math.round(all.reduce((s,p)=>s+(f(p)||0),0)*100)/100;
 return {cpu:sum(p=>Math.max(0,p.cpu.percentCPUUsage)),rssMiB:sum(p=>p.memory.workingSetSize/1024),
   privateMiB:sum(p=>p.memory.privateBytes/1024),processes:all.length};
}
function fail(error){console.error(error);record("failed",{reason:String(error.message||error).slice(0,150)});app.exit(1)}
process.on("unhandledRejection",fail);
app.on("render-process-gone",(_,wc,details)=>{if(details.reason!=="clean-exit")fail(Error(details.reason))});
let win;
app.on("browser-window-created",(_,w)=>{
 win=w;w.setOpacity(0);w.setSkipTaskbar(true);w.setIgnoreMouseEvents(true);
 w.webContents.setAudioMuted(true);w.webContents.setBackgroundThrottling(false);
});
require(path.join(base,"electron/main.js"));
const timeout=setTimeout(()=>fail(Error("benchmark timed out")),soak?8*3600000+480000:190000);
app.whenReady().then(async()=>{
 session.defaultSession.webRequest.onBeforeRequest({urls:["http://*/*","https://*/*"]},(_,cb)=>cb({cancel:true}));
 const avg=(a,k)=>Math.round(a.reduce((s,item)=>s+item[k],0)*100/a.length)/100;
 async function tray(event,count){
   const samples=[];metrics();
   for(let i=0;i<count;i++){await delay(2000);samples.push(metrics())}
   record(event,{samples:count,cpu:avg(samples,"cpu"),privateMiB:avg(samples,"privateMiB"),rssMiB:avg(samples,"rssMiB")});
 }
 await delay(1500);
 await tray("tray-cold",5);
 const start=performance.now();app.emit("second-instance",{},[]);
 assert(win,"workbench failed to open");win.showInactive();
 const wc=win.webContents;
 const js=code=>wc.executeJavaScript(code);
 await new Promise(r=>wc.once("did-finish-load",r));
 win.setContentSize(1120,760);
 for(let n=0;n<180 && !await js("initialized && wallpaper.complete");n++)await delay(50);
 assert(await js("initialized && wallpaper.naturalWidth>0"));
 record("ready",{startMs:Math.round(performance.now()-start),...metrics(),...await js("({themes:themes.length,dpr:devicePixelRatio})")});
 const series=async count=>js("("+ (async function(count){
  const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const pool=themes.filter(t=>t.wallpaper && !/\.(mp4|webm)$/i.test(t.wallpaper));
  const times=[],finished=[],gaps=[];
  let stages=0;
  for(let i=1;i<=count;i++){
    const t=performance.now();
    choose(pool[i%pool.length]);
    await wallpaper.decode();await frame();
    times.push(performance.now()-t);
    if(wallpaper.currentSrc.includes("-1120.webp"))stages++;
    let prev=await frame();
    for(let n=0;n<140 && previousBackground;n++){
      const now=await frame();gaps.push(now-prev);prev=now;
    }
    if(previousBackground)throw Error("unfinished crossfade");
    const cache=globalThis.createStudioPreload?studioPreload.stats():null;
    if(cache && (cache.size>2||cache.bytes>24*1024*1024))throw Error("preload budget exceeded");
    finished.push(performance.now()-t);
    if(document.querySelectorAll("#viewport img:not([hidden])").length>10)throw Error("orphaned layers");
  }
  const q=(a,p)=>Math.round([...a].sort((x,y)=>x-y)[Math.floor((a.length-1)*p)]||0);
  return {count,stages,ready50:q(times,.5),ready95:q(times,.95),fade50:q(finished,.5),fade95:q(finished,.95),maxMs:Math.round(Math.max(...finished)),
    fps:Math.round(1000*gaps.length/(gaps.reduce((a,b)=>a+b,0)||1)),longFrames:gaps.filter(ms=>ms>=50).length,
    heapMiB:Math.round((performance.memory?.usedJSHeapSize||0)/1048576)};
 }).toString()+")("+count+")");
 await delay(550);
 for(let batch=0;batch<4;batch++)record("switch",{batch,...await series(25),...metrics()});
 await delay(1200);
 record("open-stable",metrics());
 await delay(9500);
 record("workbench-idle",{...metrics(),...await js("({preload:globalThis.createStudioPreload?studioPreload.stats().size:0})")});
 if(soak){
   const since=performance.now();
   let check=0;
   while(performance.now()-since<8*3600000){
     await delay(Math.min(300000,Math.max(1,8*3600000-(performance.now()-since))));
     if(wc.isDestroyed()||wc.isCrashed())throw Error("renderer lost");
     if(!await js("initialized && !previousBackground && !videoDialog.open"))throw Error("lost state");
     const sample=metrics();
     if(++check%12===0)record("hourly-switch",{check,...await series(5)});
     record("soak",{check,runtimeSec:Math.floor((performance.now()-since)/1000),...sample});
   }
 }
 win.close();await delay(3000);assert(wc.isDestroyed(),"renderer still alive");
 await tray("tray-return",8);
 clearTimeout(timeout);
 record("complete");
 app.quit();
}).catch(fail);
