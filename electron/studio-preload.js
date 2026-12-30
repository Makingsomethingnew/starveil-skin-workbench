"use strict";
// Decode at most two nearby stills. Video previews always use the existing single-player path.
globalThis.createStudioPreload = function({wallpaper, viewport, rail, enabled, metadata}) {
  const images=new Map(), budget=24*1024*1024;
  const unavailable=new Set();
  let width=0, height=0, scale=1;
  // The canonical src always stays the original. Only the workbench's rendered
  // candidate is reduced. A larger display, crop or popover uses the original.
  function candidate(meta) {
    if(!meta?.stage || unavailable.has(meta.stage) || viewport.matches(":popover-open"))return "";
    const w=width||viewport.clientWidth, h=height||viewport.clientHeight;
    const need=Math.max(w,h*meta.width/meta.height)*scale*devicePixelRatio;
    return need>0 && need<=1120 ? meta.stage : "";
  }
  function surface(src,zoom=scale) {
    scale=zoom;
    const next=src ? candidate(metadata(src)) : "";
    if(next===wallpaper.srcset)return;
    if(next)wallpaper.srcset=next;
    else wallpaper.removeAttribute("srcset");
  }
  const resize=()=>surface(wallpaper.hidden?"":wallpaper.getAttribute("src"));
  new ResizeObserver(entries=>{
    const box=entries[0].contentRect;
    width=box.width;height=box.height;
    resize();
  }).observe(viewport);
  window.addEventListener("resize",resize);
  viewport.addEventListener("toggle",resize);
  wallpaper.addEventListener("error",()=>{
    if(!wallpaper.srcset)return;
    unavailable.add(wallpaper.srcset);
    wallpaper.removeAttribute("srcset");
  });
  let decodeTimer, hoverTimer, expire, generation=0;
  const source=card=>{
    const img=card?.querySelector("img");
    return img?.dataset.original || img?.getAttribute("src");
  };
  function drop(key) {
    const current=images.get(key);
    images.delete(key);
    if(current && !current.img.complete) current.img.removeAttribute("src");
  }
  function clear(){
    generation++;
    clearTimeout(decodeTimer);clearTimeout(hoverTimer);clearTimeout(expire);
    for(const key of images.keys())drop(key);
  }
  function allowed(){
    return !document.hidden && !document.body.classList.contains("eco-mode") && enabled();
  }
  async function warm(src, manual=false){
    if(!allowed() || !src || wallpaper.getAttribute("src")===src || images.has(src) ||
       !/\.(?:webp|png|avif|jpe?g)(?:[?#].*)?$/i.test(src))return;
    const meta=metadata(src);
    if(!meta && !manual)return;
    const display=candidate(meta);
    const bytes=display ? Math.ceil(1120*1120*meta.height/meta.width*4) : meta ? meta.width*meta.height*4 : budget;
    if(!Number.isFinite(bytes)||bytes<=0||bytes>budget)return;
    let total=bytes;
    for(const entry of images.values())total+=entry.bytes;
    if(!manual && (images.size>=2 || total>budget))return;
    while(images.size && (images.size>=2 || total>budget)){
      const key=images.keys().next().value;
      total-=images.get(key).bytes;
      drop(key);
    }
    const img=new Image();
    img.decoding="async";img.fetchPriority=manual?"auto":"low";
    images.set(src,{img,bytes});
    img.src=display||src;
    clearTimeout(expire);expire=setTimeout(clear,8500);
    try { await img.decode(); }
    catch { if(images.get(src)?.img===img)drop(src); }
  }
  function nearby(){
    const ticket=++generation;
    clearTimeout(decodeTimer);
    if(!allowed()||wallpaper.hidden||!rail.clientWidth)return;
    const active=rail.querySelector('[aria-pressed=true]');
    if(!active)return;
    const candidates=[source(active.nextElementSibling),source(active.previousElementSibling)].filter(Boolean);
    for(const key of images.keys())if(!candidates.includes(key))drop(key);
    // Do not compete with a drag, a video, or a fast series of keyboard choices.
    decodeTimer=setTimeout(async()=>{
      for(const src of candidates){
        if(generation!==ticket || !allowed())return;
        await warm(src);
      }
    },125);
  }
  function hover(event){
    const card=event.target.closest?.(".theme,.quick-theme");
    if(!card || (event.relatedTarget instanceof Node && card.contains(event.relatedTarget)))return;
    clearTimeout(hoverTimer);
    if(!allowed())return;
    const src=source(card);
    hoverTimer=setTimeout(()=>warm(src,true),85);
  }
  document.addEventListener("pointerover",hover);
  document.addEventListener("focusin",hover);
  document.addEventListener("pointerout",event=>{
    const card=event.target.closest?.(".theme,.quick-theme");
    if(card && (!(event.relatedTarget instanceof Node)||!card.contains(event.relatedTarget)))clearTimeout(hoverTimer);
  });
  window.addEventListener("blur",clear);
  window.addEventListener("focus",nearby);
  window.addEventListener("pagehide",clear);
  document.addEventListener("visibilitychange",()=>document.hidden?clear():nearby());
  wallpaper.addEventListener("load",nearby);
  return {clear,nearby,surface,stats:()=>({size:images.size,bytes:[...images.values()].reduce((sum,i)=>sum+i.bytes,0)})};
};
