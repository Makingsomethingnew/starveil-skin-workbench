"use strict";

// Transient views stay inside the workbench. They never write a draft or call IPC.
globalThis.createPreviewInteractions = function createPreviewInteractions({
  viewport, wallpaper, motion, quick, toggle, sample, getTrial, paint, resumeMotion, report
}) {
  const element = (name, cls) => {
    const el = document.createElement(name);
    el.className = cls;
    return el;
  };
  const layer = element("div", "inspection-layer");
  layer.inert = true;
  layer.hidden = true;
  const label = element("span", "inspection-label");
  const after = element("span", "inspection-after");
  after.textContent = "调整后";
  const handle = element("button", "split-handle");
  handle.type = "button";
  handle.setAttribute("role", "slider");
  handle.setAttribute("aria-label", "调整前后分界线，方向键移动，Esc 退出");
  handle.setAttribute("aria-valuemin", "5");
  handle.setAttribute("aria-valuemax", "95");
  handle.title = "拖动分界线，双击居中，Esc 退出";
  handle.append(element("span", "split-grip"));
  label.hidden = after.hidden = handle.hidden = true;
  viewport.append(layer, label, after, handle);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const energySaving = () => document.body.classList.contains("eco-mode");
  const light = () => reduced.matches || energySaving();
  let mode = "", source = "", baseline = null, locked = true;
  let candidate, pending, timer, generation = 0, drag = null, percent = 50;
  let resume = false;
  const original = () => viewport.classList.contains("is-shell-peek");
  const available = () => !locked && !document.hidden && !original() &&
    !viewport.matches(":popover-open") && !document.querySelector("dialog[open]");

  function setPosition(value) {
    percent = Math.max(5, Math.min(95, Math.round(value)));
    viewport.style.setProperty("--split-point",percent + "%");
    handle.setAttribute("aria-valuenow",String(percent));
    handle.setAttribute("aria-valuetext","调整前占 " + percent + "%");
  }
  function releaseMedia(media) {
    if (!media) return;
    if (media instanceof HTMLVideoElement) {
      media.onloadeddata = media.onerror = null;
      media.pause();
      media.removeAttribute("src");
      media.load();
    } else if (media instanceof HTMLCanvasElement) {
      media.width = media.height = 1;
    } else media.removeAttribute("src");
  }
  function close() {
    if (!mode && !candidate && !pending) return;
    generation++;
    clearTimeout(timer);
    candidate?.classList.remove("is-trying");
    candidate = null;
    releaseMedia(pending);
    pending = null;
    if (drag && handle.hasPointerCapture(drag.id)) handle.releasePointerCapture(drag.id);
    drag = null;
    mode = "";
    viewport.classList.remove("is-split","is-trying");
    toggle.setAttribute("aria-pressed","false");
    layer.hidden = label.hidden = after.hidden = handle.hidden = true;
    releaseMedia(layer.querySelector(".inspection-media"));
    layer.replaceChildren();
    if (resume) { resume = false; resumeMotion(); }
  }
  function copySample() {
    const copy = sample.cloneNode(true);
    for (const node of copy.querySelectorAll("[id]")) node.removeAttribute("id");
    return copy;
  }
  function mount(media, look, title, split) {
    if (!motion.hidden && !motion.paused) { resume = true; motion.pause(); }
    const shade = element("div","inspection-shade");
    if (media) media.className = "inspection-media";
    layer.replaceChildren(...(media ? [media] : []),shade,copySample());
    paint(layer,media,shade,look);
    label.textContent = title;
    mode = split ? "split" : "trial";
    viewport.classList.toggle("is-split",split);
    viewport.classList.toggle("is-trying",!split);
    toggle.setAttribute("aria-pressed",String(split));
    label.hidden = layer.hidden = false;
    after.hidden = handle.hidden = !split;
    if (split) setPosition(50);
  }
  function still(video) {
    if (video.readyState < 2 || !video.videoWidth) return null;
    const scale = Math.min(1,1600/Math.max(video.videoWidth,video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1,Math.round(video.videoWidth*scale));
    canvas.height = Math.max(1,Math.round(video.videoHeight*scale));
    try { canvas.getContext("2d").drawImage(video,0,0,canvas.width,canvas.height); }
    catch { return null; }
    return canvas;
  }

  toggle.addEventListener("click",event => {
    const wasOpen = mode === "split";
    close();
    if (wasOpen || !available() || !baseline) return;
    let media = null;
    if (!motion.hidden) media = still(motion);
    else if (!wallpaper.hidden && wallpaper.complete && wallpaper.naturalWidth) {
      media = new Image();
      media.src = wallpaper.currentSrc || wallpaper.src;
    }
    if (source && !media) return report("画面还在加载，请稍后再对比");
    mount(media,baseline,motion.hidden ? "调整前" : "调整前 · 定格",true);
    if (!event.detail) handle.focus({preventScroll:true});
  });
  handle.addEventListener("pointerdown",event => {
    if (!event.isPrimary || event.button !== 0) return;
    const rect = viewport.getBoundingClientRect();
    drag = {id:event.pointerId,x:event.clientX,start:percent,width:rect.width};
    handle.setPointerCapture(drag.id);
    event.preventDefault();
    event.stopPropagation();
  });
  handle.addEventListener("pointermove",event => {
    if (drag?.id === event.pointerId && drag.width)
      setPosition(drag.start + (event.clientX-drag.x)*100/drag.width);
  });
  for (const type of ["pointerup","pointercancel","lostpointercapture"]) {
    handle.addEventListener(type,event => { if (drag?.id === event.pointerId) drag=null; });
  }
  handle.addEventListener("dblclick",event => { event.stopPropagation(); setPosition(50); });
  handle.addEventListener("keydown",event => {
    const stride = event.shiftKey ? 10 : 1;
    const moves = {ArrowLeft:percent-stride,ArrowRight:percent+stride,Home:5,End:95,Enter:50};
    if (!Object.hasOwn(moves,event.key)) return;
    event.preventDefault();
    setPosition(moves[event.key]);
  });

  function cancelTrial() {
    if (mode !== "split") close();
  }
  function preview(card, item, ticket) {
    const current = () => ticket === generation && available() && !energySaving() &&
      card.isConnected && card.matches(":hover") && card.getAttribute("aria-pressed") !== "true";
    const show = media => {
      if (ticket !== generation) { releaseMedia(media); return; }
      if (!current()) return cancelTrial();
      pending = null;
      card.classList.add("is-trying");
      mount(media,item.look,"试穿 · " + item.name,false);
    };
    if (!current()) return cancelTrial();
    if (!item.src) return show(null);
    if (item.video) {
      const video = pending = document.createElement("video");
      video.muted = true;
      video.preload = "auto";
      video.onloadeddata = () => {
        const image = current() && still(video);
        releaseMedia(video);
        if (ticket !== generation) return;
        pending = null;
        if (image) show(image); else cancelTrial();
      };
      video.onerror = () => { if (ticket===generation) cancelTrial(); };
      video.src = item.src;
      return;
    }
    const image = pending = new Image();
    image.decoding = "async";
    image.src = item.src;
    image.decode().then(() => show(image),() => { if (ticket===generation) cancelTrial(); });
  }
  quick.addEventListener("pointerover",event => {
    const card = event.target.closest(".quick-theme");
    if (event.pointerType==="touch" || event.buttons || card === candidate || mode === "split") return;
    cancelTrial();
    if (!card || !available() || energySaving() || card.getAttribute("aria-pressed")==="true") return;
    candidate = card;
    const ticket = ++generation;
    timer = setTimeout(() => {
      if (ticket!==generation) return;
      const item = getTrial(card.dataset.quickId);
      if (item) preview(card,item,ticket); else cancelTrial();
    },400);
  });
  quick.addEventListener("pointerout",event => {
    if (candidate && !candidate.contains(event.relatedTarget)) cancelTrial();
  });
  for (const type of ["pointerdown","dragstart","scroll","focusout","pointercancel"]) {
    quick.addEventListener(type,cancelTrial);
  }
  quick.addEventListener("wheel",event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || !event.deltaY ||
        Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const max = quick.scrollWidth - quick.clientWidth;
    if (max<=1 || (event.deltaY<0 ? quick.scrollLeft<=0 : quick.scrollLeft>=max-1)) return;
    event.preventDefault();
    cancelTrial();
    const factor = event.deltaMode===1 ? 28 : event.deltaMode===2 ? quick.clientWidth : 1;
    quick.scrollBy({left:event.deltaY*factor,behavior:light() || Math.abs(event.deltaY)<40 ? "instant" : "smooth"});
  },{passive:false});

  // Keep helper text out of the artwork unless the pointer or keyboard is active.
  let idleTimer;
  function quiet() { clearTimeout(idleTimer); viewport.classList.add("is-quiet"); }
  function wake() {
    viewport.classList.remove("is-quiet");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(quiet,2200);
  }
  viewport.addEventListener("pointermove",wake,{passive:true});
  viewport.addEventListener("pointerleave",quiet);
  viewport.addEventListener("focusin",wake);
  wake();

  const bubble = element("output","range-bubble");
  bubble.hidden = true;
  bubble.setAttribute("aria-hidden","true");
  document.body.append(bubble);
  let activeRange, bubbleTimer, rangeRect, gap;
  const hideBubble = () => {
    clearTimeout(bubbleTimer);
    bubble.hidden = true;
    activeRange = null;
  };
  const controls = document.getElementById("appearance-controls");
  function showBubble(control) {
    if (activeRange!==control) {
      activeRange = control;
      rangeRect = control.getBoundingClientRect();
      // Measure once per drag. Keep the value clear of both rows of inputs.
      const heading = control.parentElement.querySelector(".range-heading");
      const label = heading?.querySelector("label")?.getBoundingClientRect();
      const actions = heading?.querySelector(".range-actions")?.getBoundingClientRect();
      gap = label && actions && actions.left-label.right>=60 && rangeRect.top>=38
        ? {min:label.right+30, max:actions.left-30} : null;
    }
    const fraction=(Number(control.value)-Number(control.min))/(Number(control.max)-Number(control.min) || 1);
    const x=rangeRect.left+8+fraction*(rangeRect.width-16);
    const center = gap ? Math.max(gap.min,Math.min(gap.max,x)) : x+(fraction>.5 ? -42 : 42);
    bubble.style.left = Math.max(28,Math.min(innerWidth-28,center))+"px";
    bubble.style.top = (gap ? rangeRect.top-30 : rangeRect.top+rangeRect.height/2-12)+"px";
    bubble.classList.toggle("pointed",Boolean(gap && Math.abs(x-center)<=15));
    bubble.style.setProperty("--tip-x",(x-center)+"px");
    bubble.textContent = control.value + (control.id==="blur" || control.id==="bgBlur" ? " px" : "%");
    bubble.hidden = false;
    clearTimeout(bubbleTimer);
  }
  controls.addEventListener("pointerdown",e=>{
    if (e.button===0 && e.target.matches("input[type=range]:enabled")) showBubble(e.target);
  });
  controls.addEventListener("input",e=>{
    if (!e.isTrusted || !e.target.matches("input[type=range]:enabled")) return;
    showBubble(e.target);
    if (!e.target.matches(":active")) bubbleTimer=setTimeout(hideBubble,850);
  });
  for(const type of ["pointerup","pointercancel"]) document.addEventListener(type,hideBubble,true);
  controls.addEventListener("focusout",e=>{ if (e.target===activeRange) hideBubble(); });
  controls.addEventListener("scroll",hideBubble,{passive:true});
  window.addEventListener("resize",hideBubble);
  window.addEventListener("blur",() => { hideBubble(); cancelTrial(); quiet(); });
  document.addEventListener("visibilitychange",() => {
    if (document.hidden) { hideBubble(); close(); quiet(); }
  });
  document.addEventListener("keydown",event => {
    if (event.key!=="Escape" || (!mode && !candidate) || document.querySelector("dialog[open]")) return;
    const focused = document.activeElement===handle;
    close();
    if (focused) toggle.focus({preventScroll:true});
    event.preventDefault();
  });
  return {
    close, cancelTrial, hideBubble,
    freezesVideo: () => mode==="split" && !motion.hidden,
    refreshSample() {
      const current = layer.querySelector(".window-sample");
      if (current) current.replaceWith(copySample());
    },
    sync(src, originalLook, changed, blocked) {
      if (src!==source || originalLook!==baseline || blocked || (!changed && mode==="split")) close();
      source = src;
      baseline = originalLook;
      locked = blocked;
      toggle.disabled = blocked || !changed;
      toggle.title = !changed ? "调整参数后可左右对比" : mode==="split" ? "退出左右对比（Esc）" : "左右对比调整前后";
    }
  };
};
