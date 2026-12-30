"use strict";
// Share the same transient overrides between the preview and the external skin.
(function(){
  const modes=Object.freeze(["daily","night","code","immersive","eco","auto"]);
  const labels={daily:"日常",night:"深夜",code:"编程",immersive:"沉浸",eco:"节能",auto:"自动"};
  function minutes(time){
    if(typeof time!=="string"||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return -1;
    return +time.slice(0,2)*60 + Number(time.slice(3));
  }
  function valid(s){
    return !!s && modes.includes(s.mode) && minutes(s.from)>=0 && minutes(s.to)>=0 &&
      s.from!==s.to && typeof s.battery==="boolean";
  }
  function options(value){
    const {mode,from,to,battery}=valid(value)?value:{mode:"daily",from:"22:00",to:"07:00",battery:true};
    return {mode,from,to,battery};
  }
  function resolve(settings,onBattery,time=new Date()){
    const s=options(settings);
    if(s.mode!=="auto")return s.mode;
    if(s.battery&&onBattery)return "eco";
    const now=time.getHours()*60+time.getMinutes(),a=minutes(s.from),b=minutes(s.to);
    const night=a>b?now>=a||now<b:now>=a&&now<b;
    return night?"night":"daily";
  }
  function apply(base,active){
    if(!base || !modes.includes(active) || active==="daily" || active==="auto")return base;
    const v={...base};
    if(active==="night"){
      v.shade=Math.max(52,Number(v.shade??36));
      v.bgBrightness=Math.min(82,Number(v.bgBrightness??100));
    }
    if(active==="code"){
      v.shade=Math.max(64,Number(v.shade??36));
      v.sidebar=Math.max(88,Number(v.sidebar??74));
      v.bubble=Math.max(76,Number(v.bubble??62));
      v.composer=Math.max(92,Number(v.composer??84));
      v.bgBrightness=Math.min(94,Number(v.bgBrightness??100));
    }
    if(active==="immersive"){
      v.shade=Math.min(25,Number(v.shade??36));
      v.bgBlur=0;
      v.sidebar=Math.min(62,Number(v.sidebar??74));
    }
    if(active==="eco"){v.blur=0;v.bgBlur=0;}
    return v;
  }
  const api=Object.freeze({modes,labels,valid,options,resolve,apply});
  if(typeof module==="object" && module.exports) module.exports=api;
  else globalThis.studioScenes=api;
})();
