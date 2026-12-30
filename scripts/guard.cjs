"use strict";
const fs=require("fs"),path=require("path"),crypto=require("crypto");
const hash=data=>crypto.createHash("sha256").update(data).digest("hex");
function guard(root,action,rel){
  rel=(rel||"").replaceAll("\\","/");
  if(!/^(?:(?:electron|native|skin|scripts|docs)\/[\w.-]+\.(?:js|cjs|html|css|md|cs|manifest|ps1)|package(?:-lock)?\.json|AGENTS\.md|README\.md)$/.test(rel))
    throw Error("仅支持项目内已有源码、文档及包配置");
  const file=path.resolve(root,rel);
  if(fs.realpathSync.native(file)!==file||!fs.lstatSync(file).isFile())throw Error("路径不匹配或存在链接");
  const dir=path.join(root,".local-workflow","snapshots");
  fs.mkdirSync(dir,{recursive:true});
  if(fs.realpathSync.native(dir)!==dir)throw Error("快照目录异常");
  const key=hash(rel.toLowerCase()),lock=path.join(dir,key+".lock");
  const current=()=>fs.readFileSync(file);
  const data=current(),digest=hash(data);
  if(action==="begin"){
    const id=Date.now()+"-"+crypto.randomUUID();
    fs.writeFileSync(lock,id,{flag:"wx"});
    try{
      fs.writeFileSync(path.join(dir,id+".json"),JSON.stringify({rel,digest,data:data.toString("base64")}),{flag:"wx"});
    }catch(e){fs.unlinkSync(lock);throw e;}
    return id;
  }
  const active=fs.existsSync(lock)?fs.readFileSync(lock,"utf8"):null;
  const id=action.startsWith("undo:")?action.slice(5):active;
  if(!/^\d+-[a-f0-9-]{36}$/.test(id||""))throw Error("没有有效快照");
  const base=path.join(dir,id);
  const record=JSON.parse(fs.readFileSync(base+".json"));
  if(record.rel!==rel)throw Error("快照文件不匹配");
  if(action==="check"){
    if(record.digest!==digest)throw Error("文件已变化，请核对并发修改");
    return "未变化";
  }
  if(action==="finish:"+active){
    fs.writeFileSync(base+".after",digest,{flag:"wx"});
    fs.unlinkSync(lock);
    return id;
  }
  if(!action.startsWith("undo:")||active)throw Error("已有任务占用或命令无效");
  const source=Buffer.from(record.data,"base64");
  if(hash(source)!==record.digest||fs.readFileSync(base+".after","utf8")!==digest)throw Error("快照损坏或文件已有后续改动，拒绝覆盖");
  fs.writeFileSync(lock,id,{flag:"wx"});
  const tmp=file+"."+crypto.randomUUID()+".tmp";
  try{
    fs.writeFileSync(tmp,source,{flag:"wx"});
    if(hash(current())!==digest)throw Error("检测到并发修改");
    fs.renameSync(tmp,file);
    return "已恢复 "+rel;
  }finally{
    if(fs.existsSync(tmp))fs.unlinkSync(tmp);
    fs.unlinkSync(lock);
  }
}
module.exports=guard;
if(require.main===module)try{console.log(guard(path.resolve(__dirname,".."),...process.argv.slice(2)));}
catch(e){console.error(e.code==="EEXIST"?"已有任务占用该文件":e.message);process.exitCode=1;}
