"use strict";

// The preview owns the video and the saved settings. This editor only tracks
// unsaved fields and compact waveform samples, never paths or decoded media.
globalThis.createClipEditor = function createClipEditor({field,video,seekPreview,refreshCutMeter,stopCut}) {
  const keys=["start","end","speed","in","out"];
  const fields=keys.map(k=>field("cut-"+k));
  const handles=[field("trim-in"),field("trim-out")];
  const steps=[field("frame-back"),field("frame-next")];
  const reset=field("clip-discard"), canvas=field("clip-wave"), seek=field("cut-seek");
  const ctx=canvas.getContext("2d"), cache=new Map(), storageKey="studio.clipDrafts.v1";
  let source="",base="",previous="",generation=0,callback=0,lastFrame=null,period=1/30;
  let drag=null, lastDragAt=0, pendingDecode=null;
  const snapshot=()=>JSON.stringify(fields.map(el=>el.value===""?"":String(Number(el.value))));
  function assign(raw){
    let a;
    try{a=JSON.parse(raw);}catch{return false;}
    if(!Array.isArray(a)||a.length!==fields.length||!a.every(x=>typeof x==="string"&&/^(?:-?\d{1,8}(?:\.\d{1,9})?)?$/.test(x))||
       !Array.from(fields[2].options).some(o=>o.value===a[2]))return false;
    a.forEach((v,i)=>{fields[i].value=v;});
    return true;
  }
  function drafts(){
    try {
      const a=JSON.parse(localStorage.getItem(storageKey)||"[]");
      if(Array.isArray(a))return a.slice(-8).filter(d=>typeof d?.key==="string"&&typeof d.base==="string"&&typeof d.values==="string");
    } catch {}
    return [];
  }
  function remember(){
    if(!source)return;
    const values=snapshot();
    reset.hidden=values===base;
    if(previous===values)return;
    previous=values;
    if(source.startsWith("session:"))return;
    const list=drafts().filter(d=>d.key!==source);
    if(values!==base)list.push({key:source,base,values});
    try { localStorage.setItem(storageKey,JSON.stringify(list.slice(-8))); } catch {}
  }
  function draw(samples) {
    ctx.clearRect(0,0,canvas.width,canvas.height);
    seek.title=samples?"音频波形 · 拖动定位，左右两端裁剪":"仅显示时间轴 · 拖动定位，左右两端裁剪";
    canvas.dataset.ready=String(Boolean(samples));
    ctx.fillStyle="#8360cb";
    if(!samples){ctx.fillRect(0,canvas.height/2-1,canvas.width,2);return;}
    const w=canvas.width/samples.length, mid=canvas.height/2;
    for(let i=0;i<samples.length;i++) {
      const h=Math.max(1,samples[i]*(mid-3));
      ctx.fillRect(i*w,mid-h,w-1,2*h);
    }
  }
  async function waveform(ticket,key){
    if(cache.has(key)){draw(cache.get(key));return;}
    if(video.duration>120||video.duration<0.5||!window.themePreview.clipAnalysis)return;
    // A quickly closed/reopened dialog must not spawn parallel decoders.
    if(pendingDecode)await pendingDecode;
    if(ticket!==generation)return;
    const decode=async()=>{
      const bytes=await window.themePreview.clipAnalysis();
      if(ticket!==generation||!bytes?.byteLength||bytes.byteLength>32*1024*1024)return;
      const audio=new OfflineAudioContext(1,1,8000);
      const data=bytes instanceof ArrayBuffer?bytes:
        bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
      const buffer=await audio.decodeAudioData(data);
      if(ticket!==generation||Math.abs(buffer.duration-video.duration)>0.5)return;
      const peaks=new Float32Array(350);
      for(let c=0;c<buffer.numberOfChannels;c++){
        const channel=buffer.getChannelData(c);
        for(let i=0;i<peaks.length;i++){
          const end=Math.floor((i+1)*channel.length/peaks.length);
          let peak=peaks[i];
          for(let j=Math.floor(i*channel.length/peaks.length);j<end;j++)peak=Math.max(peak,Math.abs(channel[j]));
          peaks[i]=peak;
        }
      }
      const max=Math.max(.02,...peaks);
      for(let i=0;i<peaks.length;i++)peaks[i]=Math.sqrt(peaks[i]/max);
      if(!key.startsWith("session:")){
        cache.set(key,peaks);
        if(cache.size>6)cache.delete(cache.keys().next().value);
      }
      draw(peaks);
    };
    pendingDecode=decode().catch(()=>{}); // Some supported videos have no decodable audio.
    await pendingDecode;
    if(ticket===generation)pendingDecode=null;
  }
  function bounds(index){
    const start=Number(fields[0].value)||0, end=Number(fields[1].value)||video.duration;
    const min=index?Math.min(video.duration,Math.max(.5,start+.5)):0;
    const max=index?Math.min(3600.5,video.duration):Math.min(3600,video.duration-.5,end-.5);
    return {min,max,value:index?end:start};
  }
  function paint(){
    if(!source)return;
    remember();
    handles.forEach((el,i)=>{
      const {min,max,value}=bounds(i);
      el.hidden=video.duration<.5||min>max;
      el.style.left=Math.max(0,Math.min(100,value*100/video.duration))+"%";
      for(const [k,v] of Object.entries({min,max,now:value}))el.setAttribute("aria-value"+k,v.toFixed(2));
      el.setAttribute("aria-valuetext",value.toFixed(2)+" 秒");
    });
  }
  function trim(index,time,commit){
    if(!source)return;
    const {min,max}=bounds(index);
    const n=Math.min(max,Math.max(min,Math.round(time*100)/100));
    if(max<min||!Number.isFinite(n))return;
    fields[index].value=index&&n>=video.duration-.0049?"":n.toFixed(2);
    seekPreview(n);
    if(commit)fields[index].dispatchEvent(new Event("input",{bubbles:true}));
    else refreshCutMeter();
  }
  handles.forEach((el,i)=>{
    el.addEventListener("pointerdown",e=>{
      if(!e.isPrimary||e.button!==0||drag||!source)return;
      e.preventDefault();
      const rect=seek.getBoundingClientRect();
      if(!rect.width)return;
      drag={pointer:e.pointerId,index:i,x:e.clientX,origin:bounds(i).value,scale:video.duration/rect.width};
      el.focus({preventScroll:true});
      el.setPointerCapture(e.pointerId);
      lastDragAt=0;
      stopCut();
    });
    for(const type of ["pointermove","pointerup"])el.addEventListener(type,e=>{
      if(drag?.pointer!==e.pointerId||drag.index!==i)return;
      const done=type==="pointerup";
      if(!done&&e.timeStamp-lastDragAt<32)return;
      const time=drag.origin+(e.clientX-drag.x)*drag.scale;
      if(done)drag=null;
      lastDragAt=e.timeStamp;
      trim(i,time,done);
    });
    for(const type of ["lostpointercapture","pointercancel"])el.addEventListener(type,e=>{
      if(drag?.pointer===e.pointerId)drag=null;
    });
    el.addEventListener("keydown",e=>{
      if(!source||e.altKey||e.ctrlKey||e.metaKey)return;
      const {min,max,value}=bounds(i), delta=e.shiftKey ? .1 : .01;
      const target={ArrowLeft:value-delta,ArrowRight:value+delta,ArrowUp:value+delta,ArrowDown:value-delta,Home:min,End:max};
      if(!Object.hasOwn(target,e.key))return;
      e.preventDefault();
      trim(i,target[e.key],true);
    });
  });
  function measureFrames(ticket) {
    if(!video.requestVideoFrameCallback)return;
    const timings=[];
    const sample=(_,frame)=>{
      if(generation!==ticket)return;
      if(lastFrame&&!video.seeking&&!video.paused) {
        const gap=(frame.mediaTime-lastFrame.mediaTime)/(frame.presentedFrames-lastFrame.presentedFrames);
        if(gap>=1/240&&gap<=.2){
          timings.push(gap);
          if(timings.length>15)timings.shift();
          if(timings.length>=3)period=[...timings].sort((a,b)=>a-b)[timings.length>>1];
        }
      }
      lastFrame=video.seeking?null:frame;
      callback=video.requestVideoFrameCallback(sample);
    };
    callback=video.requestVideoFrameCallback(sample);
  }
  video.addEventListener("seeking",()=>{lastFrame=null;});
  steps.forEach((el,i)=>{
    el.onclick=()=>{
      if(!source)return;
      const t=video.currentTime;
      seekPreview(Math.max(0,Math.min(video.duration,t+(i?period:-period))));
    };
    el.onpointerenter=()=>{el.title=el.getAttribute("aria-label")+" · 约 "+Math.round(1/period)+" 帧/秒";};
  });
  reset.onclick=()=>{
    if(!source)return;
    stopCut();
    assign(base);
    refreshCutMeter();
    seekPreview(Number(fields[0].value));
    field("video-info").textContent="已恢复上次保存的设置。";
  };
  function close(){
    remember();
    generation++;
    if(callback)video.cancelVideoFrameCallback(callback);
    callback=0;drag=lastFrame=null;source=base=previous="";
    reset.hidden=true;
    for(const el of handles)el.hidden=true;
    for(const el of steps)el.disabled=true;
    draw(null);
  }
  close();
  return {
    close,paint,snapshot,
    open(builtin){
      close();
      if(!Number.isFinite(video.duration)||video.duration<=0)return false;
      const name=new URL(video.currentSrc||video.src).pathname.split("/").pop();
      const uuid=name.match(/^([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})\./i)?.[1];
      source=(builtin?"builtin:"+builtin:uuid?"local:"+uuid:"session:"+generation)+":"+Math.round(video.duration*1000);
      base=snapshot();
      const draft=drafts().find(d=>d.key===source&&d.base===base);
      const restored=!!draft&&assign(draft.values);
      period=builtin?1/24:1/30;
      for(const el of steps)el.disabled=false;
      measureFrames(generation);
      void waveform(generation,source);
      paint();
      return restored;
    },
    saved(values){if(source){base=values;previous="";remember();}}
  };
};
