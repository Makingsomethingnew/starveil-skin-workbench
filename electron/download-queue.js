"use strict";
class DownloadQueue {
  constructor(render,limit=2) {
    this.render=render;
    this.limit=limit;
    this.jobs=new Map();
    this.paused=false;
    this.done=0;
  }
  add(id,task,progress) {
    const old=this.jobs.get(id);
    if(old) return old.promise;
    let resolve,reject;
    const promise=new Promise((yes,no)=>{resolve=yes;reject=no});
    this.jobs.set(id,{id,task,progress,resolve,reject,promise,active:false});
    this.pump();
    return promise;
  }
  pump() {
    const list=[...this.jobs.values()];
    let active=list.filter(job=>job.active).length;
    for(const job of list) {
      if(this.paused || active>=this.limit) break;
      if(job.active) continue;
      job.active=true;
      active++;
      void this.run(job);
    }
    this.render({paused:this.paused,active,waiting:list.length-active,done:this.done});
  }
  async run(job) {
    try {
      job.progress("正在下载…");
      const result=await job.task();
      if(result) this.done++;
      job.resolve(result);
    } catch(error) {job.reject(error)}
    finally {this.jobs.delete(job.id);this.pump()}
  }
  pause(value){this.paused=value;this.pump()}
  clear(){
    for(const [id,job] of this.jobs) if(!job.active) {
      this.jobs.delete(id);
      job.reject(new Error("cancelled"));
    }
    this.pump();
  }
}
if(typeof module!=="undefined") module.exports=DownloadQueue;
