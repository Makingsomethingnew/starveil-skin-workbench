"use strict";

// Keep scrolling and focus independent of choosing a skin or applying it.
globalThis.createSkinRail = function createSkinRail(field, cancelTrial) {
  const rail = field("quick-themes");
  const source = field("quick-source");
  const tabs = [...field("quick-groups").querySelectorAll("button")];
  const pager = field("quick-pager");
  const prev = field("quick-prev"), next = field("quick-next");
  const range = field("quick-range");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const positions = new Map();
  let group = source.value, cards = [], selected = "", activeCard = null, tabStop = null;
  let appliedId, appliedUrl, connected, invalidated = true;
  let frame = 0, reveal = null, lastWidth = 0;
  let paging = null;

  try {
    const saved = localStorage.getItem("studio.quickSource");
    if (tabs.some(tab => tab.dataset.source === saved)) source.value = group = saved;
  } catch {}

  function syncTabs() {
    for (const tab of tabs) {
      const current = tab.dataset.source === group;
      tab.setAttribute("aria-pressed",String(current));
      tab.tabIndex = current ? 0 : -1;
    }
  }
  syncTabs();
  function switchGroup(tab) {
    if (tab.dataset.source === group) return;
    source.value = tab.dataset.source;
    source.dispatchEvent(new Event("change", { bubbles:true }));
  }
  for (const tab of tabs) tab.addEventListener("click", () => switchGroup(tab));
  function destination(event, items) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return null;
    const index = items.indexOf(event.target);
    if (index < 0) return null;
    const moves = { ArrowLeft:index-1, ArrowRight:index+1, Home:0, End:items.length-1 };
    if (!Object.hasOwn(moves,event.key)) return null;
    event.preventDefault();
    return items[Math.max(0,Math.min(items.length-1,moves[event.key]))];
  }
  field("quick-groups").addEventListener("keydown", event => {
    const tab = destination(event,tabs);
    if (tab) { switchGroup(tab); tab.focus({preventScroll:true}); }
  });

  function layout() {
    const width = rail.clientWidth;
    if (!width || cards.length < 2) return null;
    // Averaging the span avoids accumulating a rounded pixel on each card at high DPI.
    const step = (cards.at(-1).offsetLeft - cards[0].offsetLeft) / (cards.length - 1);
    if (step <= 0) return null;
    const size = Math.min(cards.length,Math.max(1,Math.round(width/step)));
    const max = Math.max(0,rail.scrollWidth-width);
    const start = Math.min(cards.length-size,Math.max(0,Math.round(rail.scrollLeft/step)));
    return { width, size, start, max, step };
  }
  function stopPaging() {
    if (!paging) return;
    cancelAnimationFrame(paging.frame);
    paging = null;
    rail.style.removeProperty("scroll-snap-type");
    schedule();
  }
  function jump(index, metrics, smooth) {
    const start = Math.max(0,Math.min(cards.length-metrics.size,index));
    const left = Math.min(metrics.max,start*metrics.step);
    const from = rail.scrollLeft;
    stopPaging();
    const animate = smooth && !reduced.matches && !document.body.classList.contains("eco-mode");
    if (!animate || Math.abs(left-from)<1) {
      rail.scrollTo({left,behavior:"instant"});
      return;
    }
    // Native smooth scrolling takes longer on wider displays. Suspend snapping
    // during a page turn so the same gesture has the same duration at every DPI.
    const began = performance.now();
    rail.style.scrollSnapType = "none";
    function tick(now) {
      const t = Math.max(0,Math.min(1,(now-began)/230));
      rail.scrollTo({left:left+(from-left)*(1-t)**3,behavior:"instant"});
      if (t===1) stopPaging();
      else paging.frame = requestAnimationFrame(tick);
    }
    paging = {start, frame:requestAnimationFrame(tick)};
    schedule();
  }
  function rove(card) {
    if (!card || tabStop === card) return;
    if (tabStop) tabStop.tabIndex = -1;
    card.tabIndex = 0;
    tabStop = card;
  }
  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const m = layout();
      if (!m || m.max <= 1) {
        pager.hidden = true;
        if (rail.clientWidth) reveal = null;
        return;
      }
      // Only reposition for a new selection or a resize, never on slider input.
      if (lastWidth !== m.width && !reveal) reveal = activeCard;
      lastWidth = m.width;
      if (reveal) {
        const index = cards.indexOf(reveal);
        reveal = null;
        if (index >= 0 && (index < m.start || index >= m.start + m.size)) {
          m.start = Math.min(cards.length-m.size, Math.floor(index/m.size)*m.size);
          jump(m.start,m,false);
        }
      }
      const text = (m.start+1)+"–"+(m.start+m.size)+" / "+cards.length;
      if (range.textContent !== text) range.textContent = text;
      const visible = card => {
        const index = cards.indexOf(card);
        return index >= m.start && index < m.start + m.size;
      };
      if (!rail.contains(document.activeElement) && !visible(tabStop)) {
        rove(visible(activeCard) ? activeCard : cards[m.start]);
      }
      const cursor = paging?.start ?? m.start;
      prev.disabled = cursor === 0;
      next.disabled = cursor + m.size >= cards.length;
      pager.hidden = false;
      positions.set(group, m.start);
    });
  }
  rail.addEventListener("scroll",()=>{ if (!paging) schedule(); },{passive:true});
  for (const type of ["wheel","pointerdown"]) {
    rail.addEventListener(type,stopPaging,{capture:true,passive:true});
  }
  new ResizeObserver(()=>{
    if (rail.clientWidth !== lastWidth) stopPaging();
    schedule();
  }).observe(rail);
  function page(dir) {
    const m = layout();
    if (!m) return;
    cancelTrial();
    // The final window may be shorter than a full step. Back up to the
    // previous page boundary instead of skipping its first few thumbnails.
    const start = paging?.start ?? m.start;
    const index = dir > 0 ? Math.floor(start/m.size)+1 : Math.ceil(start/m.size)-1;
    jump(index*m.size,m,true);
  }
  prev.addEventListener("click", () => page(-1));
  next.addEventListener("click", () => page(1));
  rail.addEventListener("keydown", event => {
    const target = destination(event,cards);
    if (!target) return;
    stopPaging();
    cancelTrial();
    rove(target);
    target.focus({preventScroll:true});
    reveal = target;
    schedule();
  });
  rail.addEventListener("focusin", event => {
    if (!event.target.matches(".quick-theme")) return;
    rove(event.target);
  });

  return {
    refreshPager: schedule,
    revealChoice(id) {
      stopPaging();
      // Follow explicit gallery picks, but keep manual browsing and startup restoration independent.
      const matches = card => card.dataset.quickId === id;
      if (!cards.some(matches)) {
        const fallback = id.startsWith("saved:") ? "recent" : "featured";
        switchGroup(tabs.find(tab => tab.dataset.source === fallback));
      }
      reveal = cards.find(matches);
      schedule();
    },
    rebuild(focusId) {
      stopPaging();
      const changed = group !== source.value;
      group = source.value;
      if (changed) {
        try { localStorage.setItem("studio.quickSource",group); } catch {}
        syncTabs();
      }
      cards = [...rail.querySelectorAll(".quick-theme")];
      tabStop = null;
      invalidated = true;
      const focused = focusId && cards.find(card=>card.dataset.quickId===focusId);
      if (focused) focused.focus({preventScroll:true});
      if (changed) {
        const m = layout();
        if (m) jump(positions.get(group) || 0,m,false);
      }
      schedule();
    },
    sync(id, online, applied) {
      if (!invalidated && selected===id && connected===online &&
          appliedId===applied?.id && appliedUrl===applied?.custom) return;
      const follow = selected !== id || invalidated;
      selected = id;
      connected = online;
      appliedId = applied?.id;
      appliedUrl = applied?.custom;
      activeCard = cards.find(card => card.dataset.quickId === selected);
      const focus = cards.includes(document.activeElement) ? document.activeElement :
        (!follow && tabStop) || activeCard || cards[0];
      for (const card of cards) {
        const inUse = connected && appliedId === card.dataset.themeId && (appliedUrl || "") === card.dataset.custom;
        const pressed = String(card === activeCard);
        if (card.getAttribute("aria-pressed") !== pressed) card.setAttribute("aria-pressed",pressed);
        if (card.dataset.inUse !== String(inUse)) card.dataset.inUse = String(inUse);
        const tabIndex = card === focus ? 0 : -1;
        if (card.tabIndex !== tabIndex) card.tabIndex = tabIndex;
      }
      tabStop = focus;
      invalidated = false;
      if (follow) { reveal = activeCard; schedule(); }
    }
  };
};
