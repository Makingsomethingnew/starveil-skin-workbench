"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {EventEmitter}=require("node:events");
const scenes=require("../electron/studio-scenes");
const {clipMedia}=require("../electron/clip-media");

function checkScenes(){
  const custom={...scenes.options(),mode:"auto"};
  const at=(h,m=0,opts=custom,onBattery=false)=>scenes.resolve(opts,onBattery,new Date(2025,5,3,h,m));
  assert.equal(at(21,59),"daily");assert.equal(at(22),"night");
  assert.equal(at(6,59),"night");assert.equal(at(7),"daily");
  assert.equal(at(3,0,custom,true),"eco");
  assert.equal(at(3,0,{...custom,battery:false},true),"night");
  assert.equal(at(14,0,{...custom,from:"13:00",to:"15:00"}),"night");
  for(const invalid of [{mode:"bad"},{from:"24:00"},{from:custom.to},{battery:"1"},{to:"19:60"}]){
    assert(!scenes.valid({...custom,...invalid}));
    assert.equal(scenes.options({...custom,...invalid}).mode,"daily");
  }
  const base=Object.freeze({shade:33,bgBrightness:100,sidebar:69,bgBlur:4,blur:8});
  assert.equal(scenes.apply(base,"daily"),base);
  assert.equal(scenes.apply(base,"eco").blur,0);
  assert.equal(scenes.apply(base,"immersive").shade,25);
  assert.equal(scenes.apply(base,"code").sidebar,88);
  assert.equal(scenes.apply(base,"night").bgBrightness,82);
  assert.equal(scenes.apply({...base,bgBrightness:60},"night").bgBrightness,60);
}

const videos={original:"one.mp4",alternate:"two.mp4"};
async function checkMedia(root){
  const managed=path.join(root,"local-media"), assets=path.join(root,"assets");
  const video=path.join(managed,"deaddead-1234-5678-0abc-0123456789ab.mp4");
  const read=cfg=>clipMedia(cfg,path.join(root,"config.json"),root,videos);
  fs.mkdirSync(managed);fs.mkdirSync(assets);
  const sample=n=>{const b=Buffer.alloc(32,n);b.write("ftyp",4);return b;};
  fs.writeFileSync(path.join(assets,videos.original),sample(1));
  fs.writeFileSync(path.join(assets,videos.alternate),sample(2));
  assert.equal((await read({builtinStartupVideo:"alternate"}))[0],2);
  assert.equal((await read({builtinStartupVideo:"../escape"}))[0],1);
  for(const startupVideo of ["../config.json",path.join(managed,"secret.txt"),path.join(assets,path.basename(video)),42]){
    assert.equal(await read({startupVideo}),null);
  }
  fs.writeFileSync(video,Buffer.alloc(64,3));
  assert.equal(await read({startupVideo:video}),null);
  fs.writeFileSync(video,sample(3));
  assert.equal((await read({startupVideo:video}))[0],3);
  const io=require("node:fs/promises"),original=io.lstat;
  try {
    let scenario="volume-zero";
    io.lstat=async(file,opts)=>{
      const s=await original(file,opts);
      if(file!==video)return s;
      assert(opts.bigint);
      if(scenario==="volume-zero")s.dev=0n;
      if(scenario==="different-volume")s.dev+=1n;
      if(scenario==="different-file")s.ino+=1n;
      return s;
    };
    assert.equal((await read({startupVideo:video}))[0],3);
    scenario="different-volume";
    assert.equal(await read({startupVideo:video}),null);
    scenario="different-file";
    assert.equal(await read({startupVideo:video}),null);
  }finally{io.lstat=original;}
  fs.truncateSync(video,32*1024*1024+1);
  assert.equal(await read({startupVideo:video}),null);
  fs.truncateSync(video,4);
  assert.equal(await read({startupVideo:video}),null);
}

function checkHandoff(root){
  const cp=require("node:child_process"),old=cp.spawn;
  let spawns=0;
  cp.spawn=()=>{spawns++;return Object.assign(new EventEmitter(),{killed:false,exitCode:null,kill(){this.killed=true;}})};
  let factory;
  try {factory=require("../electron/boot-overlay-daemon").createBootOverlayDaemonController;}
  finally{cp.spawn=old;}
  const cfg={bootOverlay:{enabled:true,apps:{codex:true}}};
  const daemon=factory({
    rootDir:root,isPackaged:()=>true,getUserDataPath:()=>root,resolveUnpackedPath:p=>path.join(root,p),
    builtinStartupVideos:videos,builtinStartupId:()=>"original",getFileMtimeMs:()=>1,materialPathKey:x=>x,
    loadConfig:()=>cfg,shouldSuppressDaemon:()=>false,isPowerPaused:()=>false
  });
  const read=()=>JSON.parse(fs.readFileSync(daemon.getRuntimePath(),"utf8"));
  assert(daemon.sync(cfg));assert.equal(read().clientWaitUntil,0);
  const start=Date.now();
  assert(daemon.sync(cfg,{primeOnLaunch:true}));
  const until=read().clientWaitUntil;
  assert(until>=start+45000 && until<=Date.now()+45000);
  daemon.sync(cfg);
  assert.equal(read().clientWaitUntil,until);
  daemon.finishClientWait();
  assert.equal(read().clientWaitUntil,0);
  daemon.sync(cfg,{previewRequest:{appId:"codex",nonce:1}});
  assert.equal(read().clientWaitUntil,0);
  assert.equal(spawns,1);
  assert(!Object.hasOwn(cfg.bootOverlay,"clientWaitUntil"));
  daemon.stop();
}
(async()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"starveil-studio-test-"));
  try{
    checkScenes();await checkMedia(temp);checkHandoff(temp);
    console.log("PASS scene schedule, media boundaries, startup handoff");
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
