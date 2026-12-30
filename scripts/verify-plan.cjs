"use strict";
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");

function snapshot(root){
  const result={runtime:process.version+"-"+process.platform+"-"+process.arch};
  function scan(name){
    const file=path.join(root,name);
    const stat=fs.lstatSync(file);
    if(stat.isDirectory()){
      for(const child of fs.readdirSync(file).sort())scan(name+"/"+child);
    }else if(stat.isFile()){
      result[name]=crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    }else throw Error("无法安全检查 "+name);
  }
  for(const name of ["package.json","package-lock.json","electron","skin","scripts","native","wallpapers","assets"])scan(name);
  return result;
}

function plan(current,previous){
  if(!previous || typeof previous!=="object")return {full:true};
  const keys=new Set([...Object.keys(current),...Object.keys(previous)]);
  const changed=[...keys].filter(key=>current[key]!==previous[key]);
  const suites=new Set();
  for(const key of changed){
    if(!Object.hasOwn(current,key))return {full:true};
    if(["electron/theme-preview.html","electron/theme-preview.css","electron/theme-preview.js","electron/theme-workbench.css"].includes(key)){
      suites.add("ui-integrity.js");
      if(key.endsWith(".js"))suites.add("merged.cjs");
    }else if(key==="electron/health-report.js"){
      suites.add("health.cjs");
    }else return {full:true};
  }
  if(suites.has("health.cjs") && suites.size>1)return {full:true};
  return {full:false,changed,tests:[...suites]};
}
module.exports={snapshot,plan};
