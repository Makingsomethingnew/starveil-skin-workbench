"use strict";
const fs=require("fs").promises,path=require("path"),crypto=require("crypto");
const {pathToFileURL}=require("url");
let writes=0;
async function trim(dir){
  const entries=(await fs.readdir(dir,{withFileTypes:true})).filter(e=>e.isFile()&&/^[a-f0-9]{64}\.jpg$/.test(e.name));
  if(entries.length<=256)return;
  const items=await Promise.all(entries.map(async e=>{
    const file=path.join(dir,e.name);
    return {file,time:(await fs.stat(file)).mtimeMs};
  }));
  for(const item of items.sort((a,b)=>a.time-b.time).slice(0,-256))await fs.unlink(item.file);
}
module.exports=async function cardCache(nativeImage,root,file){
  try{
    const stat=await fs.stat(file);
    if(!stat.isFile()||stat.size>12*1024*1024)return null;
    const key=crypto.createHash("sha256").update(JSON.stringify([file,stat.size,stat.mtimeMs,stat.ctimeMs])).digest("hex");
    const dir=path.join(root,"card-thumbs-v1");
    await fs.mkdir(dir,{recursive:true});
    if((await fs.lstat(dir)).isSymbolicLink())return null;
    const dest=path.join(dir,key+".jpg");
    const hit=await fs.lstat(dest).catch(()=>null);
    if(hit)return hit.isFile()&&hit.size?pathToFileURL(dest).href:null;
    const image=await nativeImage.createThumbnailFromPath(file,{width:384,height:384});
    if(image.isEmpty())return null;
    await fs.writeFile(dest,image.toJPEG(82),{flag:"wx"});
    if(writes++%16===0)await trim(dir).catch(()=>{});
    return pathToFileURL(dest).href;
  }catch{return null;}
};
