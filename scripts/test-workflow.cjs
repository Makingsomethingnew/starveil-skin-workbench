"use strict";
const assert=require("assert/strict"),fs=require("fs"),path=require("path"),os=require("os");
const guard=require("./guard.cjs"),{latest,usage}=require("./tokens.cjs");
const dir=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),"starveil-guard-")));
const file=path.join(dir,"README.md"),act=action=>guard(dir,action,"README.md");
try{
  fs.writeFileSync(file,"before");
  assert.throws(()=>guard(dir,"begin","../README.md"));
  const id=act("begin");
  assert.throws(()=>act("begin"));
  assert.throws(()=>act("finish:wrong"));
  act("check");
  fs.writeFileSync(file,"after");
  assert.throws(()=>act("check"));
  act("finish:"+id);
  fs.writeFileSync(file,"other");
  assert.throws(()=>act("undo:"+id));
  assert.equal(fs.readFileSync(file,"utf8"),"other");
  fs.writeFileSync(file,"after");
  act("undo:"+id);
  assert.equal(fs.readFileSync(file,"utf8"),"before");
  const event=JSON.stringify({type:"event_msg",payload:{type:"token_count",info:{total_token_usage:{input_tokens:120,cached_input_tokens:80,output_tokens:18}}}});
  fs.writeFileSync(file,event+"\n"+"x".repeat(65500));
  assert.deepEqual(usage(latest(file),{input:10,cached:60,output:8}),{input:30,cached:20,output:10,used:40,total:60});
  console.log("PASS token delta, snapshot, lock, conflict and rollback");
}finally{
  if(path.basename(dir).startsWith("starveil-guard-")&&path.dirname(dir)===fs.realpathSync.native(os.tmpdir()))
    fs.rmSync(dir,{recursive:true,force:true});
}
