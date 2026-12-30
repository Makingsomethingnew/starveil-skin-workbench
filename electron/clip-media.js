"use strict";
const fs=require("node:fs/promises"),path=require("node:path");
const limit=32*1024*1024;
const exact={bigint:true};
function sameFile(a,b){
  return b.isFile() && a.ino===b.ino && a.size===b.size &&
    a.birthtimeNs===b.birthtimeNs && a.mtimeNs===b.mtimeNs;
}
// No path is accepted over IPC. Read only the selected, managed source.
async function clipMedia(config,configPath,root,files) {
  const folder=path.join(path.dirname(configPath),"local-media");
  const chosen=config.startupVideo;
  const id=Object.hasOwn(files,config.builtinStartupVideo)?config.builtinStartupVideo:"original";
  if(chosen){
    if(typeof chosen!=="string" || path.dirname(chosen)!==folder ||
       !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\.(mp4|m4v|mov|webm)$/i.test(path.basename(chosen)))return null;
    const dir=await fs.lstat(folder);
    if(dir.isSymbolicLink() || !dir.isDirectory())return null;
  }
  // electron-builder ships both movies outside the ASAR. Compare stat data
  // from the same physical file as the open descriptor, not the ASAR index.
  const videoRoot=path.basename(root)==="app.asar"?root+".unpacked":root;
  const file=chosen||path.join(videoRoot,"assets",files[id]);
  const stat=await fs.lstat(file,exact);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>limit||stat.size<16)return null;
  const handle=await fs.open(file,"r");
  try {
    const current=await handle.stat(exact);
    if(!sameFile(stat,current)||(chosen&&current.nlink!==1n))return null;
    if(stat.dev!==current.dev){
      // On some Windows volumes path stat returns zero for dev. Confirm the
      // volume against a second open handle instead of skipping that check.
      if(stat.dev!==0n)return null;
      const check=await fs.open(file,"r");
      try {
        const confirmed=await check.stat(exact);
        if(confirmed.dev!==current.dev||!sameFile(current,confirmed))return null;
      } finally {await check.close();}
    }
    const bytes=Buffer.alloc(Number(stat.size));
    let offset=0;
    while(offset<bytes.length){
      const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset);
      if(!bytesRead)return null;
      offset+=bytesRead;
    }
    const valid=path.extname(file).toLowerCase()===".webm"
      ? bytes.readUInt32BE(0)===0x1a45dfa3
      : ["ftyp","moov","wide","mdat"].includes(bytes.toString("latin1",4,8));
    if(!valid)return null;
    const after=await fs.lstat(file,exact);
    return sameFile(stat,after)&&stat.dev===after.dev?bytes:null;
  }finally{await handle.close()}
}
module.exports={clipMedia};
