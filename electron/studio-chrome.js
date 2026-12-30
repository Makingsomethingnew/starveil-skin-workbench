"use strict";
(()=>{
 if(window!==window.top||!window.studioWindow)return;
 const header=document.querySelector(".titlebar-strip,.community-titlebar");
 if(!header)return;
 const bar=document.createElement("div");bar.className="window-buttons";
 const glyphs={minimize:"M3 8h10",maximize:"M3 3h10v10H3z",restore:"M3 6h7v7H3z M6 4V3h7v7h-1",close:"M3 3l10 10M13 3L3 13"};
 let timer;
 function sync(max){
  const b=bar.children[1];
  b.title=max?"还原":"最大化";b.setAttribute("aria-label",b.title);
  b.querySelector("path").setAttribute("d",max?glyphs.restore:glyphs.maximize);
 }
 for(const [name,label] of [["minimize","最小化"],["maximize","最大化"],["close","关闭"]]){
  const b=document.createElement("button");b.type="button";b.title=label;b.setAttribute("aria-label",label);
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg"),p=document.createElementNS(svg.namespaceURI,"path");
  svg.setAttribute("viewBox","0 0 16 16");p.setAttribute("d",glyphs[name]);svg.append(p);b.append(svg);bar.append(b);
  b.onclick=()=>window.studioWindow.action(name).then(sync).catch(()=>{});
 }
 header.append(bar);
 const refresh=()=>window.studioWindow.action("state").then(sync).catch(()=>{});
 window.addEventListener("resize",()=>{clearTimeout(timer);timer=setTimeout(refresh,160)});
 refresh();
})();
