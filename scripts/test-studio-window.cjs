"use strict";
// Run separately using Electron, with --source for development. This exercises
// the real manager IPC, but neither launches nor connects to a desktop client.
const {app,session}=require("electron"), fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const src=process.argv.includes("--source");
const base=src?root:path.join(root,require("../package.json").build.directories.output,"win-unpacked/resources/app.asar");
const scale=Number(process.argv.find(x=>x.startsWith("--scale="))?.slice(8)||1);
assert([1,1.25,1.5,1.75,2].includes(scale));
app.commandLine.appendSwitch("force-device-scale-factor",String(scale));
const isolated=fs.mkdtempSync(path.join(os.tmpdir(),"starveil-window-"));
for(const k of ["appData","userData","sessionData"])app.setPath(k,isolated);
app.getLoginItemSettings=()=>({openAtLogin:false});
app.setLoginItemSettings=()=>{throw Error("no system settings in tests")};
Object.defineProperty(app,"isPackaged",{value:true});
const configFile=path.join(isolated,"config.json");
fs.writeFileSync(configFile,JSON.stringify({bootOverlay:{enabled:false,muted:true},bootOverlayAudioMigrated:true,globalShortcutsEnabled:false,autoStartTray:false}));
require(path.join(base,"electron/cdp-client.js")).blockConnections();
process.argv.push("--tray");
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const label="studio-"+(src?"src":"exe")+"-"+Math.round(scale*100);
const dir=path.join(root,"build-safety");
fs.mkdirSync(dir,{recursive:true});
let win,stage="init";
function fail(err){console.error("FAIL",stage,err.stack||err);app.exit(1);}
setTimeout(()=>fail(Error("window timeout")),100000);
process.on("unhandledRejection",fail);
app.on("browser-window-created",(_,w)=>{
  win=w;
  w.setOpacity(0);w.setSkipTaskbar(true);w.setIgnoreMouseEvents(true);
  w.webContents.setBackgroundThrottling(false);w.webContents.setAudioMuted(true);
});
require(path.join(base,"electron/main.js"));
app.whenReady().then(async()=>{
  session.defaultSession.webRequest.onBeforeRequest({urls:["http://*/*","https://*/*"]},(_,cb)=>cb({cancel:true}));
  await delay(600);app.emit("second-instance",{},[]);
  assert(win,"workbench did not open");
  const wc=win.webContents;
  const js=code=>wc.executeJavaScript(code);
  const click=id=>js("field("+JSON.stringify(id)+").click()");
  const waitFor=async (test,timeout=5000)=>{
    const until=Date.now()+timeout;
    while(Date.now()<until) {if(await js(test))return;await delay(60);}
    assert.fail("timeout "+test);
  };
  const shot=async name=>{
    if(scale!==1)return;
    const image=await wc.capturePage();
    fs.writeFileSync(path.join(dir,label+"-"+name+".png"),image.toPNG());
  };
  const drag=async (id,dx)=>{
    const [x,y]=await js("(()=>{const r=field('"+id+"').getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]})()");
    for(const [type,d] of [["mouseDown",0],["mouseMove",Math.round(dx*.4)],["mouseMove",Math.round(dx*.7)],["mouseUp",dx]]){
      wc.sendInputEvent({type,x:x+d,y,button:"left",clickCount:1,modifiers:type==="mouseUp"?[]:["leftButtonDown"]});
      await delay(65);
    }
  };
  win.showInactive();
  await new Promise(r=>wc.once("did-finish-load",r));
  win.setContentSize(1120,760);
  await waitFor("initialized && wallpaper.complete && wallpaper.naturalWidth>0");
  await delay(550);
  const dpr=await js("devicePixelRatio");
  assert(Math.abs(dpr-scale)<.02,"unexpected devicePixelRatio "+dpr);
  await js("showPage('appearance');renderPreviewScene('wallpaper');void 0");
  await delay(400);await shot("art");
  stage="adaptive preview";
  if(scale===1){
    await waitFor("wallpaper.currentSrc.includes('-1120.webp') && wallpaper.getAttribute('src')===selected.wallpaper");
    await click("enter-focus");
    await waitFor("wallpaper.currentSrc===wallpaper.src && wallpaper.complete && !wallpaper.srcset");
    await click("exit-focus");
    await waitFor("wallpaper.srcset.endsWith('-1120.webp') && wallpaper.complete");
  }
  if(scale>=1.75)assert(await js("wallpaper.currentSrc===wallpaper.src && !wallpaper.srcset"));
  assert(await js("studioPreload.stats().size<=2 && studioPreload.stats().bytes<=24*1024*1024"));
  stage="panel";
  const initial=await js("field('appearance-controls').offsetWidth");
  await drag("tune-divider",-46);
  const moved=await js("field('appearance-controls').offsetWidth");
  assert(moved>initial+30 && moved<=470,"divider "+initial+" to "+moved);
  await js("field('tune-divider').dispatchEvent(new KeyboardEvent('keydown',{key:'Home'}))");
  assert(Math.abs((await js("field('appearance-controls').offsetWidth"))-initial)<2);
  stage="scene";
  assert.equal(await js("window.themePreview.scene({mode:'bogus'})"),null);
  await click("studio-scene-toggle");
  await js("document.querySelector('#scene-choices input[value=auto]').click();field('scene-battery').checked=false");
  await delay(300);await shot("scene");await click("confirm-scene");
  await waitFor("!field('studio-scene').open");
  assert.equal(JSON.parse(fs.readFileSync(configFile,"utf8")).workbenchScene.mode,"auto");
  for(const mode of ["eco","daily"]){
    await click("studio-scene-toggle");
    await js("document.querySelector('#scene-choices input[value="+mode+"]').click()");
    await click("confirm-scene");
    await waitFor("!field('studio-scene').open && workbenchScene==='"+mode+"'");
    assert.equal(await js("document.body.classList.contains('eco-mode')"),mode==="eco");
    if(mode==="eco") assert.equal(await js("studioPreload.stats().size"),0);
  }
  stage="layout";
  for(const [width,height] of [[1440,900],[960,680],[760,600],[1120,760]]){
    win.setContentSize(width,height);await delay(220);
    for(const page of ["appearance","library","startup"]){
      await js("showPage('"+page+"');void 0");await delay(235);
      const issues=await js('Array.from(document.querySelectorAll(".app-sidebar button,.quick-strip button,.stage-scroll button,.stage-scroll select")).filter(e=>e.offsetWidth>10 && !e.matches("#quick-themes .quick-theme") && (e.getBoundingClientRect().right>innerWidth+1||e.getBoundingClientRect().left< -1||e.scrollWidth>e.clientWidth+4)).map(e=>e.id||e.className)');
      assert.deepEqual(issues,[],page+" "+width+" "+issues.join(","));
    }
    if(width===760){
      await click("preview-video");
      await waitFor("!field('cut-seek').disabled");
      assert(await js("videoDialog.scrollHeight<=videoDialog.clientHeight+1 && field('cut-save').getBoundingClientRect().bottom<=innerHeight"));
      await shot("small");await click("close-video");await delay(160);
    }
  }
  console.log("PASS",scale,"x 12 layout views, panel, scenes");
  const open=async id=>{
    await js("field('builtin-startup').value='"+id+"';field('builtin-startup').dispatchEvent(new Event('change'));void 0");
    await waitFor("builtinStartup==='"+id+"' && !field('builtin-startup').disabled");
    await delay(140);await click("preview-video");
    await waitFor("videoDialog.open && field('clip-wave').dataset.ready==='true' && !field('cut-seek').disabled",7000);
    assert.equal(await js("Math.round(previewVideo.duration)"),10);
  };
  const close=async()=>{
    await click("close-video");await delay(140);
    assert(await js("!previewVideo.hasAttribute('src') && field('clip-wave').dataset.ready==='false'"));
  };
  stage="trim handles";
  await open("original");
  const w=await js("field('cut-seek').offsetWidth");
  await drag("trim-in",Math.round(w/5));
  await drag("trim-out",-Math.round(w/4));
  const marks=await js("[+field('cut-start').value,+field('cut-end').value]");
  assert(Math.abs(marks[0]-2)<.04&&Math.abs(marks[1]-7.5)<.04,"drag marks "+marks);
  await js("seekPreview(4.5);void 0");await delay(240);await shot("clip");
  await close();
  stage="draft isolation";
  await open("alternate");
  assert(await js("field('clip-discard').hidden && !field('cut-end').value"));
  await drag("trim-in",Math.round(w/10));
  await click("cut-save");await waitFor("field('clip-discard').hidden");
  await close();
  await open("original");
  assert.deepEqual(await js("[+field('cut-start').value,+field('cut-end').value]"),marks);
  await click("clip-discard");
  assert(await js("field('clip-discard').hidden && +field('cut-start').value===0"));
  await close();
  await open("alternate");
  assert(await js("field('clip-discard').hidden && Math.abs(+field('cut-start').value-1)<.04"));
  await close();
  assert.equal(JSON.parse(fs.readFileSync(configFile,"utf8")).bootOverlay.enabled,false);
  console.log("PASS both waveforms, pointer trim, per-clip drafts, save, discard and reopen");
  win.close();await delay(250);assert(wc.isDestroyed());
  app.quit();
}).catch(fail);
