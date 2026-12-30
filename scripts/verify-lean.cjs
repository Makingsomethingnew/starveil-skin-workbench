"use strict";
const {spawnSync}=require("node:child_process");
const path=require("node:path");
const fs=require("node:fs");
const root=path.resolve(__dirname,"..");
const tests=["ui-integrity.js","health.cjs","safety.cjs","merged.cjs","update.cjs","performance.js","studio.cjs"];
function check(args){
  const p=spawnSync(process.execPath,args,{cwd:root,encoding:"utf8",windowsHide:true,timeout:90000});
  if(p.status===0)return;
  console.error("失败",args.join(" "),String(p.error||p.stderr||p.stdout||p.signal).slice(0,900));
  process.exit(1);
}
const files=["electron","skin","scripts"].flatMap(dir=>fs.readdirSync(path.join(root,dir))
  .filter(name=>/[.](c?js|mjs)$/.test(name)).map(name=>dir+"/"+name));
const {snapshot,plan}=require("./verify-plan.cjs");
const cache=path.join(root,".verify-cache.json");
const before=snapshot(root);
let baseline;
if(process.argv.includes("--quick")){
  try { baseline=JSON.parse(fs.readFileSync(cache,"utf8")); } catch {}
}
const job=plan(before,baseline);
const syntax=job.full?files:files.filter(f=>job.changed.includes(f));
const suites=job.full?tests:job.tests;
for(const file of syntax)check(["--check",file]);
for(const test of suites)check(["scripts/test-"+test]);
if(JSON.stringify(before)!==JSON.stringify(snapshot(root))){
  console.error("测试期间文件发生变化，请重新检查。");
  process.exit(1);
}
if(job.full || job.changed.length){
  const tmp=cache+"."+process.pid+".tmp";
  fs.writeFileSync(tmp,JSON.stringify(before),{flag:"wx"});
  fs.renameSync(tmp,cache);
}
console.log(job.full?"全量通过":job.changed.length?"增量通过":"文件未变，未重跑测试",
  "· "+syntax.length+" 个脚本语法检查 · "+suites.length+" 组本地测试");
