const fs=require("node:fs/promises"),path=require("node:path"),assert=require("node:assert/strict");
const studio=require("../electron/studio-profiles");
const Queue=require("../electron/download-queue");
const {mergeBootOverlayConfig}=require("../electron/boot-overlay-daemon");
const {writeLibraryBackup,readLibraryBackup}=require("../electron/theme-library-backup");
const {createUpdateController}=require("../electron/updater");
async function run(){
  const base=await fs.mkdtemp(path.join(require("node:os").tmpdir(),"studio-test-"));
  const file=path.join(base,"full.json"), update=path.join(base,"sample.exe");
  try{
    const video=path.resolve("assets/startup-video-alternate.mp4");
    const wallpaper=path.resolve("skin/planetary-engine.webp");
    const patch={backdrop:"uniform",backdropOpacity:25,videoPath:video,videoMode:"custom",speed:75};
    const overlay=mergeBootOverlayConfig({},{
      clipStart:2000,clipEnd:7000,speed:125,fadeIn:500,fadeOut:3400,muteOnMeeting:true,
      appPatch:{id:"codex",patch},
      customApps:[{processName:"notepad",...patch}]
    });
    assert.equal(overlay.fadeOut,2500);
    assert.equal(overlay.muteOnMeeting,true);
    assert.equal(overlay.customApps[0].speed,75);
    const config={skin:{theme:"engine",accentColor:"#ffdd66"},bootOverlay:overlay};
    const settings=studio.capture(config);
    settings.skin.customBackground=wallpaper;
    config.studioSuites=[{id:"sample",name:"旅行",settings}];
    const {suites,extraFiles,bootOverlay}=studio.portableProfiles(config);
    assert.equal(extraFiles.length,2);
    await writeLibraryBackup(file,[],null,x=>x,{suites,extraFiles,launch:{bootOverlay}});
    assert(!(await fs.readFile(file,"utf8")).includes("startup-video-alternate.mp4"));
    const {workbench}=await readLibraryBackup(file,x=>x,x=>x);
    assert.equal(workbench.extras.length,2);
    for(const [i,f] of extraFiles.entries()) assert.deepEqual(workbench.extras[i].bytes,await fs.readFile(f));
    const migrated=studio.restoreProfiles(workbench.preferences,ref=>ref?"new/"+path.basename(extraFiles[+ref.slice(1)]):"",x=>x);
    assert.equal(migrated.bootOverlay.appSettings.codex.videoPath,"new/startup-video-alternate.mp4");
    assert.equal(migrated.studioSuites[0].settings.skin.customBackground,"new/planetary-engine.webp");
    assert.equal(migrated.studioSuites[0].settings.bootOverlay.customApps[0].backdropOpacity,25);
    assert.equal(migrated.bootOverlay.clipStart,2000);
    for(let i=0;i<8;i++) Object.assign(config,studio.recordChange(config,{bootOverlay:{...overlay,speed:100+i}}));
    assert.equal(config.studioHistory.length,5);
    assert.equal(config.studioHistory[0].settings.bootOverlay.speed,106);
    let active=0,peak=0;
    const q=new Queue(()=>{});
    q.pause(true);
    const task=async()=>{peak=Math.max(peak,++active);await new Promise(r=>setTimeout(r,15));active--;return true};
    const pending=Array.from({length:6},(_,i)=>q.add(i,task,()=>{}));
    assert.equal(q.add(0,task,()=>{}),pending[0]);
    assert.equal(active,0);
    q.pause(false);
    await Promise.all(pending);
    assert.equal(peak,2);
    assert.equal(q.done,6);
    q.pause(true);
    const cancelled=q.add("test",task,()=>{});
    q.clear();await assert.rejects(cancelled,/cancelled/);
    const url="https://github.com/org/test/releases/download/v2/test.exe";
    const sha=require("crypto").createHash("sha256").update("abcdef").digest("hex");
    let calls=0;
    const u=createUpdateController({channel:"org/test",app:{getPath:()=>base},dialog:{showSaveDialog:async()=>({filePath:update})},shell:{showItemInFolder(){}},
      fetchImpl:async(_,opts)=>{
        if(!calls++)return new Response("abc");
        assert.equal(opts.headers.Range,"bytes=3-");
        return new Response("def",{status:206,headers:{"content-range":"bytes 3-5/6"}});
      }});
    const res=await u.downloadUpdate(null,{url},{lastUpdateCheck:{result:{downloadUrl:url,downloadSha256:sha,downloadSize:6}}});
    assert(res.verifiedSha256);assert.equal(calls,2);
    assert.equal(await fs.readFile(update,"utf8"),"abcdef");
    console.log("PASS profile migration, assets, snapshot history, native settings, queue, HTTP resume");
  }finally{
    for(const f of [file,update])await fs.unlink(f).catch(()=>{});
    await fs.rmdir(base);
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});
