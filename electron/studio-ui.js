"use strict";
globalThis.createStudioUI=function({field,refresh,toast}){
  const root=document.body, reduced=matchMedia("(prefers-reduced-motion: reduce)");
  const panel=field("panel-appearance"), grip=field("tune-divider"), aside=field("appearance-controls");
  let ratio=0,drag=null,queued=0;
  try {const r=Number(localStorage.getItem("studio.tuneFraction"));if(r>=.12&&r<=.6)ratio=r;}catch{}
  function bounds(){return {min:266,max:Math.max(266,Math.min(470,panel.clientWidth-455))};}
  function setWidth(value){
    const {min,max}=bounds();
    if(!value)panel.style.removeProperty("--tune-width");
    else panel.style.setProperty("--tune-width",Math.round(Math.max(min,Math.min(max,value)))+"px");
    grip.setAttribute("aria-valuemin",min);grip.setAttribute("aria-valuemax",max);
    grip.setAttribute("aria-valuenow",Math.max(min,Math.min(max,aside.offsetWidth)));
    grip.tabIndex=max>min?0:-1;
    grip.setAttribute("aria-disabled",String(max===min));
  }
  function persist(value){
    setWidth(value);
    ratio=value && panel.clientWidth ? aside.offsetWidth/panel.clientWidth : 0;
    try{if(ratio)localStorage.setItem("studio.tuneFraction",String(ratio));else localStorage.removeItem("studio.tuneFraction")}catch{}
  }
  const restore=()=>{if(panel.clientWidth&&!drag)setWidth(ratio*panel.clientWidth)};
  new ResizeObserver(restore).observe(panel);
  grip.addEventListener("pointerdown",e=>{
    if(e.button!==0||!e.isPrimary||grip.tabIndex<0)return;
    e.preventDefault();grip.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,at:e.clientX,width:aside.offsetWidth};
    root.classList.add("tune-resizing");
  });
  grip.addEventListener("pointermove",e=>{
    if(e.pointerId!==drag?.id)return;
    drag.next=drag.width+drag.at-e.clientX;
    if(!queued)queued=requestAnimationFrame(()=>{queued=0;if(drag)setWidth(drag.next)});
  });
  function finish(e){
    if(!drag||e.pointerId!==drag.id)return;
    const value=drag.width+drag.at-e.clientX;drag=null;
    cancelAnimationFrame(queued);queued=0;root.classList.remove("tune-resizing");
    if(e.type==="pointerup")persist(value);else restore();
  }
  for(const name of ["pointerup","lostpointercapture","pointercancel"])grip.addEventListener(name,finish);
  grip.addEventListener("dblclick",()=>persist(0));
  grip.addEventListener("keydown",e=>{
    if(e.altKey||e.ctrlKey||e.metaKey)return;
    const step=e.shiftKey?32:8;
    const changes={ArrowLeft:aside.offsetWidth+step,ArrowRight:aside.offsetWidth-step,Home:0,End:bounds().max};
    if(Object.hasOwn(changes,e.key)){e.preventDefault();persist(changes[e.key]);}
  });
  const artist=document.querySelector(".tune-header .painter");
  let restoreFace;
  function express(face){
    if(document.hidden||root.classList.contains("eco-mode")||reduced.matches||!artist.offsetWidth)return;
    clearTimeout(restoreFace);
    artist.src="artist-"+face+".png";
    artist.animate([{transform:"translateY(2px)"},{transform:"translateY(-3px) rotate(3deg)",offset:.4},{transform:"none"}],{duration:360});
    restoreFace=setTimeout(()=>{artist.src="artist-rest.png"},1700);
  }
  let hovered=null, tilting=0, nextPointer;
  function clearTilt(){
    cancelAnimationFrame(tilting);tilting=0;
    if(hovered){hovered.style.removeProperty("--tilt-x");hovered.style.removeProperty("--tilt-y");hovered=null;}
  }
  const rail=field("quick-themes");
  rail.addEventListener("pointermove",e=>{
    const card=e.target.closest(".quick-theme");
    if(e.pointerType!=="mouse"||e.buttons||reduced.matches||root.classList.contains("eco-mode")||!card)return clearTilt();
    if(hovered!==card)clearTilt();
    hovered=card;nextPointer=e;
    if(!tilting)tilting=requestAnimationFrame(()=>{
      tilting=0;if(!hovered?.isConnected)return clearTilt();
      const r=hovered.getBoundingClientRect();
      if(!r.width || !r.height)return;
      hovered.style.setProperty("--tilt-x",((.5-(nextPointer.clientY-r.y)/r.height)*6).toFixed(1)+"deg");
      hovered.style.setProperty("--tilt-y",(((nextPointer.clientX-r.x)/r.width-.5)*7).toFixed(1)+"deg");
    });
  },{passive:true});
  for(const name of ["scroll","pointerleave","dragstart","pointerdown"])rail.addEventListener(name,clearTilt,{passive:true});
  const catalog=globalThis.studioScenes;
  let state={settings:catalog.options(),active:"daily"};
  const open=field("studio-scene-toggle"),modal=field("studio-scene"),choices=field("scene-choices");
  const descriptions=["沿用壁纸调色","柔和降亮","提高文字对比","少遮罩，显原色","暂停动态背景","按时间和电源"];
  const drawings=["M10 1v2m0 14v2M1 10h2m14 0h2M4 4l1 1m10 10 1 1M4 16l1-1M15 5l1-1M14 10a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
    "M8 2.4A8 8 0 1 0 17.6 12 7 7 0 0 1 8 2.4ZM14 3v4m-2-2h4","M6 5l-5 5 5 5m8-10 5 5-5 5M12 3 8 17",
    "M2 7V3h5m6 0h5v4m0 6v4h-5m-6 0H2v-4m3 1 4-5 3 3 2-2 2 2",
    "M17 2C15 6 2 3 3 13c1 6 10 5 13-2 1-2 1-6 1-9ZM2 18l10-9",
    "M17 10a7 7 0 1 1-7-7m0 3v4l3 2m2-10v5m-2.5-2.5h5"];
  const labels=catalog.labels;
  for(const [index,id] of catalog.modes.entries()){
    const box=document.createElement("label"),input=document.createElement("input");
    input.type="radio";input.name="mode";input.value=id;
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d",drawings[index]);
    svg.append(path);svg.setAttribute("aria-hidden","true");svg.setAttribute("viewBox","0 0 20 20");svg.classList.add("ui-icon");
    const caption=document.createElement("strong"),detail=document.createElement("small");
    caption.textContent=labels[id];detail.textContent=descriptions[index];box.append(input,svg,caption,detail);choices.append(box);
  }
  function refreshSceneOptions(){
    const auto=choices.querySelector(":checked")?.value==="auto";
    field("scene-clock").hidden=!auto;
    for(const id of ["scene-to","scene-from"])field(id).disabled=!auto;
    field("scene-hint").textContent=auto?"夜间使用深夜模式，其他时间使用日常模式。":"启用后同步到已挂载的客户端。";
  }
  function receive(update){
    if(!update||!catalog.valid(update.settings)||!catalog.modes.includes(update.active))return;
    state=update;
    const label=labels[state.active];
    open.querySelector("span").textContent=label;
    const text="情景模式 · "+(state.settings.mode==="auto"?"自动 / ":"")+label;
    open.title=text;open.setAttribute("aria-label",text);
    const icon=choices.querySelector('input[value="'+state.active+'"] + svg');
    open.querySelector("svg").replaceWith(icon.cloneNode(true));
    root.dataset.scene=state.active;
    refresh(state.active);
  }
  open.addEventListener("click",()=>{
    const s=state.settings;
    const radio=choices.querySelector('input[value="'+s.mode+'"]');
    radio.checked=true;field("scene-from").value=s.from;field("scene-to").value=s.to;field("scene-battery").checked=s.battery;
    refreshSceneOptions();modal.showModal();radio.focus();
  });
  choices.addEventListener("change",refreshSceneOptions);
  field("scene-close").onclick=()=>modal.close();
  field("scene-form").onsubmit=async e=>{
    e.preventDefault();
    const mode=choices.querySelector(":checked")?.value;
    const draft=mode!=="auto"?{...state.settings,mode}:{mode,from:field("scene-from").value,to:field("scene-to").value,battery:field("scene-battery").checked};
    if(!catalog.valid(draft)){field("scene-hint").textContent="请设置不同的开始和结束时间。";return}
    const ok=field("confirm-scene");ok.disabled=true;
    try{
      const next=await window.themePreview.scene(draft);
      if(!next?.active)throw Error();
      receive(next);modal.close();
      toast(next.deferred?"情景已保存，客户端将在下次应用时更新。":"已启用"+labels[next.active]+"情景");
    }catch{field("scene-hint").textContent="情景未保存，请确认未处于安全模式。";}
    finally{ok.disabled=false;}
  };
  const api=window.themePreview;
  let received=false;
  api.onSceneChanged?.(next=>{received=true;receive(next)});
  api.scene?.().then(next=>{if(!received)receive(next)}).catch(()=>{});
  function color(hex){
    if(!/^#[0-9a-f]{6}$/i.test(hex))hex="#7153cf";
    const [r,g,b]=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255);
    const max=Math.max(r,g,b),d=max-Math.min(r,g,b);
    const angle=d<.06?254:Math.round((360+60*(max===r?(g-b)/d:max===g?(b-r)/d+2:(r-g)/d+4))%360);
    if(root.style.getPropertyValue("--art-hue")!==String(angle))root.style.setProperty("--art-hue",String(angle));
  }
  return {express,color};
};
