"use strict";
const fs=require("fs"),path=require("path"),os=require("os");
const dir=path.resolve(__dirname,"../.local-workflow");
function latest(file){
  const fd=fs.openSync(file,"r");
  try{
    let end=fs.fstatSync(fd).size, tail="";
    const buf=Buffer.alloc(65536);
    while(end>0){
      const len=Math.min(end,buf.length);end-=len;
      fs.readSync(fd,buf,0,len,end);
      const lines=(buf.toString("utf8",0,len)+tail).split("\n");
      tail=end?lines.shift():"";
      if(tail.length>262144)tail="";
      for(const line of lines.reverse()){
        if(!line.includes('"token_count"'))continue;
        let row;try{row=JSON.parse(line);}catch{continue;}
        if(row.type!=="event_msg"||row.payload?.type!=="token_count")continue;
        const u=row.payload.info?.total_token_usage;
        if(!u)continue;
        const {input_tokens:i,cached_input_tokens:c=0,output_tokens:o}=u;
        if([i,c,o].every(x=>Number.isSafeInteger(x)&&x>=0)&&i>=c)return {input:i-c,cached:c,output:o};
      }
    }
  } finally {fs.closeSync(fd);}
  throw Error("未找到有效计数");
}
function usage(now,base){
  const input=now.input-base.input,cached=now.cached-base.cached,output=now.output-base.output;
  if(Math.min(input,cached,output)<0)throw Error("计数已更换，请用 reset 重新开始");
  return {input,cached,output,used:input+output,total:input+cached+output};
}
function main(args){
  const id=process.env.CODEX_THREAD_ID;
  if(!/^[\da-f-]{32,36}$/i.test(id||""))throw Error("请在 Codex 会话终端内运行");
  const root=path.join(process.env.CODEX_HOME||path.join(os.homedir(),".codex"),"sessions");
  const file=fs.readdirSync(root,{recursive:true}).find(s=>s.endsWith(id+".jsonl"));
  if(!file)throw Error("未找到当前会话的本地计数");
  const now=latest(path.join(root,file)),state=path.join(dir,id+".json");
  const prev=fs.existsSync(state)?JSON.parse(fs.readFileSync(state)):null;
  const limit=Number(args[1]??prev?.limit??20000);
  if(!Number.isSafeInteger(limit)||limit<1||args.length>2||(args.length&&!["reset","limit"].includes(args[0])))throw Error("用法：npm run tokens -- reset 或 limit 正整数");
  const base=!prev||args[0]==="reset"?now:prev.base;
  const u=usage(now,base);
  if(!prev||args.length){
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(state,JSON.stringify({base,limit}));
  }
  const label=u.used>=limit?"已达提醒值":u.used>=limit*.8?"接近提醒值":base===now?"已建立基线":"本轮";
  console.log(label+" · "+u.used+"/"+limit+" · 未缓存输入 "+u.input+" · 输出 "+u.output+" · 缓存 "+u.cached+" · 含缓存共 "+u.total);
}
module.exports={latest,usage};
if(require.main===module)try{main(process.argv.slice(2));}catch(e){console.error(e.message);process.exitCode=1;}
