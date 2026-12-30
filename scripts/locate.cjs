"use strict";
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const terms=[...new Set(process.argv.slice(2).map(s=>s.trim().toLowerCase()).filter(Boolean))];
if(!terms.length){
  console.error('用法：npm run locate -- "关键词" [其他关键词]，多个词需在同一行出现');
  process.exit(2);
}
const hits=[];
function scan(dir){
  const folder=path.join(root,dir);
  if(!fs.lstatSync(folder).isDirectory())return;
  for(const item of fs.readdirSync(folder,{withFileTypes:true})){
    const file=dir+"/"+item.name;
    if(item.isDirectory()){scan(file);continue;}
    if(!item.isFile()||!/\.(?:[cm]?js|html|css|cs|ps1)$/i.test(file)||file==="scripts/locate.cjs")continue;
    const lines=fs.readFileSync(path.join(root,file),"utf8").split(/\r?\n/);
    lines.forEach((raw,i)=>{
      const line=raw.trim().replace(/\s+/g," ");
      const lower=line.toLowerCase();
      if(!terms.every(t=>lower.includes(t)))return;
      const pos=lower.indexOf(terms[0]);
      const prefix=lower.slice(0,pos);
      const definition=/(?:\b(?:function|class|const|let|var|void|bool|string|int|double|long)\s+|(?:\bid=|ipcmain\.handle\()["']|^#)$/.test(prefix);
      const score=(definition && !(prefix==="void " && file.endsWith(".js"))?100:0)+(lower.includes("addeventlistener")?20:0)
        -(file.startsWith("scripts/test-")?25:0)-Math.min(15,pos/8);
      const start=Math.max(0,pos-32);
      const snippet=(start?"…":"")+line.slice(start,start+110)+(line.length>start+110?"…":"");
      hits.push({file,line:i+1,score,snippet});
    });
  }
}
for(const dir of ["electron","native","skin","scripts"])scan(dir);
hits.sort((a,b)=>b.score-a.score||a.file.localeCompare(b.file)||a.line-b.line);
const first=new Set();
const primary=[],rest=[];
for(const hit of hits){
  (first.has(hit.file)?rest:primary).push(hit);
  first.add(hit.file);
}
const shown=primary.slice(0,4).concat(rest,primary.slice(4)).slice(0,6);
console.log("命中 "+hits.length+" 行，显示 "+shown.length+" 行");
for(const h of shown)console.log(h.file+":"+h.line+" "+h.snippet);
