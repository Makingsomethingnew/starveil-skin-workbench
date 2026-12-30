"use strict";
const fs=require("fs"),path=require("path"),crypto=require("crypto"),{spawnSync}=require("child_process");
const root=path.resolve(__dirname,"..");
const pkg=require("../package.json");
const {snapshot}=require("./verify-plan.cjs");
const hash=p=>fs.existsSync(p)?crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex"):null;
function run(exe,args){
  const p=spawnSync(exe,args,{cwd:root,windowsHide:true,encoding:"utf8",timeout:300000});
  if(p.status!==0)throw Error((p.error?.message||p.stderr||p.stdout||"执行失败").slice(-800));
  console.log("通过 · "+args[0]);
}
function release(){
  const output=pkg.build.directories.output;
  if(!/^build-safety\/\d+\.\d+\.\d+$/.test(output)||output!=="build-safety/"+pkg.version)throw Error("构建目录与版本不符");
  const out=path.join(root,output),dist=path.join(root,"dist");
  for(const folder of [out,dist]){
    fs.mkdirSync(folder,{recursive:true});
    if(fs.realpathSync.native(folder)!==folder)throw Error("输出目录存在链接");
  }
  const name="星幕皮肤工作台-"+pkg.version+"-win-x64.exe";
  const src=path.join(out,name),dst=path.join(dist,name),old=hash(dst);
  run("pwsh.exe",["-NoProfile","-NonInteractive","-File","scripts/build-native-overlay.ps1"]);
  run(require("electron"),["scripts/render-workbench-previews.cjs"]);
  const state=JSON.stringify(snapshot(root));
  run(process.execPath,["scripts/verify-lean.cjs"]);
  run(process.execPath,["scripts/test-workflow.cjs"]);
  run(process.execPath,[require.resolve("electron-builder/cli.js"),"--win","portable","--x64","--config.electronDist=node_modules/electron/dist"]);
  const asar=require("@electron/asar"),archive=path.join(out,"win-unpacked/resources/app.asar");
  for(const file of [...fs.readdirSync(path.join(root,"wallpapers")).map(n=>"wallpapers/"+n),
    "assets/startup-video.mp4","assets/startup-video-alternate.mp4","skin/codex-moss-inject.js","electron/main.js"]){
    if(!asar.extractFile(archive,path.normalize(file)).equals(fs.readFileSync(path.join(root,file))))throw Error("资源不匹配 "+file);
  }
  if(hash(archive+".unpacked/native/StarveilBootOverlay.exe")!==hash(path.join(root,"native/StarveilBootOverlay.exe")))throw Error("贴窗组件不匹配");
  const previews = JSON.parse(asar.extractFile(archive,path.join("electron","previews","index.json")).toString());
  for (const [name, item] of Object.entries(previews)) {
    const data = asar.extractFile(archive,path.join("electron","previews",item.file));
    if (crypto.createHash("sha256").update(data).digest("hex") !== item.digest)
      throw Error("缩略图校验失败 " + name);
    if (item.width>1120 && !name.endsWith(".mp4")) {
      const middle=asar.extractFile(archive,path.join("electron","previews",item.stage));
      if (crypto.createHash("sha256").update(middle).digest("hex")!==item.stageDigest)
        throw Error("工作台预览图校验失败 "+name);
    }
  }
  const digest=hash(src);
  if(!digest||fs.statSync(src).size<1000000)throw Error("便携包缺失或异常");
  for(const script of ["test-safe-main","test-packaged","test-studio-window"])run(require("electron"),["scripts/"+script+".cjs"]);
  if(state!==JSON.stringify(snapshot(root))||hash(src)!==digest||hash(dst)!==old)throw Error("构建期间文件变化，取消替换");
  if(process.argv[2]!=="--publish"){console.log("验证完成，未替换 dist");return;}
  fs.renameSync(src,dst);
  if(hash(dst)!==digest)throw Error("发布校验失败");
  console.log(name,digest);
}
const lock=path.join(root,".local-workflow/release.lock");
fs.mkdirSync(path.dirname(lock),{recursive:true});
fs.writeFileSync(lock,String(process.pid),{flag:"wx"});
try{release();}finally{fs.unlinkSync(lock);}
