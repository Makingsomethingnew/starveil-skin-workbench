const {
  normalizeHexColor,
  contrastInkForHex,
  resolvePrimaryButtonPalette,
  directionalVeilGradient,
  computeStartupTimelineSegments,
  summarizeOverlayEvents,
  createAppearanceHistory,
  evaluateWallpaperReadability
} = globalThis.WorkbenchUtils;
const field = (id) => document.getElementById(id);
const grid = field("themes");
const builtinQuery = field("builtin-query");
const builtinFilterButtons = [...document.querySelectorAll("[data-builtin-filter]")];
let builtinFilter = "all";
const artStyle = field("art-style");
const sizePicker = field("card-size");
const follow = field("ambient-follow");
let workbenchScene="daily",performanceEco=false;
let studioUI;
const stylesByName = {
  二次元:/樱|绯|秘法|白龙|精灵|魔女|星光|灯火|少女|圣女|雪姬|骑士/,
  自然:/森林|雪原|海|雨|翠|樱|落日|月下/,
  暗色:/暗|夜|深渊|黑|雾都|影刃/,
  科幻: /MOSS|太空电梯|行星发动机|霓虹|机甲|齿轮/,
  奇幻: /深渊|秘法|翡翠|炽翼|星轨|沧海|银月|翠林|白龙/,
  和风: /樱|绯红灯火|月下影刃/,
  风景: /雪原|列车|森林|雨夜|星夜|灯火/,
  哥特: /绯夜|雾都/
};
try {
  follow.checked = localStorage.getItem("studio.follow") !== "off";
  const size = localStorage.getItem("studio.size");
  if (["128","168","224"].includes(size)) sizePicker.value = size;
} catch {}
function syncGallerySize() {
  grid.style.setProperty("--card-width", sizePicker.value + "px");
}
syncGallerySize();
sizePicker.addEventListener("change", () => {
  syncGallerySize();
  try { localStorage.setItem("studio.size", sizePicker.value); } catch {}
});
follow.addEventListener("change", () => {
  try { localStorage.setItem("studio.follow", follow.checked ? "on" : "off"); } catch {}
  refreshPreview();
});
artStyle.addEventListener("change", filterBuiltinThemes);
field("reset-gallery").addEventListener("click", () => {
  artStyle.value = builtinQuery.value = "";
  builtinFilterButtons[0].click();
  builtinQuery.focus();
});
function filterBuiltinThemes() {
  const query = builtinQuery.value.trim().toLocaleLowerCase();
  let count = 0;
  for (const card of grid.children) {
    const matchCategory = builtinFilter === "all" || card.dataset.category === builtinFilter;
    const matchQuery = card.dataset.searchLabel.includes(query);
    card.hidden = !(matchCategory && matchQuery && (!artStyle.value || card.dataset.styles.split(" ").includes(artStyle.value)));
    if (!card.hidden) count++;
  }
  field("reset-gallery").hidden = count > 0;
  field("builtin-clear").hidden = !query;
  field("builtin-count").textContent = count ? `显示 ${count} / ${grid.children.length} 套` : "没有匹配的内置皮肤";
}
for (const button of builtinFilterButtons) {
  button.addEventListener("click", () => {
    builtinFilter = button.dataset.builtinFilter || "all";
    for (const item of builtinFilterButtons) item.setAttribute("aria-pressed", String(item === button));
    filterBuiltinThemes();
  });
}
builtinQuery.addEventListener("input", filterBuiltinThemes);
document.addEventListener("keydown", event => {
  if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.isComposing ||
      event.defaultPrevented || activePage !== "library" || field("builtin-section").hidden ||
      document.querySelector("dialog[open]") || event.target.closest?.("input,textarea,select,[contenteditable]")) return;
  event.preventDefault();
  builtinQuery.focus();
  builtinQuery.select();
});
field("builtin-clear").addEventListener("click", () => {
  builtinQuery.value = "";
  filterBuiltinThemes();
  builtinQuery.focus();
});
const status = field("status");
const toastEl = field("workbench-toast");
let toastTimer = null;
let silentStatusValue = null;
function showToast(message) {
  if (!toastEl || !message || message === "正在应用…") return;
  const tone = /失败|无法|未完成|不可用|无效|过大|不支持/.test(message) ? "error"
    : /缺失|超时|跳过|过期|未更换|请输入|请先|请只|暂未|未能|部分窗口|等待|加载中|还在加载/.test(message) ? "warn"
    : /已保存.*生效/.test(message) ? "saved"
    : "success";
  toastEl.dataset.tone = tone;
  toastEl.textContent = message;
  toastEl.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.classList.remove("is-visible"); }, 2400);
}
function setStatusSilently(next) {
  const text = next || "";
  if (status.textContent === text) return;
  silentStatusValue = text.trim() || null;
  status.textContent = text;
}
if (status && toastEl) {
  new MutationObserver(() => {
    const msg = status.textContent.trim();
    if (!msg) return;
    if (msg === silentStatusValue) {
      silentStatusValue = null;
      return;
    }
    silentStatusValue = null;
    showToast(msg);
  }).observe(status, { childList: true, characterData: true, subtree: true });
}
const wallpaper = field("wallpaper");
const motion = field("wallpaper-motion");
const compareButton = field("compare-preview");
const resetButton = field("reset-preview");
const tabs = [...document.querySelectorAll(".workbench-tabs [role='tab']")];
let activePage = "appearance";
const pageMessages = new Map();
const ranges = { shade: 36, x: 50, y: 50, sidebar: 74, composer: 84, bubble: 62, blur: 16, bgBlur: 0, bgBrightness: 100, zoom:100 };
const controls = [...Object.keys(ranges), "fit", "accent"];
const rangeControls = Object.keys(ranges).map((id) => ({
  id, slider: field(id), input: field(id + "-value"), reset: field(id + "-reset")
}));
const appearancePresets = {
  reading: { shade: 54, sidebar: 91, composer: 96, bubble: 85 },
  balanced: { shade: ranges.shade, sidebar: ranges.sidebar, composer: ranges.composer, bubble: ranges.bubble },
  wallpaper: { shade: 19, sidebar: 51, composer: 72, bubble: 53 }
};
const appearanceButtons = [...document.querySelectorAll("button[data-appearance]")];
let customAppearancePresets = [];
let currentDayNightPrefs = null;
let themes = [];
let selected = null;
let customUrl = "";
let missingWallpaper = "";
let missingStartup = "";
let busy = false;
let hasCustomStartup = false;
let startupUrl = "";
let builtinStartup = "original";
let builtinStartupFiles = {};
let previewKey = "";
let appliedSkin = null;
let pendingPreview = "";
let initialized = false;
let previewBaseline = null;
let comparing = false;
let currentComparison = null;
const drafts = new Map();
let offeredDraft = null;
let framingDrag = null;
let appliedPreviewKey = "";
let previewApplyState = "";

const pageScroll = new Map();
function showPage(page) {
  if (page === activePage) return;
  inspection.close();
  inspection.hideBubble();
  releaseCard();
  if (viewport.matches(":popover-open")) field("exit-focus").click();
  setShellPeek(false);
  const throughPanel = field("panel-" + activePage).contains(document.activeElement);
  pageMessages.set(activePage, status.textContent);
  const scroller=document.querySelector(".stage-scroll");
  pageScroll.set(activePage,[scroller?.scrollTop||0,window.scrollY]);
  activePage = page;
  clearTimeout(pageMediaRelease);
  if (page !== "appearance") pageMediaRelease=setTimeout(()=>{
    if(activePage!=="appearance") suspendPreviewMedia();
  },document.body.classList.contains("eco-mode")?1000:5000);
  if(page==="library" && libraryNeedsRender)renderLibrary();
  const stageTitles = { appearance: "外观调色", library: "主题库", startup: "启动配置" };
  if (field("stage-title")) field("stage-title").textContent = stageTitles[page] || "星幕皮肤工作台";
  for (const tab of tabs) {
    const selected = tab.id === "tab-" + page;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    field(tab.getAttribute("aria-controls")).hidden = !selected;
  }
  setStatusSilently(pageMessages.get(page) || "");
  field(page + "-status").append(status);
  if (throughPanel) {
    field("panel-" + page).focus({ preventScroll: true });
  }
  const [inner,outer]=pageScroll.get(page)||[0,0];
  if(scroller) scroller.scrollTop=inner;
  window.scrollTo(0,outer);
  refreshPreview();
  syncStartupThumbVideos(page === "startup");
  syncLibraryVideoThumbs(page === "library");
  if (page === "startup") {
    loadStartupPanel();
    refreshBootOverlay().catch(() => {});
  }
}

const librarySubtabs = [...document.querySelectorAll(".library-subtabs [role='tab']")];
field("suite-export").onclick = () => field("export-full").click();
field("suite-form").onsubmit = event => {
  event.preventDefault();
  void run(async ()=>{
    const name = field("suite-name").value.trim();
    const ok = await window.themePreview.profiles("save",{name,draft:readDraft()});
    if (ok) {field("suite-name").value=""; await refreshSuites();}
    status.textContent=ok?"已保存套装 · "+name:"请检查名称是否重复或已达到 20 套上限。";
  })();
};
async function refreshSuites() {
  const list = await window.themePreview.profiles("list");
  for (const [id,isHistory] of [["suite-list",false],["suite-history",true]]) {
    const box=field(id);
    box.replaceChildren();
    for (const entry of list.filter(e=>Boolean(e.time)===isHistory)) {
      const row=document.createElement("article");
      const title=document.createElement("strong");
      title.textContent=isHistory?new Date(entry.time).toLocaleString():entry.name;
      const desc=document.createElement("small");
      desc.textContent=[entry.theme,entry.video,Number.isFinite(entry.volume)?"音量 "+entry.volume+"%":"",
        Number.isFinite(entry.shade)?"遮罩 "+entry.shade+"%":"",entry.missing?"素材缺失，请先修复":""].filter(Boolean).join(" · ");
      const details=document.createElement("div");
      details.append(title,desc);
      const apply=document.createElement("button");
      apply.textContent=isHistory?"恢复":"应用";
      apply.onclick=run(async()=>{
        const result=await window.themePreview.profiles("apply",entry.id);
        if(result==="missing" || result==="stale" || !result){
          status.textContent="记录或素材缺失，请在素材管理中重新定位。";return;
        }
        await initialize(true);
        await refreshSuites();
        status.textContent=result==="applied"?"套装已应用。":result==="saved"?"组合已保存，连接后生效。":"配置已保存，请检查客户端连接。";
      });
      row.append(details,apply);
      if (!isHistory) {
        const remove=document.createElement("button");
        remove.textContent="移除";
        remove.onclick=run(async()=>{
          if(!window.confirm("移除套装「"+entry.name+"」？原素材会保留。")) return;
          await window.themePreview.profiles("delete",entry.id);
          await refreshSuites();
        });
        row.append(remove);
      }
      box.append(row);
    }
    if(!box.childElementCount) box.textContent=isHistory?"首次调整后，可以在这里回到之前的设置。":"选好皮肤和开屏动画，输入名称即可保存第一套搭配。";
  }
}
const libraryPanels = [...document.querySelectorAll("[data-library-panel]")];

function showLibraryPane(pane) {
  if (pane === "community" && !field("community-frame").hasAttribute("src")) {
    field("community-frame").src = "community-gallery.html";
  }
  if (pane==="suites") refreshSuites().catch(()=>{status.textContent="无法读取套装。"});
  if (!pane || !libraryPanels.some((panel) => panel.dataset.libraryPanel === pane)) return;
  for (const tab of librarySubtabs) {
    const isSelected = tab.dataset.libraryPane === pane;
    tab.setAttribute("aria-selected", String(isSelected));
    tab.tabIndex = isSelected ? 0 : -1;
  }
  for (const panel of libraryPanels) {
    panel.hidden = panel.dataset.libraryPanel !== pane;
  }
  syncLibraryVideoThumbs(activePage==="library");
}

for (const [index, tab] of librarySubtabs.entries()) {
  tab.addEventListener("click", () => showLibraryPane(tab.dataset.libraryPane));
  tab.addEventListener("keydown", (event) => {
    const targets = {
      ArrowLeft: (index + librarySubtabs.length - 1) % librarySubtabs.length,
      ArrowRight: (index + 1) % librarySubtabs.length,
      Home: 0,
      End: librarySubtabs.length - 1
    };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    const next = librarySubtabs[targets[event.key]];
    next.click();
    next.focus();
  });
}

function browseGallery() {
  showPage("library");
  showLibraryPane("community");
  document.querySelector(".stage-scroll").scrollTop = 0;
}
field("sidebar-community")?.addEventListener("click", browseGallery);
field("appearance-menu").addEventListener("click", event => {
  if (event.target.closest("button")) field("appearance-menu").hidePopover();
});
field("top-theme")?.addEventListener("click", () => showPage("appearance"));
field("top-client")?.addEventListener("click", () => showPage("startup"));
field("top-startup")?.addEventListener("click", () => showPage("startup"));
field("random-theme")?.addEventListener("click", () => {
  if (!themes.length || busy) return;
  const pool = themes.length > 1 ? themes.filter((item) => item.id !== selected?.id) : themes;
  const next = pool[Math.floor(Math.random() * pool.length)];
  choose(next);
  skinRail.revealChoice(next.id);
  status.textContent = `已随机试穿「${next.label}」。`;
});

for (const [index, tab] of tabs.entries()) {
  tab.addEventListener("click", () => showPage(tab.id.slice(4)));
  tab.addEventListener("keydown", (event) => {
    const targets = { ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    const next = tabs[targets[event.key]];
    next.click();
    next.focus();
  });
}
field("choose-theme").addEventListener("click", () => {
  showPage("library");
  if (!previewKey) {
    showLibraryPane("builtin");
    if (!customUrl) {
      const card = [...grid.children].find(item => item.dataset.id === selected?.id);
      if (card?.hidden) {
        artStyle.value = "";
        builtinFilter = "all";
        for (const item of builtinFilterButtons) item.setAttribute("aria-pressed", String(item.dataset.builtinFilter === "all"));
        builtinQuery.value = "";
        filterBuiltinThemes();
      }
      focusThemeCard(card);
    }
    return;
  }
  const entry = libraryEntries.find(({ key }) => key === previewKey);
  if (!entry) return;
  focusSavedTheme(entry);
});
const viewport = field("viewport");
const inspection = globalThis.createPreviewInteractions({
  viewport, wallpaper, motion, quick:field("quick-themes"), toggle:field("toggle-split"),
  sample:viewport.querySelector(".window-sample"), getTrial:quickTrial, paint:paintView, report:showToast,
  resumeMotion() {
    if (!motion.hidden && !document.hidden && activePage==="appearance" &&
        !motionPausedByUser && workbenchScene!=="eco" && !videoDialog.open && motion.hasAttribute("src")) motion.play().catch(()=>{});
  }
});
let applyTimer, feedbackKey = "";
function clearApplyFeedback() {
  clearTimeout(applyTimer);
  feedbackKey = "";
  const button = field("apply");
  delete button.dataset.result;
  button.querySelector("span").textContent = "应用到 Codex";
}
function applyFeedback(result, key) {
  clearApplyFeedback();
  if (result!=="applied" && result!=="saved") return;
  feedbackKey = key;
  studioUI?.express("applied");
  const button = field("apply");
  button.dataset.result = result;
  button.querySelector("span").textContent = result==="applied" ? "已应用" : "已保存";
  applyTimer = setTimeout(clearApplyFeedback,2000);
}

function updateCardStates() {
  if(activePage==="library") for (const card of document.querySelectorAll(".theme[data-id], .theme[data-library-key]")) {
    const saved = card.dataset.libraryKey;
    const previewing = saved ? saved === previewKey : !previewKey && !customUrl && card.dataset.id === selected?.id;
    const inUse = clientConnected && (!saved || card.dataset.wallpaper) &&
      appliedSkin?.id === card.dataset.id && appliedSkin.custom === (card.dataset.wallpaper || "");
    if(card.getAttribute("aria-pressed")!==String(previewing))card.setAttribute("aria-pressed", String(previewing));
    const badge=card.querySelector(".theme-state");
    const text=inUse ? "使用中" : previewing ? "预览中" : "";
    if(badge.textContent!==text)badge.textContent=text;
  }
  skinRail.sync(previewKey ? "saved:"+previewKey : customUrl ? "" : selected?.id, clientConnected, appliedSkin);
  const draftChanged = Boolean(previewBaseline && controls.some((id) => field(id).value !== previewBaseline[id]));
  const draftKey = selected && appliedPreviewKey && JSON.stringify(readDraft());
  const matchesApplied = Boolean(draftKey && appliedPreviewKey === draftKey);
  if (feedbackKey && feedbackKey !== draftKey) clearApplyFeedback();
  const hasUnapplied = Boolean(selected && (draftChanged || (appliedPreviewKey && !matchesApplied)));
  if (field("tab-appearance-dot")) field("tab-appearance-dot").hidden = !hasUnapplied;
  const current = previewKey ? libraryEntries.find(({ key }) => key === previewKey) : null;
  const star = field("favorite-preview");
  star.hidden = !selected || (!current && Boolean(customUrl || previewKey));
  const liked = current ? !!current.favorite : builtinStars.has(selected?.id);
  star.setAttribute("aria-pressed", String(liked));
  star.title = liked ? "取消收藏" : "收藏当前皮肤";
  star.setAttribute("aria-label", star.title);
  const previewName = current?.name || (customUrl ? "自定义壁纸" : selected?.label);
  const topTheme = field("top-theme");
  if (previewName) {
    const state = matchesApplied ? previewApplyState : "";
    const saved = state==="已保存，下次启动生效" || state==="已应用到 Codex";
    const applied = saved && clientConnected && appliedSkin?.id===selected?.id && (appliedSkin.custom || "")===(customUrl || "");
    const title = applied ? "已应用" : saved ? "已保存" :
      state==="皮肤已关闭" ? "已关闭" : state==="部分窗口已应用" ? "部分应用" :
      state==="已保存，等待重新应用" ? "待重试" : "预览";
    const name = current || customUrl ? previewName : previewName.replace(/\s*\([^)]*\)$/, "");
    const next = title + " · " + name;
    if (topTheme.textContent!==next) topTheme.textContent=next;
    const artName = field("art-name"), artState = field("art-state");
    if (artName.textContent!==name) artName.textContent=name;
    if (artState.textContent!==title) artState.textContent=title;
    const kind = applied ? "applied" : saved ? "saved" : "preview";
    if(topTheme.dataset.appearance!==kind) topTheme.dataset.appearance=kind;
    const hint = title + " · " + previewName + (saved && !applied ? "（连接后生效）" : "");
    if(topTheme.title!==hint) topTheme.title=hint;
  }
  topTheme.dataset.enabled = String(currentComparison?.enabled !== false);
  const label = field("preview-label");
  label.textContent = currentComparison ? (currentComparison.enabled ? "当前外观" : "当前外观 · 皮肤已关闭")
    : comparing ? "调整前" : previewName ? "正在预览 · " + previewName : "外观预览";
  label.title = currentComparison ? "" : previewName || "";
  field("compare-current").hidden = !current?.downloaded;
  field("compare-current").setAttribute("aria-pressed", String(Boolean(currentComparison)));
  field("compare-current").textContent = currentComparison ? "返回试穿" : "对比当前外观";
  field("save-as-theme").hidden = Boolean(current) || Boolean(missingWallpaper);
  field("save-as-theme").disabled = busy || Boolean(missingWallpaper);
  field("save-preview-theme").hidden = !current;
  field("save-preview-theme").disabled = busy || Boolean(missingWallpaper);
  field("repair-wallpaper").hidden = !missingWallpaper;
  field("apply").disabled = busy || Boolean(missingWallpaper);
  field("application-state").textContent = missingWallpaper ? "壁纸文件缺失，当前显示内置背景"
    : matchesApplied && previewApplyState
    ? previewApplyState : "正在试穿";
  field("application-state").dataset.quiet = String(!missingWallpaper &&
    ["已应用到 Codex","已保存，下次启动生效","正在试穿"].includes(field("application-state").textContent));
}

function appendCardState(card) {
  const badge = document.createElement("span");
  badge.className = "theme-state";
  card.append(badge);
}

function syncRangeProgress(slider) {
  const min = Number(slider.min || 0);
  const max = Number(slider.max || 100);
  const value = Number(slider.value || 0);
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  if (slider.style.getPropertyValue("--range-progress")!==pct+"%") slider.style.setProperty("--range-progress", pct + "%");
}

const appearanceHistory = createAppearanceHistory(30);
let restoringHistory = false;
let appearanceHistoryTimer = null;
let lastMediaLuminance = null;

function readAppearance() {
  return Object.fromEntries(controls.map((id) => [id, field(id).value]));
}

function setPreviewBaseline(appearance = readAppearance()) {
  if(editFrame){cancelAnimationFrame(editFrame);editFrame=0;}
  clearTimeout(appearanceHistoryTimer);
  appearanceHistory.reset(appearance);
  previewBaseline = appearance;
  comparing = false;
  currentComparison = null;
  refreshPreview();
}

function applyAppearanceSnapshot(snapshot, noticeText) {
  if (!snapshot) return;
  clearTimeout(appearanceHistoryTimer);
  restoringHistory = true;
  try {
    for (const id of controls) {
      if (snapshot[id] !== undefined) field(id).value = snapshot[id];
    }
    comparing = false;
    refreshEditedPreview();
    if (noticeText) status.textContent = noticeText;
  } finally {
    restoringHistory = false;
  }
}

function currentDraftKey() {
  if (previewKey) return "library:" + previewKey;
  return selected && !customUrl ? "builtin:" + selected.id : "";
}

function offerDraft(draft = null) {
  offeredDraft = draft?.id === selected?.id ? draft : null;
  field("draft-actions").hidden = !offeredDraft;
}

function removeDraft(key) {
  if (drafts.delete(key)) window.themePreview.saveDraft(key, null);
}

let clientConnected = false;
let livePreviewTimer = null;
let livePreviewSent = false;

function scheduleLivePreview(immediate = false) {
  const toggle = field("live-sync-codex");
  if (!toggle?.checked || !clientConnected || !selected || missingWallpaper || currentComparison) return;
  clearTimeout(livePreviewTimer);
  const dispatch = () => {
    if (!field("live-sync-codex")?.checked || !clientConnected || !selected || missingWallpaper || currentComparison) return;
    void window.themePreview.livePreview(readDraft())
      .then((res) => { if (res === "updated") livePreviewSent = true; })
      .catch(() => {});
  };
  if (immediate) dispatch();
  else livePreviewTimer = setTimeout(dispatch, 180);
}

// Range controls and dragging can deliver several samples within a single frame.
let editFrame = 0;
function scheduleAdjustment() {
  if (!editFrame) editFrame = requestAnimationFrame(flushAdjustment);
}
function flushAdjustment() {
  if (!editFrame) return;
  cancelAnimationFrame(editFrame);
  editFrame=0;
  refreshEditedPreview();
}
for (const type of ["change","pointerup","pointercancel","keydown","click"]) {
  document.addEventListener(type,flushAdjustment,true);
}
window.addEventListener("blur",flushAdjustment);
window.addEventListener("pagehide",flushAdjustment);
document.addEventListener("visibilitychange",flushAdjustment);

function refreshEditedPreview(editingNumber) {
  if(editFrame){cancelAnimationFrame(editFrame);editFrame=0;}
  if (!selected) return;
  currentComparison = null;
  refreshPreview(editingNumber);
  scheduleLivePreview();
  if (!restoringHistory) {
    clearTimeout(appearanceHistoryTimer);
    appearanceHistoryTimer = setTimeout(() => {
      appearanceHistory.push(readAppearance());
    }, 220);
  }
  const key = currentDraftKey();
  if (!key || !previewBaseline) return;
  const next = readDraft();
  if (!controls.some((id) => String(next[id]) !== previewBaseline[id])) {
    if (!offeredDraft) removeDraft(key);
    return;
  }
  offerDraft();
  const previous = drafts.get(key);
  if (previous && controls.every((id) => next[id] === previous[id])) return;
  drafts.delete(key);
  drafts.set(key, next);
  window.themePreview.saveDraft(key, next);
}

let motionPausedByUser = false;
function syncMotionPlayButton(isVideoVisible) {
  const btn = field("toggle-motion-play");
  if (!btn) return;
  btn.hidden = !isVideoVisible || workbenchScene==="eco";
  if (btn.hidden) return;
  btn.textContent = motionPausedByUser ? "▶" : "❚❚";
  btn.setAttribute("aria-label", motionPausedByUser ? "继续播放动态壁纸" : "暂停动态壁纸");
  btn.setAttribute("aria-pressed", String(motionPausedByUser));
}
function updateMediaMeta() {
  const meta = field("media-meta");
  if (!meta) return;
  const original=wallpaper.srcset?themes.find(t=>t.wallpaper===wallpaper.getAttribute("src"))?.preview:null;
  const width = !motion.hidden ? motion.videoWidth : !wallpaper.hidden ? original?.width || wallpaper.naturalWidth : 0;
  const height = !motion.hidden ? motion.videoHeight : !wallpaper.hidden ? original?.height || wallpaper.naturalHeight : 0;
  if (!width || !height) {
    meta.hidden = true;
    meta.textContent = "";
    return;
  }
  const dimensions=`${width}×${height}`;
  if(meta.textContent!==dimensions)meta.textContent=dimensions;
  meta.hidden = false;
}
field("toggle-motion-play")?.addEventListener("pointerdown", (event) => event.stopPropagation());
field("toggle-motion-play")?.addEventListener("click", () => {
  if (motion.hidden || workbenchScene==="eco") return;
  motionPausedByUser = !motionPausedByUser;
  if (motionPausedByUser) motion.pause();
  else motion.play().catch(() => {});
  refreshPreview();
});
wallpaper.addEventListener("load", () => {
  updateMediaMeta();
  renderAccentSwatches();
});
motion.addEventListener("loadedmetadata", updateMediaMeta);
motion.addEventListener("loadeddata", () => {
  renderAccentSwatches();
});

let previousBackground, blendStarted=0;
const studioPreload=globalThis.createStudioPreload({
  wallpaper,viewport,rail:field("quick-themes"),
  enabled:()=>activePage!=="startup" && motion.hidden && !field("video-dialog").open,
  metadata:src=>themes.find(t=>t.wallpaper===src)?.preview
});
function releaseCard(){studioPreload.clear();}
function removeBlend(){
  if(!previousBackground)return;
  const layer=previousBackground;
  previousBackground=null;
  for(const animation of layer.getAnimations())animation.cancel();
  layer.remove();
}
function blendBackground(src, isVideo) {
  if (!src || isVideo || document.hidden || document.body.classList.contains("eco-mode") || currentComparison || comparing || activePage!=="appearance") {
    removeBlend();
    if(!src || isVideo)releaseCard();
    return;
  }
  if (wallpaper.getAttribute("src")===src) return;
  blendStarted=performance.now();
  if (!wallpaper.hidden && wallpaper.complete && wallpaper.naturalWidth &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    removeBlend();
    const layer=wallpaper.cloneNode(false);
    layer.removeAttribute("id");
    layer.style.pointerEvents="none";
    layer.setAttribute("aria-hidden","true");
    wallpaper.after(layer);
    previousBackground=layer;
  }
}
wallpaper.addEventListener("load",()=>{
  const layer=previousBackground;
  if(!layer)return;
  const src=wallpaper.src;
  wallpaper.decode().catch(()=>{}).then(()=>{
  if(layer!==previousBackground||src!==wallpaper.src)return;
  const duration=Math.max(95,Math.min(216,235-(performance.now()-blendStarted)));
  const animation=layer.animate([{opacity:1},{opacity:0}],{duration,easing:"ease-in-out"});
  animation.oncancel=animation.onfinish=()=>{layer.remove();if(previousBackground===layer) previousBackground=null;};
  });
});
wallpaper.addEventListener("error",removeBlend);

function mediaScale(appearance) {
  const zoom = (Number(appearance.zoom) || 100) / 100;
  return zoom * (appearance.fit === "contain" ? 1 : 1 + Number(appearance.bgBlur || 0) * .008);
}

// Main preview, temporary try-on and before/after use identical framing.
function paintView(root,media,veil,appearance,disabled=false) {
  if (!disabled) appearance=globalThis.studioScenes.apply(appearance,workbenchScene);
  const scale = disabled ? 1 : mediaScale(appearance);
  if (media) {
    media.style.objectFit = appearance.fit;
    media.style.objectPosition = appearance.x + "% " + appearance.y + "%";
    const filters = [];
    if (!disabled && Number(appearance.bgBlur)>0) filters.push("blur("+Number(appearance.bgBlur)+"px)");
    const brightness = Number(appearance.bgBrightness ?? 100);
    if (!disabled && brightness!==100) filters.push("brightness("+brightness+"%)");
    media.style.filter = filters.join(" ");
    media.style.transformOrigin = media.style.objectPosition;
    media.style.transform = scale>1 ? "scale("+scale+")" : "";
  }
  veil.style.opacity = disabled ? "0" : "1";
  veil.style.background = disabled ? "transparent" : directionalVeilGradient(appearance.shade);
  root.style.setProperty("--sample-accent",appearance.accent);
  root.style.setProperty("--sample-accent-ink",contrastInkForHex(appearance.accent));
  for (const id of ["sidebar","composer","bubble"]) root.style.setProperty("--sample-"+id,Number(appearance[id])/100);
  root.style.setProperty("--sample-blur",(appearance.blur ?? ranges.blur)+"px");
  return scale;
}

function refreshPreview(editingNumber) {
  if (!selected) return;
  const draft = readAppearance();
  const changed = previewBaseline && controls.some((id) => draft[id] !== previewBaseline[id]);
  field("appearance-changed").hidden = !changed;
  for (const button of appearanceButtons) {
    const preset = appearancePresets[button.dataset.appearance];
    button.disabled = busy || !preset;
    button.setAttribute("aria-pressed", String(Boolean(preset) &&
      Object.entries(preset).every(([id, value]) => Number(draft[id]) === value)));
  }
  const customList = field("custom-appearance-list");
  if (customList) {
    for (const chipBtn of customList.querySelectorAll(".custom-preset-apply")) {
      const preset = customAppearancePresets.find((item) => item.id === chipBtn.dataset.presetId);
      chipBtn.disabled = busy || !preset;
      const matches = Boolean(preset) &&
        ["shade", "sidebar", "composer", "bubble"].every((id) => Number(draft[id]) === preset[id]) &&
        (preset.blur === undefined || Number(draft.blur) === preset.blur);
      chipBtn.setAttribute("aria-pressed", String(matches));
    }
  }
  if (!changed) comparing = false;
  const configuredTheme = themes.find((theme) => theme.id === currentComparison?.id);
  const appearance = currentComparison
    ? { ...ranges, x: configuredTheme?.x ?? ranges.x, fit: "cover",
      ...(currentComparison.enabled ? currentComparison.framing : null),
      accent: currentComparison.enabled ? currentComparison.accent : "#a1a1aa" }
    : comparing ? previewBaseline : draft;
  compareButton.disabled = busy || !changed;
  resetButton.disabled = busy || !changed;
  compareButton.setAttribute("aria-pressed", String(comparing));
  field("viewport").classList.toggle("is-comparing", comparing);
  const theme = currentComparison ? configuredTheme : selected;
  const custom = currentComparison ? currentComparison.custom : customUrl;
  const src = currentComparison?.enabled === false ? ""
    : custom || theme?.wallpaper || "";
  viewport.classList.toggle("is-default-appearance", currentComparison?.enabled === false);
  viewport.classList.toggle("has-wallpaper", Boolean(src));
  const isVideo = /\.(mp4|webm)$/i.test(src);
  inspection.sync(src, previewBaseline, changed, busy || comparing || !!currentComparison ||
    activePage!=="appearance" || !!missingWallpaper);
  blendBackground(src,isVideo);
  wallpaper.hidden = !src || isVideo;
  motion.hidden = !isVideo;
  studioPreload.surface(wallpaper.hidden || previewSuspended ? "" : src, mediaScale(appearance));
  const media = isVideo ? motion : wallpaper;
  if (src && !previewSuspended && (!isVideo || activePage==="appearance") && media.getAttribute("src") !== src) {
    motionPausedByUser = suspendedMotion?.src === src ? suspendedMotion.paused : false;
    if (suspendedMotion?.src !== src) suspendedMotion = null;
    // releaseThumbnail sets preload=none. A restored paused video won't get
    // play() to trigger metadata loading and seeking, so load its frame here.
    if (isVideo) media.preload = "auto";
    media.src = src;
  }
  if (isVideo) {
    if (document.hidden || videoDialog.open || activePage !== "appearance" || motionPausedByUser || workbenchScene==="eco" || inspection.freezesVideo()) motion.pause();
    else if (motion.paused) motion.play().catch(() => {});
  }
  if (!isVideo && motion.hasAttribute("src")) {
    motion.pause();
    motion.removeAttribute("src");
    motion.load();
    motionPausedByUser = false;
  }
  if (!isVideo) suspendedMotion = null;
  if ((!src || isVideo) && wallpaper.hasAttribute("src")) wallpaper.removeAttribute("src");
  syncMotionPlayButton(Boolean(src) && isVideo);
  updateMediaMeta();
  if (!src) {
    if (lastSwatchesSrc !== "") renderAccentSwatches();
  } else if (lastSwatchesSrc !== src) {
    if ((!isVideo && wallpaper.complete && wallpaper.naturalWidth > 0) ||
        (isVideo && motion.readyState >= 2 && motion.videoWidth > 0)) {
      renderAccentSwatches();
    }
  }
  const frameScale = paintView(viewport,media,viewport.querySelector(".veil"),appearance,currentComparison?.enabled===false);
  framingMap.update(src, media, appearance.fit, frameScale);
  const accentCss = appearance.accent || "#eac0ed";
  document.body.style.setProperty("--preview-accent", accentCss);
  syncStudioColor(src);

  const accentHexInput = field("accent-hex");
  const currentAccentUpper = String(appearance.accent || draft.accent || "#EAC0ED").toUpperCase();
  if (accentHexInput && document.activeElement !== accentHexInput) {
    accentHexInput.value = currentAccentUpper;
  }
  const swatchesWrap = field("accent-swatches");
  if (swatchesWrap) {
    for (const swatch of swatchesWrap.querySelectorAll(".accent-swatch")) {
      swatch.setAttribute("aria-pressed", String(swatch.dataset.hex === currentAccentUpper));
      swatch.disabled = busy || Boolean(currentComparison);
    }
  }
  const xyPad = field("xy-pad");
  const xyDot = field("xy-dot");
  const isCentered = Number(appearance.x) === 50 && Number(appearance.y) === 50;
  if (xyPad && xyDot) {
    xyPad.style.setProperty("--dot-x", appearance.x + "%");
    xyPad.style.setProperty("--dot-y", appearance.y + "%");
    xyPad.classList.toggle("is-centered", isCentered);
    viewport.classList.toggle("center-x",Number(appearance.x)===50);
    viewport.classList.toggle("center-y",Number(appearance.y)===50);
    xyDot.setAttribute("aria-valuenow", appearance.x);
    xyDot.setAttribute("aria-valuetext", `水平 ${appearance.x}%，垂直 ${appearance.y}%`);
  }
  const framingCoords = field("framing-coords");
  if (framingCoords) {
    framingCoords.textContent = `X ${appearance.x}% · Y ${appearance.y}%`;
    framingCoords.classList.toggle("is-centered", isCentered);
  }
  const framingHint = field("framing-hint");
  if (framingHint) {
    framingHint.textContent = appearance.fit === "contain"
      ? "完整显示模式（铺满时可自由拖动）"
      : "拖动构图 · 按住空格看原图";
  }
  if (field("auto-accent")) {
    field("auto-accent").disabled = busy || !src || Boolean(currentComparison);
  }
  syncBrightWallpaperTip(src ? lastMediaLuminance : null, appearance.shade);
  for (const { id, slider, input, reset } of rangeControls) {
    if (input !== editingNumber && input.value !== draft[id]) input.value = draft[id];
    syncRangeProgress(slider);
    reset.disabled = busy || !previewBaseline || draft[id] === previewBaseline[id];
  }
  updateCardStates();
}

const builtinStars = new Set();
try {
  const list=JSON.parse(localStorage.getItem("studio.builtinStars") || "[]");
  if (Array.isArray(list)) for (const id of list) if (typeof id === "string") builtinStars.add(id);
} catch {}
let quickBarOrder = { featured: [], favorites: [] };
try {
  for (const src of ["featured", "favorites"]) {
    const savedOrder = JSON.parse(localStorage.getItem("studio.quickOrder." + src) || "[]");
    if (Array.isArray(savedOrder)) quickBarOrder[src] = savedOrder.filter((id) => typeof id === "string");
  }
} catch {}
field("favorite-preview").addEventListener("click",run(async () => {
  const favorite = field("favorite-preview").getAttribute("aria-pressed") !== "true";
  if (previewKey) {
    if (!await window.themePreview.library("favorite", {key:previewKey, favorite})) throw Error();
    await refreshLibrary();
  } else {
    const next = new Set(builtinStars);
    if (favorite) next.add(selected.id); else next.delete(selected.id);
    const savedStars = await window.themePreview.library("set-builtin-stars", [...next]);
    if (!savedStars) throw Error();
    const resolvedStars = Array.isArray(savedStars) && savedStars.every((v) => typeof v === "string")
      ? savedStars
      : [...next];
    builtinStars.clear();
    for (const id of resolvedStars) builtinStars.add(id);
    try { localStorage.setItem("studio.builtinStars", JSON.stringify([...builtinStars])); } catch {}
  }
  if (!previewKey && field("quick-source").value === "favorites") renderQuick();
  updateCardStates();
  if(favorite)studioUI?.express("favorite");
  showToast(favorite ? "已加入我的收藏" : "已取消收藏");
}));
let recentIds=[];
try {
  const saved=JSON.parse(localStorage.getItem("studio.recent")||"[]");
  if(Array.isArray(saved))recentIds=saved.filter(x=>typeof x==="string").slice(0,12);
} catch {}
function rememberSkin(id){
  recentIds=[id,...recentIds.filter(value=>value!==id)].slice(0,12);
  try{localStorage.setItem("studio.recent",JSON.stringify(recentIds))}catch{}
  if(field("quick-source").value==="recent")renderQuick();
}
const quickRail = field("quick-themes");
const skinRail = globalThis.createSkinRail(field, inspection.cancelTrial);
function setCardSource(image,theme) {
  const small=theme.preview;
  image.loading="lazy";
  image.decoding="async";
  // Keep filenames, framing, and the launcher's full-size wallpaper independent.
  if(small?.url) {
    image.dataset.original=theme.wallpaper;
    image.addEventListener("error",()=>{ image.src=theme.wallpaper; },{once:true});
  }
  image.src=small?.url || theme.wallpaper;
}
// Read only the cached visual settings. Opening a saved theme through IPC would
// change the selected file even if the pointer left without a click.
function quickTrial(quickId) {
  const saved = quickId.startsWith("saved:");
  const entry = saved ? libraryEntries.find(item=>item.key===quickId.slice(6)) : null;
  if (saved && (!entry || entry.missing)) return null;
  const theme = themes.find(item=>item.id===(saved ? entry.themeId : quickId));
  if (!theme) return null;
  const draft = drafts.get(saved ? "library:"+entry.key : "builtin:"+theme.id);
  const preset = saved ? entry.look : builtinLooks[theme.id];
  const look = {...ranges,x:theme.x ?? 50,fit:"cover",accent:entry?.accent || theme.accent};
  for (const item of [preset,draft]) {
    if (item?.id===theme.id) for (const key of controls) if (item[key]!=null) look[key]=item[key];
  }
  return {src:entry?.thumbnail || theme.wallpaper || "",name:entry?.name || theme.label,
    video:!!entry && isMotionThemeEntry(entry),look};
}

function renderQuick(){
  inspection.cancelTrial();
  const quickContainer = quickRail;
  if (quickContainer) {
    const focusId = quickContainer.contains(document.activeElement) && document.activeElement.dataset.quickId;
    quickContainer.replaceChildren();
    // Keep the illustration-first order unless a user has reordered cards.
    const featuredRank = item => item.id==="sakura" ? 0 : item.category==="cg" ? 1 : 2;
    let quickList = [...themes].sort((a,b)=>featuredRank(a)-featuredRank(b));
    const source=field("quick-source").value;
    const saved=source==="featured"?[]:libraryEntries.map(e=>({id:"saved:"+e.key,key:e.key,label:e.name,favorite:e.favorite,
      themeId:e.themeId,custom:e.thumbnail || "",video:isMotionThemeEntry(e),missing:e.missing,
      wallpaper:isMotionThemeEntry(e)?"":e.thumbnail||themes.find(t=>t.id===e.themeId)?.wallpaper}));
    if(source==="favorites")quickList=[...[...builtinStars].reverse().map(id=>themes.find(t=>t.id===id)).filter(Boolean),...saved.filter(e=>e.favorite).reverse()];
    if(source==="recent"){
      const byId = new Map([...themes,...saved].map(item => [item.id,item]));
      quickList=recentIds.map(id=>byId.get(id)).filter(Boolean);
    }
    if(!quickList.length){
      const empty=document.createElement("button");empty.className="studio-empty";
      empty.textContent=source==="favorites"?"☆  暂无收藏 · 去主题库选一张，再点星标":"最近使用为空 · 浏览内置皮肤";
      empty.onclick=()=>{showPage("library");showLibraryPane("builtin")};
      quickContainer.append(empty);
    }
    const orderKey="studio.quickOrder."+source;
    let order = Array.isArray(quickBarOrder[source]) ? quickBarOrder[source] : [];
    if (!order.length) {
      try{const values=JSON.parse(localStorage.getItem(orderKey));if(Array.isArray(values))order=values}catch{}
    }
    if(source!=="recent" && order.length){
      const rank = new Map(order.map((id,index)=>[id,index]));
      quickList.sort((a,b)=>(rank.get(a.id)??order.length)-(rank.get(b.id)??order.length));
    }
    for (const theme of quickList) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quick-theme";
      btn.dataset.quickId = theme.id;
      btn.dataset.themeId = theme.missing ? "" : theme.themeId || theme.id;
      btn.dataset.custom = theme.custom || "";
      btn.title = theme.label;
      const media = document.createElement(theme.wallpaper ? "img" : "div");
      if (theme.wallpaper) {
        setCardSource(media,theme);
        media.alt = "";
      } else if (theme.video) {
        media.className = "quick-video";
        media.setAttribute("aria-hidden","true");
      } else {
        media.className = "quick-swatch";
      }
      const label = document.createElement("span");
      label.textContent = theme.label.replace(/\s*\([^)]*\)$/, "");
      const mark = document.createElement("i");
      mark.className = "quick-check";
      mark.setAttribute("aria-hidden","true");
      btn.append(media, label, mark);
      if(!theme.key) btn.addEventListener("click", () => {
        if (busy || !selected) return;
        inspection.close();
        choose(theme);
      });
      else btn.addEventListener("click", run(async()=>{
        const preset=await window.themePreview.library("open",theme.key);
        if(preset)showPreset(preset,theme.key);
      }));
      if(source!=="recent"){
        btn.draggable=true;media.draggable=false;
        btn.ondragstart=e=>e.dataTransfer.setData("application/x-starveil-card",theme.id);
        btn.ondragover=e=>{if(e.dataTransfer.types.includes("application/x-starveil-card"))e.preventDefault()};
        btn.ondrop=e=>{
          const id=e.dataTransfer.getData("application/x-starveil-card");
          const ids=quickList.map(t=>t.id);
          if(!ids.includes(id)||id===theme.id)return;
          e.preventDefault();e.stopPropagation();
          const target=ids.indexOf(theme.id);ids.splice(ids.indexOf(id),1);ids.splice(target,0,id);
          quickBarOrder[source] = ids;
          try{localStorage.setItem(orderKey,JSON.stringify(ids))}catch{}
          renderQuick();updateCardStates();
          void window.themePreview.library("set-quick-order", { source, ids }).catch(() => {
            showToast("无法保存排序");
          });
        };
      }
      quickContainer.append(btn);
    }
    skinRail.rebuild(focusId);
  }

}
field("quick-source").onchange=()=>{renderQuick();updateCardStates();};
function restoreWallSettings(){
  const draft=drafts.get(currentDraftKey());
  if(!draft||draft.id!==selected.id){offerDraft();return}
  for(const id of controls) if(draft[id]!=null)field(id).value=draft[id];
  offerDraft(draft);refreshPreview();
}
let builtinLooks = {};
function choose(theme,remember=true) {
  if(remember)rememberSkin(theme.id);
  selected = theme;
  previewKey = "";
  customUrl = "";
  missingWallpaper = "";
  for (const [id, value] of Object.entries(ranges)) field(id).value = value;
  field("fit").value = "cover";
  field("shade").value = 36;
  field("x").value = theme.x;
  field("y").value = 50;
  field("accent").value = theme.accent;
  const look = builtinLooks[theme.id];
  if (remember && look?.id === theme.id) {
    for (const id of controls) if (look[id] != null) field(id).value = look[id];
  }
  setPreviewBaseline();
  if(remember)restoreWallSettings();else offerDraft(drafts.get(currentDraftKey()));
  scheduleLivePreview(true);
}

// The posters are baked during packaging. Keep a decoder only for deliberate playback.
const startupThumbs = new Map();
function syncStartupThumbVideos(active) {
  for(const [card, thumb] of startupThumbs) {
    if(!active || document.hidden || document.body.classList.contains("eco-mode") ||
       !(card.matches(":hover") || card.matches(":focus-visible"))) thumb.stop();
  }
}

function releaseThumbnail(video) {
  if (!video.hasAttribute("src")) return;
  video.pause();
  video.removeAttribute("src");
  video.preload = "none";
  video.load();
}
// Keep nearby images warm during short scroll reversals. Detach hidden panes immediately.
const pendingImageRelease=new WeakMap();
const pendingCards=new Map();
let cardWorkers=0;
async function loadCard(img){
  if(pendingCards.has(img)||img.hasAttribute("src"))return;
  const token={};
  pendingCards.set(img,token);
  if(cardWorkers>=2)return;
  cardWorkers++;
  try{
    while(pendingCards.size){
      const job=[...pendingCards].find(([,t])=>!t.started);
      if(!job)break;
      const [node,t]=job;
      t.started=true;
      const key=node.dataset.thumbKey;
      const small=key?await window.themePreview.library("card-thumb",key).catch(()=>null):null;
      if(pendingCards.get(node)!==t)continue;
      pendingCards.delete(node);
      if(!node.isConnected||document.hidden||node.closest("[hidden]"))continue;
      if(small)node.onerror=()=>{node.onerror=null;node.src=node.dataset.src;};
      node.src=small||node.dataset.src;
    }
  }finally{cardWorkers--;}
}
function releaseLibraryImage(img){
  pendingCards.delete(img);
  img.onerror=null;
  clearTimeout(pendingImageRelease.get(img));
  pendingImageRelease.delete(img);
  img.removeAttribute("src");
}
const imageObserver=new IntersectionObserver(entries=>{
  for(const {target:img,isIntersecting} of entries){
    clearTimeout(pendingImageRelease.get(img));
    pendingImageRelease.delete(img);
    if(!img.isConnected || document.hidden || activePage!=="library" || img.closest("[hidden]")){
      releaseLibraryImage(img);
    }else if(isIntersecting){
      void loadCard(img);
    }else{
      pendingCards.delete(img);
      if(img.hasAttribute("src"))pendingImageRelease.set(img,setTimeout(()=>releaseLibraryImage(img),1200));
    }
  }
},{rootMargin:"320px 0px"});
const libraryObserver = new IntersectionObserver(entries => {
  for (const {target: video, isIntersecting} of entries) {
    if (!isIntersecting || !video.isConnected || document.hidden || activePage !== "library" || video.closest("[hidden]")) {
      releaseThumbnail(video);
    } else if (video.dataset.src && !video.hasAttribute("src")) {
      video.preload = "metadata";
      video.src = video.dataset.src;
    }
  }
}, {rootMargin: "150px 0px"});
function syncLibraryVideoThumbs(active) {
  imageObserver.disconnect();
  for(const img of document.querySelectorAll("#library-list img.swatch[data-src], #downloaded-themes img.swatch[data-src]")){
    if(active && !document.hidden && !img.closest("[hidden]"))imageObserver.observe(img);
    else releaseLibraryImage(img);
  }
  libraryObserver.disconnect();
  for (const video of document.querySelectorAll("#library-list video.swatch, #downloaded-themes video.swatch")) {
    if (active && !document.hidden && !video.closest("[hidden]")) libraryObserver.observe(video);
    else releaseThumbnail(video);
  }
}
let idleVideoTimer,pageMediaRelease,suspendedMotion=null,previewSuspended=false;
function suspendPreviewMedia(){
  releaseCard();
  if (motion.hasAttribute("src")) {
    suspendedMotion = {src:motion.getAttribute("src"),time:motion.currentTime,paused:motionPausedByUser};
    releaseThumbnail(motion);
  }
  if (document.hidden) {
    previewSuspended = true;
    studioPreload.surface("");
    wallpaper.removeAttribute("src");
    field("studio-backdrop").removeAttribute("src");
    framingMap.release();
  }
}
motion.addEventListener("loadedmetadata",()=>{
  if (!suspendedMotion || suspendedMotion.src!==motion.getAttribute("src")) return;
  const time = suspendedMotion.time;
  suspendedMotion = null;
  if (Number.isFinite(time) && time>0 && time<motion.duration) motion.currentTime=time;
});
document.addEventListener("visibilitychange", () => {
  clearTimeout(idleVideoTimer);
  syncLibraryVideoThumbs(activePage === "library");
  syncStartupThumbVideos(!document.hidden && !videoDialog.open && activePage === "startup");
  if (document.hidden) {
    motion.pause();
    if (videoDialog.open) previewVideo.pause();
    removeBlend();
    idleVideoTimer=setTimeout(()=>{
      if(!document.hidden)return;
      suspendPreviewMedia();
    },document.body.classList.contains("eco-mode")?1500:10000);
  } else {
    previewSuspended = false;
    if (selected) { refreshPreview(); updateImmersive(); }
  }
});

for (const card of document.querySelectorAll(".startup-choice-card")) {
  const thumb = card.querySelector(".choice-thumb-video");
  if (!thumb) continue;
  let timer;
  const stop=()=>{
    clearTimeout(timer);
    releaseThumbnail(thumb);
  };
  const start=()=>{
    clearTimeout(timer);
    timer=setTimeout(()=>{
      if(videoDialog.open || document.hidden || activePage!=="startup" ||
          document.body.classList.contains("eco-mode") ||
          matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      if(!(card.matches(":hover") || card.matches(":focus-visible"))) return;
      for (const [other,controller] of startupThumbs) if(other!==card)controller.stop();
      if(!thumb.hasAttribute("src"))thumb.src=thumb.dataset.src;
      thumb.play().catch(()=>{ if(thumb.paused)stop(); });
    },180);
  };
  startupThumbs.set(card,{stop});
  thumb.addEventListener("ended",stop);
  card.addEventListener("mouseenter",start);
  card.addEventListener("focusin",start);
  card.addEventListener("mouseleave",stop);
  card.addEventListener("focusout",stop);
}
window.addEventListener("blur",()=>syncStartupThumbVideos(false));
const startupChoiceCards = [...document.querySelectorAll(".startup-choice-card[data-startup-choice]")];
function syncStartupChoiceCards() {
  const current = hasCustomStartup ? "custom" : builtinStartup;
  for (const card of startupChoiceCards) {
    card.setAttribute("aria-pressed", String(card.dataset.startupChoice === current));
  }
}
for (const card of startupChoiceCards) {
  card.addEventListener("click", () => {
    const choice = card.dataset.startupChoice;
    const select = field("builtin-startup");
    if (!choice || select.disabled) return;
    if (!hasCustomStartup && builtinStartup === choice) {
      field("preview-video")?.click();
      return;
    }
    select.value = choice;
    select.dispatchEvent(new Event("change"));
  });
}

function startupName(name, missing = "") {
  hasCustomStartup = Boolean(name);
  missingStartup = missing;
  field("builtin-startup").value = hasCustomStartup ? "custom" : builtinStartup;
  const builtinName = builtinStartup === "alternate" ? "内置动画 2" : "内置动画 1";
  field("startup-name").textContent = missing ? `${name} · 文件缺失，启动时使用${builtinName}` : name || builtinName;
  field("repair-startup").hidden = !missing;
  field("reset-video").disabled = busy || !hasCustomStartup;
  syncStartupChoiceCards();
}

function run(task) {
  return async function (event) {
    if (busy || !selected) return;
    inspection.close();
    setComparison(false);
    busy = true;
    const trigger = event?.currentTarget instanceof HTMLButtonElement ? event.currentTarget : null;
    const buttons = [...document.querySelectorAll("button:not(:disabled)")];
    buttons.forEach((button) => { button.disabled = true; });
    if (trigger) {
      trigger.classList.add("is-busy");
      trigger.setAttribute("aria-busy", "true");
    }
    try {
      await task();
    } catch {
      status.textContent = "操作失败，请重试。";
    } finally {
      busy = false;
      if (trigger) {
        trigger.classList.remove("is-busy");
        trigger.removeAttribute("aria-busy");
      }
      buttons.forEach((button) => { button.disabled = false; });
      skinRail.refreshPager();
      field("reset-video").disabled = !hasCustomStartup;
      updateLibraryCount();
      refreshPreview();
      if (initialized && pendingPreview) void openPendingPreview();
    }
  };
}

for (const id of controls) field(id).addEventListener("input", event=>{
  if(event.currentTarget.type==="range" && event.isTrusted) scheduleAdjustment();
  else refreshEditedPreview();
});
for (const { id, slider, input, reset } of rangeControls) {
  input.min = slider.min;
  input.max = slider.max;
  input.step = slider.step || "1";
  input.value = slider.value;
  input.addEventListener("input", () => {
    if (!selected || input.value === "" || !input.validity.valid) return;
    slider.value = input.value;
    comparing = false;
    refreshEditedPreview(input);
  });
  const commitNumber = () => {
    if (!selected) return;
    const number = input.valueAsNumber;
    const previous = slider.value;
    if (Number.isFinite(number)) {
      slider.value = String(Math.max(Number(slider.min), Math.min(Number(slider.max), Math.round(number))));
    }
    if (slider.value === previous) refreshPreview();
    else refreshEditedPreview();
  };
  slider.title ||= "双击恢复本次调整前的数值";
  slider.addEventListener("dblclick",()=>{if(!busy && previewBaseline) reset.click()});
  input.addEventListener("blur", commitNumber);
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    commitNumber();
  });
  reset.addEventListener("click", () => {
    if (!previewBaseline || busy) return;
    slider.value = previewBaseline[id];
    comparing = false;
    refreshEditedPreview();
    if (document.activeElement !== input) input.focus({ preventScroll: true });
  });
}
let copiedLook=null;
field("copy-look").addEventListener("click",()=>{
  if(!selected || busy || comparing || currentComparison)return;
  copiedLook=readAppearance();
  for(const key of ["x","y","zoom","fit"]) delete copiedLook[key];
  field("paste-look").disabled=false;
  showToast("已复制调色参数，切换皮肤后可粘贴");
});
field("paste-look").addEventListener("click",()=>{
  if(!copiedLook || !selected || busy || comparing || currentComparison)return;
  clearTimeout(appearanceHistoryTimer);
  appearanceHistory.push(readAppearance());
  for(const [key,value] of Object.entries(copiedLook))field(key).value=value;
  refreshEditedPreview();
  clearTimeout(appearanceHistoryTimer);
  appearanceHistory.push(readAppearance());
  showToast("已粘贴调色参数，保留当前构图");
});
for (const button of appearanceButtons) {
  button.addEventListener("click", () => {
    const preset = appearancePresets[button.dataset.appearance];
    if (!preset || !selected || busy) return;
    for (const [id, value] of Object.entries(preset)) field(id).value = value;
    comparing = false;
    refreshEditedPreview();
  });
}

const snapCenter = (value, free) => !free && Math.abs(value - 50) <= 2 ? 50 : value;

function setShellPeek(active) {
  if (active) inspection.cancelTrial();
  viewport.classList.toggle("is-shell-peek", Boolean(active));
}
window.addEventListener("blur",()=>setShellPeek(false));
field("quick-import-wallpaper")?.addEventListener("click", run(() => importWallpaper("wallpaper")));

// Reuse the live media element so entering focus mode keeps video position.
{
  const enter = field("enter-focus"), leave = field("exit-focus");
  function focusPreview(open) {
    if (open === viewport.matches(":popover-open")) return;
    if (open) {
      inspection.close();
      viewport.popover = "manual";
      viewport.showPopover();
      leave.hidden = false;
      leave.focus({preventScroll:true});
    } else {
      viewport.hidePopover();
      viewport.removeAttribute("popover");
      leave.hidden = true;
      enter.focus({preventScroll:true});
    }
  }
  enter.onclick = () => focusPreview(true);
  leave.onclick = () => focusPreview(false);
  viewport.addEventListener("dblclick", event => {
    if (!event.target.closest("button")) focusPreview(leave.hidden);
  });
  document.addEventListener("keydown", event => {
    if (leave.hidden || document.querySelector("dialog[open]")) return;
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      if (event.key === "Escape") focusPreview(false);
      else leave.focus();
    }
    event.stopImmediatePropagation();
  }, true);
}
viewport.addEventListener("wheel",event=>{
  if(!event.ctrlKey||busy||!selected||currentComparison||comparing)return;
  event.preventDefault();
  field("zoom").value=Number(field("zoom").value)-Math.sign(event.deltaY)*5;
  refreshEditedPreview();
},{passive:false});
viewport.addEventListener("pointerdown", (event) => {
  if (event.target.closest("button") || viewport.matches(":popover-open")) return;
  if (!selected || busy || comparing || currentComparison || !event.isPrimary || event.button !== 0) return;
  const mediaWidth = motion.hidden ? wallpaper.naturalWidth : motion.videoWidth;
  const mediaHeight = motion.hidden ? wallpaper.naturalHeight : motion.videoHeight;
  if (!viewport.classList.contains("has-wallpaper") || !mediaWidth || !mediaHeight) return;
  const width = viewport.clientWidth;
  const height = viewport.clientHeight;
  const scale = field("fit").value === "contain"
    ? Math.min(width / mediaWidth, height / mediaHeight)
    : Math.max(width / mediaWidth, height / mediaHeight);
  const zoom = mediaScale(readAppearance());
  const photoWidth = mediaWidth * scale*zoom;
  const photoHeight = mediaHeight * scale*zoom;
  if (Math.abs(width - photoWidth) < 1 && Math.abs(height - photoHeight) < 1) return;
  framingDrag = {
    pointer: event.pointerId, startX: event.clientX, startY: event.clientY,
    x: Number(field("x").value), y: Number(field("y").value),
    spaceX: width - photoWidth, spaceY: height - photoHeight
  };
  viewport.setPointerCapture(event.pointerId);
  viewport.classList.add("is-framing");
  event.preventDefault();
});
viewport.addEventListener("pointermove", (event) => {
  if (framingDrag?.pointer !== event.pointerId || busy) return;
  const drag = framingDrag;
  const position = (original, travel, available) => Math.abs(available) < 1 ? original :
    snapCenter(Math.round(Math.min(100, Math.max(0, original + travel / available * 100))), event.altKey);
  const x = String(position(drag.x, event.clientX - drag.startX, drag.spaceX));
  const y = String(position(drag.y, event.clientY - drag.startY, drag.spaceY));
  if (x === field("x").value && y === field("y").value) return;
  field("x").value = x;
  field("y").value = y;
  scheduleAdjustment();
});
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  viewport.addEventListener(type, (event) => {
    if (framingDrag?.pointer !== event.pointerId) return;
    framingDrag = null;
    viewport.classList.remove("is-framing");
  });
}

const xyPad = field("xy-pad");
const xyDot = field("xy-dot");
const xyMap = field("xy-map");

// A small still from the live preview keeps the navigator independent of the
// original resolution. Video contributes one frame, never a second player.
function createFramingMap() {
  const image = field("xy-image");
  const frame = field("xy-view");
  let src = "", media, fit, scale, timer;
  let width = 0, height = 0, padW = 0, padH = 0, viewW = 0, viewH = 0;
  function layout() {
    if (!width || !height || !padW || !padH || !viewW || !viewH) return;
    const ratio = Math.min(padW / width, padH / height);
    xyMap.style.width = width * ratio + "px";
    xyMap.style.height = height * ratio + "px";
    const size = (fit === "contain" ? Math.min : Math.max)(viewW / width, viewH / height) * scale;
    const fractionX = Math.min(1, viewW / (width * size));
    const fractionY = Math.min(1, viewH / (height * size));
    frame.style.width = 100 * fractionX + "%";
    frame.style.height = 100 * fractionY + "%";
    frame.classList.toggle("can-pan", fractionX < .999 || fractionY < .999);
  }
  function clear() {
    clearTimeout(timer);
    width = height = 0;
    xyMap.classList.remove("has-frame");
    xyMap.style.removeProperty("width");
    xyMap.style.removeProperty("height");
    image.width = image.height = 1;
  }
  function capture() {
    if (!src || media.getAttribute("src") !== src || !padW || !viewW || width) return;
    const video = media === motion;
    if (video ? media.readyState < 2 : !media.complete) return;
    const w = video ? media.videoWidth : media.naturalWidth;
    const h = video ? media.videoHeight : media.naturalHeight;
    if (!w || !h) return;
    const ratio = Math.min(1, 480 / Math.max(w,h));
    image.width = Math.max(1,Math.round(w * ratio));
    image.height = Math.max(1,Math.round(h * ratio));
    try {
      image.getContext("2d").drawImage(media,0,0,image.width,image.height);
    } catch { clear(); return; }
    width = w;
    height = h;
    layout();
    xyMap.classList.add("has-frame");
  }
  function schedule() {
    clearTimeout(timer);
    if (src && !width) timer = setTimeout(capture, 85);
  }
  const observer = new ResizeObserver(entries => {
    for (const {target,contentRect} of entries) {
      if (target === xyPad) { padW = contentRect.width; padH = contentRect.height; }
      else { viewW = contentRect.width; viewH = contentRect.height; }
    }
    if (width) layout(); else schedule();
  });
  observer.observe(xyPad);
  observer.observe(viewport);
  wallpaper.addEventListener("load", schedule);
  motion.addEventListener("loadeddata", schedule);
  for (const item of [wallpaper,motion]) {
    item.addEventListener("error", () => { if(item === media) clear(); });
  }
  return {
    release() { clear(); src=""; },
    update(nextSrc, nextMedia, nextFit, nextScale) {
      const changed = src !== nextSrc || media !== nextMedia;
      if (!changed && fit === nextFit && scale === nextScale) return;
      fit = nextFit;
      scale = nextScale;
      if (!changed) { layout(); return; }
      clear();
      src = nextSrc;
      media = nextMedia;
      schedule();
    }
  };
}
const framingMap = createFramingMap();
if (xyPad && xyDot) {
  let xyDragging = null;
  const applyPadPoint = (event) => {
    const drag = xyDragging;
    const axis = (value, delta, travel) => {
      if (travel < 1 || (!delta && drag.relative)) return value;
      const next = Math.round(value + delta / travel * 100);
      return snapCenter(Math.min(100, Math.max(0, next)), event.altKey);
    };
    const nx = axis(drag.x, event.clientX - drag.left, drag.width);
    const ny = axis(drag.y, event.clientY - drag.top, drag.height);
    if (String(nx) === field("x").value && String(ny) === field("y").value) return;
    field("x").value = String(nx);
    field("y").value = String(ny);
    comparing = false;
    scheduleAdjustment();
  };
  xyPad.addEventListener("pointerdown", (event) => {
    if (!selected || busy || comparing || currentComparison || !event.isPrimary || event.button !== 0) return;
    const rect = xyMap.getBoundingClientRect();
    if (!rect.width || !rect.height || !xyMap.contains(event.target)) return;
    const frame = field("xy-view");
    const pan = event.target === frame;
    const relative = pan || event.target === xyDot;
    // Move the crop by its available travel. Picking up its edge keeps the
    // grabbed point under the pointer. Clicking outside places the focus.
    const crop = pan ? frame.getBoundingClientRect() : null;
    xyDragging = {
      id:event.pointerId, relative,
      left:relative ? event.clientX : rect.left,
      top:relative ? event.clientY : rect.top,
      x:relative ? Number(field("x").value) : 0,
      y:relative ? Number(field("y").value) : 0,
      width:rect.width - (crop?.width || 0),
      height:rect.height - (crop?.height || 0)
    };
    xyPad.setPointerCapture(event.pointerId);
    xyPad.classList.add("is-dragging");
    viewport.classList.add("is-xy-dragging");
    applyPadPoint(event);
    xyDot.focus({ preventScroll: true });
    event.preventDefault();
  });
  xyPad.addEventListener("pointermove", (event) => {
    if (xyDragging?.id !== event.pointerId || busy) return;
    applyPadPoint(event);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    xyPad.addEventListener(type, (event) => {
      if (xyDragging?.id !== event.pointerId) return;
      xyDragging = null;
      xyPad.classList.remove("is-dragging");
      viewport.classList.remove("is-xy-dragging");
    });
  }
  function centerPad() {
    if (!selected || busy || currentComparison) return;
    if (field("x").value === "50" && field("y").value === "50") return;
    field("x").value = "50";
    field("y").value = "50";
    comparing = false;
    refreshEditedPreview();
    status.textContent = "构图位置已居中（50% / 50%）。";
  }
  xyPad.addEventListener("dblclick", event => { if (event.button === 0) centerPad(); });
  xyDot.addEventListener("keydown", (event) => {
    if (event.key === "Home") {
      event.preventDefault();
      centerPad();
      return;
    }
    const step = event.shiftKey ? 10 : 2;
    const moves = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step]
    };
    if (!Object.hasOwn(moves, event.key) || !selected || busy || currentComparison) return;
    event.preventDefault();
    const [dx, dy] = moves[event.key];
    field("x").value = String(Math.min(100, Math.max(0, Number(field("x").value) + dx)));
    field("y").value = String(Math.min(100, Math.max(0, Number(field("y").value) + dy)));
    comparing = false;
    refreshEditedPreview();
  });
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return [h, s, l];
}

function hslToHex(h, s, l) {
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const toHex = (v) => Math.round(v * 255).toString(16).padStart(2, "0");
  return "#" + toHex(hue2rgb(p, q, h + 1 / 3)) + toHex(hue2rgb(p, q, h)) + toHex(hue2rgb(p, q, h - 1 / 3));
}

function sampleMediaImageData() {
  const isVideo = !motion.hidden && motion.videoWidth > 0;
  const source = isVideo ? motion : (!wallpaper.hidden && wallpaper.naturalWidth > 0 ? wallpaper : null);
  if (!source) return null;
  const canvas = document.createElement("canvas");
  canvas.width = 36;
  canvas.height = 36;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  try {
    ctx.drawImage(source, 0, 0, 36, 36);
    return ctx.getImageData(0, 0, 36, 36).data;
  } catch {
    return null;
  }
}

function measureMediaLuminance(data) {
  if (!data) return null;
  let lumSum = 0;
  let lumCount = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    lumSum += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
    lumCount++;
  }
  return lumCount > 0 ? lumSum / lumCount : null;
}

function syncBrightWallpaperTip(avgLuminance, shadeValue) {
  const tipBtn = field("bright-wallpaper-tip");
  if (!tipBtn) return;
  const evalResult = currentComparison?.enabled === false
    ? { bright: false }
    : evaluateWallpaperReadability(avgLuminance, shadeValue);
  tipBtn.hidden = !evalResult.bright;
}

function extractPaletteFromMedia(limit = 5, data = sampleMediaImageData()) {
  if (!data) return [];
  try {
    const buckets = Array.from({ length: 12 }, () => ({ weight: 0, hSin: 0, hCos: 0, sSum: 0 }));
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
      if (l < 0.10 || l > 0.92 || s < 0.14) continue;
      const w = s * s * (0.45 + Math.sin(l * Math.PI));
      const idx = Math.floor(h * 12) % 12;
      const angle = h * Math.PI * 2;
      buckets[idx].weight += w;
      buckets[idx].hSin += Math.sin(angle) * w;
      buckets[idx].hCos += Math.cos(angle) * w;
      buckets[idx].sSum += s * w;
    }
    const candidates = buckets
      .filter((b) => b.weight > 0)
      .sort((a, b) => b.weight - a.weight)
      .map((b) => {
        let hue = Math.atan2(b.hSin, b.hCos) / (Math.PI * 2);
        if (hue < 0) hue += 1;
        const sat = Math.min(0.86, Math.max(0.52, b.sSum / b.weight));
        return { hue, sat, weight: b.weight };
      });
    if (!candidates.length) return [];
    const picked = [];
    const hueDist = (a, b) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));
    for (const item of candidates) {
      if (picked.every((prev) => hueDist(prev.hue, item.hue) >= 0.085)) {
        picked.push(item);
        if (picked.length >= limit) break;
      }
    }
    const colors = picked.map((item) => hslToHex(item.hue, item.sat, 0.74));
    const primary = picked[0];
    if (colors.length < limit && primary) {
      const variations = [
        hslToHex(primary.hue, Math.min(0.92, primary.sat + 0.10), 0.62),
        hslToHex(primary.hue, Math.max(0.42, primary.sat - 0.12), 0.83),
        hslToHex((primary.hue + 0.08) % 1, primary.sat, 0.74),
        hslToHex((primary.hue + 0.92) % 1, primary.sat, 0.74)
      ];
      for (const hex of variations) {
        if (!colors.includes(hex)) colors.push(hex);
        if (colors.length >= limit) break;
      }
    }
    return colors.slice(0, limit);
  } catch {
    return [];
  }
}

// Only packaged stills are immutable. Keep their tiny summaries, never the
// decoded images or pixels. Reloading the theme list also releases the keys.
const builtinPalettes = new WeakMap();
function paletteForMedia(src) {
  const builtin = src && motion.hidden && wallpaper.complete &&
    themes.find(theme => theme.wallpaper === src);
  if (builtin && builtinPalettes.has(builtin)) return builtinPalettes.get(builtin);
  const pixels = src ? sampleMediaImageData() : null;
  const palette = {
    colors: extractPaletteFromMedia(5, pixels),
    luminance: measureMediaLuminance(pixels)
  };
  if (builtin && pixels) builtinPalettes.set(builtin, palette);
  return palette;
}

let lastSwatchesSrc = "";
let sampledAccent = "";

function currentActiveMediaSrc() {
  if (!motion.hidden && motion.readyState >= 2 && motion.videoWidth > 0) return motion.getAttribute("src") || "";
  if (!wallpaper.hidden && wallpaper.complete && wallpaper.naturalWidth > 0) return wallpaper.getAttribute("src") || "";
  return "";
}

function renderAccentSwatches() {
  const container = field("accent-swatches");
  if (!container) return;
  const activeSrc = currentActiveMediaSrc();
  lastSwatchesSrc = activeSrc;
  const { colors, luminance } = paletteForMedia(activeSrc);
  lastMediaLuminance = luminance;
  syncBrightWallpaperTip(lastMediaLuminance, field("shade").value);
  document.body.style.setProperty("--studio-secondary",colors[1]||colors[0]||"#99aaff");
  updateImmersive();
  sampledAccent = colors[0] || "";
  syncStudioColor(activeSrc);
  container.hidden = !colors.length;
  if (!colors.length) {
    container.replaceChildren();
    return;
  }
  const currentHex = String(field("accent").value || "").toUpperCase();
  container.replaceChildren(...colors.map((hex) => {
    const upper = hex.toUpperCase();
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "accent-swatch";
    btn.dataset.hex = upper;
    btn.style.backgroundColor = hex;
    btn.title = "使用推荐色 " + upper;
    btn.setAttribute("aria-label", "使用推荐强调色 " + upper);
    btn.setAttribute("aria-pressed", String(upper === currentHex));
    btn.disabled = busy || Boolean(currentComparison);
    btn.addEventListener("click", () => {
      if (!selected || busy || currentComparison) return;
      field("accent").value = hex;
      comparing = false;
      refreshEditedPreview();
    });
    return btn;
  }));
  return sampledAccent;
}

field("auto-accent")?.addEventListener("click", () => {
  if (!selected || busy || currentComparison) return;
  const color = renderAccentSwatches();
  if (!color) {
    status.textContent = "壁纸画面尚在加载，请稍后再试。";
    return;
  }
  field("accent").value = color;
  comparing = false;
  refreshEditedPreview();
  status.textContent = `已从壁纸提取推荐强调色 ${color.toUpperCase()}。`;
});
field("bright-wallpaper-tip")?.addEventListener("click", () => {
  if (!selected || busy || currentComparison) return;
  field("shade").value = "48";
  comparing = false;
  refreshEditedPreview();
  status.textContent = "已自动调高遮罩深度至 48% 以提升文字清晰度。";
});

const accentHexInput = field("accent-hex");
function commitAccentHex() {
  if (!accentHexInput) return;
  if (!selected || busy || currentComparison) {
    accentHexInput.value = String(field("accent").value || "#EAC0ED").toUpperCase();
    return;
  }
  const normalized = normalizeHexColor(accentHexInput.value);
  if (!normalized) {
    accentHexInput.value = String(field("accent").value || "#EAC0ED").toUpperCase();
    return;
  }
  accentHexInput.value = normalized.toUpperCase();
  if (field("accent").value.toLowerCase() === normalized) return;
  field("accent").value = normalized;
  comparing = false;
  refreshEditedPreview();
}
accentHexInput?.addEventListener("change", commitAccentHex);
accentHexInput?.addEventListener("blur", commitAccentHex);
accentHexInput?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    commitAccentHex();
    accentHexInput.blur();
  } else if (event.key === "Escape") {
    event.preventDefault();
    accentHexInput.value = String(field("accent").value || "#EAC0ED").toUpperCase();
    accentHexInput.blur();
  }
});

field("resume-draft").addEventListener("click", () => {
  if (!offeredDraft || busy) return;
  for (const id of controls) field(id).value = offeredDraft[id] ?? ranges[id];
  offerDraft();
  refreshEditedPreview();
  status.textContent = "已恢复外观草稿。";
});
field("discard-draft").addEventListener("click", () => {
  removeDraft(currentDraftKey());
  offerDraft();
  status.textContent = "正在预览已保存版本。";
});

function renderCustomAppearancePresets() {
  const list = field("custom-appearance-list");
  if (!list) return;
  list.replaceChildren(...customAppearancePresets.map((item) => {
    const chip = document.createElement("div");
    chip.className = "custom-preset-chip";
    const applyBtn = document.createElement("button");
    applyBtn.type = "button";
    applyBtn.className = "custom-preset-apply";
    applyBtn.dataset.presetId = item.id;
    applyBtn.textContent = item.name;
    applyBtn.title = `遮罩 ${item.shade}% · 侧栏 ${item.sidebar}% · 输入框 ${item.composer}% · 气泡 ${item.bubble}%${Number.isInteger(item.blur) ? ` · 模糊 ${item.blur}px` : ""}`;
    applyBtn.setAttribute("aria-pressed", "false");
    applyBtn.addEventListener("click", () => {
      if (!selected || busy) return;
      for (const id of ["shade", "sidebar", "composer", "bubble"]) field(id).value = item[id];
      if (Number.isInteger(item.blur)) field("blur").value = item.blur;
      comparing = false;
      refreshEditedPreview();
      status.textContent = `已应用透明度预设「${item.name}」。`;
    });
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "custom-preset-delete";
    delBtn.textContent = "×";
    delBtn.title = "删除预设 " + item.name;
    delBtn.setAttribute("aria-label", "删除透明度预设 " + item.name);
    delBtn.addEventListener("click", run(async () => {
      const res = await window.themePreview.appearancePresets("delete", { id: item.id });
      if (Array.isArray(res?.presets)) {
        customAppearancePresets = res.presets;
        renderCustomAppearancePresets();
        status.textContent = `已删除透明度预设「${item.name}」。`;
      }
    }));
    chip.append(applyBtn, delBtn);
    return chip;
  }));
  list.hidden = customAppearancePresets.length === 0;
  refreshPreview();
}

function showPresetForm(open){
  field("preset-create").hidden=!open;
  field("preset-toggle").setAttribute("aria-expanded",String(open));
  if(open)field("appearance-preset-name").focus();
}
field("preset-toggle").onclick=()=>showPresetForm(field("preset-create").hidden);
field("appearance-preset-name").addEventListener("keydown",event=>{
  if(event.key==="Escape"&&!event.isComposing){
    event.stopPropagation();showPresetForm(false);field("preset-toggle").focus();
  }
});
async function saveNamedAppearancePreset() {
  const nameInput = field("appearance-preset-name");
  const typed = nameInput?.value.trim() || "";
  const existingNames = new Set(customAppearancePresets.map((item) => item.name));
  let name = typed;
  if (!name) {
    let idx = customAppearancePresets.length + 1;
    while (existingNames.has(`自定义 ${idx}`)) idx++;
    name = `自定义 ${idx}`;
  }
  const { shade, sidebar, composer, bubble, blur } = readDraft();
  const res = await window.themePreview.appearancePresets("save", {
    name,
    preset: { shade, sidebar, composer, bubble, blur }
  });
  if (res?.error) {
    status.textContent = res.error;
    return;
  }
  if (!Array.isArray(res?.presets)) throw new Error("Could not save appearance preset");
  customAppearancePresets = res.presets;
  if (nameInput) nameInput.value = "";
  showPresetForm(false);
  renderCustomAppearancePresets();
  status.textContent = `已保存透明度预设「${name}」。`;
}

field("appearance-preset-name")?.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  field("save-appearance").click();
});
field("save-appearance").addEventListener("click", run(saveNamedAppearancePreset));

function setComparison(active) {
  if (comparing === active || (active && compareButton.disabled)) return;
  comparing = active;
  if (active) currentComparison = null;
  refreshPreview();
}

compareButton.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  compareButton.setPointerCapture(event.pointerId);
  setComparison(true);
});
for (const event of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) {
  compareButton.addEventListener(event, () => setComparison(false));
}
compareButton.addEventListener("keydown", (event) => {
  if (![" ", "Enter", "Escape"].includes(event.key)) return;
  event.preventDefault();
  if (!event.repeat) setComparison(event.key !== "Escape");
});
compareButton.addEventListener("keyup", (event) => {
  if (event.key !== " " && event.key !== "Enter") return;
  event.preventDefault();
  setComparison(false);
});
compareButton.addEventListener("click", (event) => {
  if (event.detail === 0 && !event.pointerType) setComparison(!comparing);
});
window.addEventListener("blur", () => setComparison(false));
field("compare-current").addEventListener("click", run(async () => {
  if (currentComparison) currentComparison = null;
  else {
    const key = previewKey;
    const configured = await window.themePreview.currentAppearance();
    if (key === previewKey) currentComparison = configured;
  }
  comparing = false;
  refreshPreview();
}));
resetButton.addEventListener("click", () => {
  for (const id of controls) field(id).value = previewBaseline[id];
  comparing = false;
  refreshEditedPreview();
  status.textContent = "已恢复当前皮肤的预览基准。";
});

function readDraft() {
  return {
    id: selected.id, accent: field("accent").value,
    shade: Number(field("shade").value), x: Number(field("x").value),
    sidebar: Number(field("sidebar").value), composer: Number(field("composer").value),
    bubble: Number(field("bubble").value), blur: Number(field("blur").value),
    zoom:Number(field("zoom").value), bgBlur: Number(field("bgBlur").value), bgBrightness: Number(field("bgBrightness").value),
    y: Number(field("y").value), fit: field("fit").value, custom: Boolean(customUrl)
  };
}

let libraryEntries = [], libraryNeedsRender=false;
const librarySelection = new Set();
let manageDownloads = false;
let renameKey = "";

function selectedThemeKeys(downloaded) {
  return libraryEntries.filter((entry) =>
    Boolean(entry.downloaded) === downloaded && librarySelection.has(entry.key)).map(({ key }) => key);
}

function isMotionThemeEntry(entry) {
  return Boolean(entry?.thumbnail && /\.(mp4|webm)$/i.test(entry.thumbnail));
}

field("tone-filter").onchange=renderLibrary;
field("group-filter").onchange=renderLibrary;
let manualOrder=[];
try { const ids=JSON.parse(localStorage.getItem("studio.order")||"[]"); if(Array.isArray(ids))manualOrder=ids; } catch {}
function moveBefore(key,target){
  const ids=libraryEntries.filter(e=>!e.downloaded).map(e=>e.key).reverse();
  const available=new Set(ids);
  const all=[...new Set([...manualOrder.filter(id=>available.has(id)),...ids])];
  if(!available.has(key)||!available.has(target)||key===target)return;
  all.splice(all.indexOf(key),1);
  all.splice(all.indexOf(target),0,key);
  manualOrder=all;
  try{localStorage.setItem("studio.order",JSON.stringify(all));}catch{}
  void window.themePreview.library("set-manual-order", all).catch(() => {
    status.textContent="排序仅在本次打开期间有效。";
  });
  renderLibrary();
}
let draggedKey="";
function makeSortable(row,key){
  row.draggable=true;
  const button=row.querySelector("button.theme");
  button.title="拖动排序，或按 Alt + ↑ / ↓ 移动";
  button.setAttribute("aria-keyshortcuts","Alt+ArrowUp Alt+ArrowDown");
  button.addEventListener("keydown",event=>{
    if(!event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||!["ArrowUp","ArrowDown"].includes(event.key))return;
    event.preventDefault();
    event.stopPropagation();
    if(busy)return;
    const keys=visibleLibrary(false).map(e=>e.key);
    const i=keys.indexOf(key),up=event.key==="ArrowUp";
    const neighbor=keys[i+(up?-1:1)];
    if(i<0||!neighbor)return;
    if(up)moveBefore(key,neighbor);
    else moveBefore(neighbor,key);
    const next=[...field("library-list").querySelectorAll("button.theme")].find(b=>b.dataset.libraryKey===key);
    next?.focus({preventScroll:true});
    next?.scrollIntoView({block:"nearest"});
  });
  row.querySelectorAll("img").forEach(img=>img.draggable=false);
  row.ondragstart=e=>{draggedKey=key;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",key);};
  row.ondragend=()=>{draggedKey="";document.querySelectorAll(".drop-before").forEach(el=>el.classList.remove("drop-before"));};
  row.ondragover=e=>{if(draggedKey&&draggedKey!==key){e.preventDefault();row.classList.add("drop-before");}};
  row.ondragleave=()=>row.classList.remove("drop-before");
  row.ondrop=e=>{if(!draggedKey)return;e.preventDefault();moveBefore(draggedKey,key);draggedKey="";};
}
field("assign-group").onclick=()=>{
  field("group-box").returnValue="";
  field("group-name").value="";
  field("group-box").showModal();
};
field("group-box").onclose=run(async()=>{
  if(field("group-box").returnValue!=="save")return;
  if(!await window.themePreview.library("group",{keys:selectedThemeKeys(false),group:field("group-name").value}))throw Error();
  await refreshLibrary();
  status.textContent="已更新分组。";
});
async function showBin(){
  const rows=await window.themePreview.library("trash-list")||[];
  const list=field("bin-rows");
  list.textContent=rows.length?"":"回收站为空";
  const restore=data=>run(async()=>{
    if(!await window.themePreview.library("restore-trash",data)){
      list.prepend("主题已存在，请检查主题库。");return;
    }
    await refreshLibrary();await showBin();
  });
  field("undo-batch").hidden=!rows.length;
  if(rows.length)field("undo-batch").onclick=restore({batch:rows[0].batch});
  for(const item of rows){
    const line=document.createElement("div"),btn=document.createElement("button");
    line.textContent=item.name;btn.textContent="恢复";btn.onclick=restore({key:item.key});
    line.append(btn);list.append(line);
  }
  if(!field("bin-box").open)field("bin-box").showModal();
}
field("show-bin").onclick=run(showBin);
field("batch-images").onclick=run(async()=>{
  const result=await window.themePreview.library("batch-images");
  if(!result)return;
  field("library-clear-filters").click();
  field("tone-filter").value="";
  await refreshLibrary();
  status.textContent="已导入 "+result.added+" 张 · 重复 "+result.duplicates+" 张 · 失败 "+result.failed+" 张";
  const report=field("import-summary");
  report.hidden=!result.details?.length;
  report.open=result.failed>0;
  report.querySelector("summary").textContent=status.textContent;
  report.querySelector("ul").replaceChildren(...(result.details||[]).map(item=>{
    const row=document.createElement("li");
    row.textContent=item.name+" · "+item.reason;
    return row;
  }));
});
function toneOf(hex){
  if(!/^#[a-f0-9]{6}$/i.test(hex))return "neutral";
  const [r,g,b]=hex.slice(1).match(/../g).map(n=>parseInt(n,16));
  if(Math.max(r,g,b)-Math.min(r,g,b)<28)return "neutral";
  return r>b && r>=g*0.85?"warm":"cool";
}
function visibleLibrary(downloaded) {
  const section = downloaded ? "downloaded" : "library";
  const query = field(section + "-query").value.trim().toLocaleLowerCase();
  const favoritesOnly = field(section + "-favorites").checked;
  const motionOnly = field(section + "-motion").checked;
  const entries = libraryEntries.filter((entry) =>
    Boolean(entry.downloaded) === downloaded &&
    (downloaded || !field("group-filter").value || entry.group===field("group-filter").value) &&
    (downloaded || !field("tone-filter").value || field("tone-filter").value===toneOf(entry.accent)) &&
    (!favoritesOnly || entry.favorite) &&
    (!motionOnly || isMotionThemeEntry(entry)) &&
    entry.name.toLocaleLowerCase().includes(query));
  const sort = field(section + "-sort").value;
  if (sort === "name") return entries.sort((left, right) => left.name.localeCompare(right.name, "zh-CN", { numeric: true }));
  entries.reverse();
  if(sort==="manual"){
    const rank=new Map(manualOrder.map((id,i)=>[id,i]));
    entries.sort((a,b)=>(rank.get(a.key)??Infinity)-(rank.get(b.key)??Infinity));
  }
  if (sort === "favorite") entries.sort((left, right) => Number(right.favorite === true) - Number(left.favorite === true));
  return entries;
}

function updateLibraryCount(visible=visibleLibrary(false),downloads=visibleLibrary(true)) {
  const ownKeys = selectedThemeKeys(false);
  const selectedVisible = visible.filter(({ key }) => librarySelection.has(key)).length;
  const hiddenCount = ownKeys.length - selectedVisible;
  field("assign-group").hidden=!ownKeys.length;
  const total = libraryEntries.filter(({ downloaded }) => !downloaded).length;
  field("library-count").textContent = `已选 ${ownKeys.length} 项 · 显示 ${visible.length} / ${total} 套`
    + (hiddenCount ? ` · ${hiddenCount} 项被筛选隐藏` : "");
  for (const id of ["library-update", "library-rename"]) field(id).disabled = busy || ownKeys.length !== 1;
  for (const id of ["library-delete", "library-clear-selection"]) field(id).disabled = busy || !ownKeys.length;
  field("library-select-visible").disabled = busy || selectedVisible === visible.length;
  const count = selectedThemeKeys(true).length;
  field("downloaded-delete").textContent = count ? `删除所选（${count}）` : "删除所选";
  field("downloaded-delete").disabled = busy || !count;
  field("downloaded-select-visible").disabled = busy || downloads.every(({ key }) => librarySelection.has(key));
  for(const downloaded of [false,true]){
    const btn=field((downloaded?"downloaded":"library")+"-star-many");
    const rows=(downloaded?downloads:visible).filter(e=>librarySelection.has(e.key));
    btn.hidden=!rows.length;
    btn.disabled=busy||!rows.length;
    btn.textContent=(rows.every(e=>e.favorite)?"取消收藏":"收藏所选")+"（"+rows.length+"）";
  }
}

for(const downloaded of [false,true]){
  field((downloaded?"downloaded":"library")+"-star-many").onclick=run(async()=>{
    const rows=visibleLibrary(downloaded).filter(e=>librarySelection.has(e.key));
    if(!rows.length)return;
    const favorite=!rows.every(e=>e.favorite);
    if(!await window.themePreview.library("favorite-many",{keys:rows.map(e=>e.key),favorite}))throw Error();
    await refreshLibrary();
    status.textContent=favorite?"所选主题已收藏。":"所选主题已取消收藏。";
  });
}

function renderLibrary() {
  libraryNeedsRender=false;
  for (const section of ["library", "downloaded"]) {
    const filtered = (section==="library" && (field("tone-filter").value||field("group-filter").value)) || field(section + "-query").value.trim() || field(section + "-favorites").checked || field(section + "-motion").checked;
    field(section + "-clear-filters").hidden = !filtered;
  }
  const savedEntries = visibleLibrary(false);
  const downloadedEntries = visibleLibrary(true);
  const visibleKeys=new Set([...savedEntries,...downloadedEntries].map(e=>e.key));
  for(const key of librarySelection)if(!visibleKeys.has(key))librarySelection.delete(key);
  const downloadedTotal = libraryEntries.filter((entry) => entry.downloaded).length;
  const mineTotal = libraryEntries.length - downloadedTotal;
  if (field("subtab-downloaded-badge")) field("subtab-downloaded-badge").textContent = downloadedTotal ? String(downloadedTotal) : "";
  if (field("subtab-mine-badge")) field("subtab-mine-badge").textContent = mineTotal ? String(mineTotal) : "";
  const list = field("library-list");
  syncLibraryVideoThumbs(false);
  list.replaceChildren();
  updateLibraryCount(savedEntries,downloadedEntries);
  const downloaded = field("downloaded-themes");
  downloaded.replaceChildren();
  const hasDownloads = libraryEntries.some((entry) => entry.downloaded);
  field("downloaded-welcome").hidden = hasDownloads;
  field("downloaded-manage").hidden = !hasDownloads;
  field("downloaded-empty").hidden = !hasDownloads || downloadedEntries.length > 0;
  field("downloaded-query").closest(".downloaded-filters").hidden = !hasDownloads;
  if (!savedEntries.length) {
    list.textContent = libraryEntries.some((entry) => !entry.downloaded) ? "没找到匹配的主题，试试清空筛选条件。" : "为当前预览取个名字，点击「另存当前预览」就能保存到这里。";
  }
  for (const { key, name, favorite, downloaded: isDownloaded, thumbnail, themeId, accent, missing } of [...savedEntries, ...downloadedEntries]) {
    const row = document.createElement("div");
    row.className = "settings-actions";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = key;
    checkbox.checked = librarySelection.has(key);
    checkbox.setAttribute("aria-label", "选择 " + name);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) librarySelection.add(key);
      else librarySelection.delete(key);
      updateLibraryCount();
    });
    const open = document.createElement("button");
    row.className = isDownloaded ? "downloaded-card" : "saved-theme-row";
    open.className = "theme";
    open.dataset.id = themeId || "";
    open.dataset.libraryKey = key;
    open.dataset.wallpaper = thumbnail || "";
    const builtin = !missing && !isDownloaded && themes.find(({ id }) => id === themeId)?.wallpaper;
    const source = thumbnail || builtin || "";
    const media = document.createElement(source ? (/\.(mp4|webm)$/i.test(source) ? "video" : "img") : "div");
    media.className = "swatch";
    if (media instanceof HTMLImageElement) {
      if (source) media.dataset.src = source;
      if(thumbnail)media.dataset.thumbKey=key;
      media.alt = "";
      media.loading = "eager";
      media.decoding = "async";
    }
    if (media instanceof HTMLVideoElement) {
      media.muted = true;
      media.dataset.src = source;
      media.setAttribute("aria-hidden", "true");
      media.addEventListener("loadedmetadata", () => {
        if (Number.isFinite(media.duration) && media.duration > 0) media.currentTime = Math.min(0.05, media.duration / 2);
      });
      media.preload = "none";
    }
    const title = document.createElement("span");
    title.title = name;
    if (!isDownloaded && /^#[\da-f]{6}$/i.test(accent || "")) {
      title.className = "theme-title-line";
      const dot = document.createElement("i");
      dot.className = "theme-accent-dot";
      dot.setAttribute("aria-hidden", "true");
      dot.style.backgroundColor = accent;
      const text = document.createElement("span");
      text.textContent = name;
      title.append(dot, text);
    } else {
      title.textContent = name;
    }
    open.append(media, title);
    appendCardState(open);
    if (media instanceof HTMLVideoElement) {
      const videoBadge = document.createElement("span");
      videoBadge.className = "theme-badge-video";
      videoBadge.setAttribute("aria-hidden", "true");
      videoBadge.textContent = "VIDEO";
      open.append(videoBadge);
    }
    if (isDownloaded && favorite) {
      const favBadge = document.createElement("span");
      favBadge.className = "theme-fav-badge";
      favBadge.title = "已收藏";
      favBadge.setAttribute("aria-hidden", "true");
      favBadge.textContent = "★";
      open.append(favBadge);
    }
    if (missing || (isDownloaded && !thumbnail)) {
      const warning = document.createElement("span");
      warning.className = "theme-state theme-state--missing";
      warning.textContent = "文件缺失";
      open.append(warning);
    }
    open.addEventListener("click", run(async () => {
      const preset = await window.themePreview.library("open", key);
      if (!preset) throw new Error("Theme unavailable");
      showPage("appearance");
      showPreset(preset, key);
      skinRail.revealChoice("saved:"+key);
    }));
    const star = document.createElement("button");
    star.textContent = isDownloaded ? (favorite ? "取消收藏" : "收藏") : "★";
    star.setAttribute("aria-label", "收藏 " + name);
    star.setAttribute("aria-pressed", String(favorite));
    star.title = favorite ? "取消收藏" : "收藏";
    star.addEventListener("click", run(async () => {
      if (!await window.themePreview.library("favorite", { key, favorite: !favorite })) {
        throw new Error("Theme no longer exists");
      }
      await refreshLibrary();
      status.textContent = favorite ? "已取消收藏。" : "已收藏主题。";
    }));
    if (isDownloaded) {
      const details = document.createElement("details");
      details.className = "downloaded-menu";
      const summary = document.createElement("summary");
      summary.textContent = "⋯";
      summary.setAttribute("aria-label", "管理 " + name);
      const actions = document.createElement("div");
      const apply = document.createElement("button");
      apply.textContent = "应用到 Codex";
      apply.disabled = !thumbnail;
      apply.addEventListener("click", run(async () => {
        details.open = false;
        await showApplyResult(() => window.themePreview.library("apply-saved", key));
      }));
      const duplicate = document.createElement("button");
      duplicate.textContent = "复制到我的主题";
      duplicate.disabled = !thumbnail;
      duplicate.addEventListener("click", run(async () => {
        details.open = false;
        const copy = await window.themePreview.library("duplicate-downloaded", key);
        if (!copy) {
          status.textContent = "无法复制，请检查这套皮肤的壁纸。";
          return;
        }
        await refreshLibrary();
        if (!visibleLibrary(false).some((entry) => entry.key === copy.key)) {
          field("library-query").value = "";
          field("library-favorites").checked = false;
          field("library-motion").checked = false;
          renderLibrary();
        }
        const preset = await window.themePreview.library("open", copy.key);
        if (preset) showPreset(preset, copy.key);
        status.textContent = preset
          ? `正在预览「${copy.name}」，调整后可保存到当前主题。`
          : `「${copy.name}」已复制，可以在「我的主题」中打开。`;
      }));
      const rename = document.createElement("button");
      rename.textContent = "重命名";
      rename.addEventListener("click", () => {
        details.open = false;
        renameKey = key;
        const dialog = field("rename-dialog");
        const input = field("rename-value");
        dialog.returnValue = "";
        input.value = name;
        dialog.showModal();
        input.select();
      });
      const remove = document.createElement("button");
      remove.textContent = "删除";
      remove.addEventListener("click", () => {
        details.open = false;
        void requestDeleteThemes([key]);
      });
      actions.append(apply, duplicate, star, rename, remove);
      details.append(summary, actions);
      checkbox.hidden = !manageDownloads;
      row.append(open, checkbox, details);
      downloaded.append(row);
    } else {
      row.append(checkbox, open, star);
      if(field("library-sort").value==="manual")makeSortable(row,key);
      list.append(row);
    }
  }
  syncLibraryVideoThumbs(activePage === "library");
  updateCardStates();
}

let libraryRequest=0;
async function refreshLibrary() {
  const request=++libraryRequest;
  const entries=await window.themePreview.library("list") || [];
  if(request!==libraryRequest)return;
  libraryEntries=entries;
  const groups=[...new Set(libraryEntries.map(e=>e.group).filter(Boolean))].sort();
  const select=field("group-filter"),old=select.value;
  select.replaceChildren(new Option("全部分组",""),...groups.map(g=>new Option(g,g)));
  field("group-names").replaceChildren(...groups.map(g=>new Option(g,g)));
  if(groups.includes(old))select.value=old;
  renderQuick();
  const available = new Set(libraryEntries.map(({ key }) => key));
  for (const key of librarySelection) if (!available.has(key)) librarySelection.delete(key);
  if(activePage==="library")renderLibrary();
  else {libraryNeedsRender=true;updateCardStates();}
  populateDayNightThemeSelects();
}

for (const section of ["library", "downloaded"]) {
  const query = field(section + "-query");
  const favorites = field(section + "-favorites");
  const motion = field(section + "-motion");
  query.addEventListener("input", renderLibrary);
  favorites.addEventListener("change", renderLibrary);
  motion.addEventListener("change", renderLibrary);
  const sort = field(section + "-sort");
  sort.addEventListener("change", async () => {
    const choice = sort.value;
    renderLibrary();
    if (!await window.themePreview.setLibrarySort(section, choice).catch(() => false)) {
      if (activePage === "library") status.textContent = "排序已更新，本次偏好未能保存。";
    }
  });
  field(section + "-clear-filters").addEventListener("click", () => {
    query.value = "";
    if(section==="library")field("tone-filter").value=field("group-filter").value="";
    favorites.checked = false;
    motion.checked = false;
    renderLibrary();
    query.focus();
  });
}
field("library-select-visible").addEventListener("click", () => {
  for (const { key } of visibleLibrary(false)) librarySelection.add(key);
  renderLibrary();
});
field("downloaded-select-visible").addEventListener("click", () => {
  for (const { key } of visibleLibrary(true)) librarySelection.add(key);
  renderLibrary();
});
field("library-clear-selection").addEventListener("click", () => {
  for (const key of selectedThemeKeys(false)) librarySelection.delete(key);
  renderLibrary();
});

function focusThemeCard(card) {
  card?.scrollIntoView({ block: "nearest" });
  card?.focus({ preventScroll: true });
  if (card && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const accent = getComputedStyle(document.body).getPropertyValue("--preview-accent").trim() || "#eac0ed";
    card.animate([{ outline: `3px solid ${accent}` }, { outline: "3px solid transparent" }], 1500);
  }
}

function focusSavedTheme(entry) {
  const downloaded = Boolean(entry.downloaded);
  showLibraryPane(downloaded ? "downloaded" : "mine");
  if (!visibleLibrary(downloaded).some(({ key }) => key === entry.key)) {
    if(!downloaded)field("tone-filter").value=field("group-filter").value="";
    const section = downloaded ? "downloaded" : "library";
    field(section + "-query").value = "";
    field(section + "-favorites").checked = false;
    field(section + "-motion").checked = false;
    renderLibrary();
    status.textContent = "已清除所在分区的筛选，以定位当前主题。";
  }
  const container = field(downloaded ? "downloaded-themes" : "library-list");
  focusThemeCard([...container.querySelectorAll(".theme")].find(card => card.dataset.libraryKey === entry.key));
}

function showPreset(result, key = "") {
  if (!result) return;
  choose(themes.find((theme) => theme.id === result.id),false);
  if(key)rememberSkin("saved:"+key);
  previewKey = key;
  customUrl = result.custom;
  missingWallpaper = result.missingFile || "";
  for (const id of controls) field(id).value = result[id] ?? ranges[id];
  setPreviewBaseline();
  restoreWallSettings();
  status.textContent = missingWallpaper ? "请重新定位主题的壁纸文件后再应用。" : "主题已载入预览，点击「应用到 Codex」生效。";
}

const openPendingPreview = run(async () => {
  if (!initialized || !pendingPreview) return;
  const key = pendingPreview;
  pendingPreview = "";
  if (!visibleLibrary(true).some((entry) => entry.key === key)) {
    field("downloaded-query").value = "";
    field("downloaded-favorites").checked = false;
    field("downloaded-motion").checked = false;
  }
  await refreshLibrary();
  const result = await window.themePreview.library("open", key);
  if (!result) throw new Error("Downloaded theme unavailable");
  showPage("library");
  showPreset(result, key);
  status.textContent = "已定位下载的主题。点击卡片试穿。";
  const entry = libraryEntries.find(item => item.key === key);
  if (entry) focusSavedTheme(entry);
});

field("library-name").addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  field("library-save").click();
});
field("library-save").addEventListener("click", run(async () => {
  const name = field("library-name").value.trim();
  if (!name) { status.textContent = "请输入主题名称。"; return; }
  const savedKey = await window.themePreview.library("save", { name, draft: readDraft() });
  if (!savedKey) {
    throw new Error("Theme could not be saved");
  }
  await refreshLibrary();
  status.textContent = "已保存到「我的主题」。";
}));

const saveThemeDialog = field("save-theme-dialog");
const saveThemeNameInput = field("save-theme-name");
function openSaveThemeDialog() {
  if (!selected || busy || missingWallpaper) return;
  setShellPeek(false);
  const fallbackName = customUrl ? "自定义壁纸" : selected.label || "我的主题";
  saveThemeDialog.returnValue = "";
  saveThemeNameInput.value = fallbackName.slice(0, 60);
  saveThemeDialog.showModal();
  saveThemeNameInput.select();
}
field("save-as-theme")?.addEventListener("click", openSaveThemeDialog);
field("cancel-save-theme")?.addEventListener("click", () => saveThemeDialog.close());
saveThemeDialog?.addEventListener("close", run(async () => {
  const name = saveThemeNameInput.value.trim();
  if (saveThemeDialog.returnValue !== "save" || !name) return;
  const savedKey = await window.themePreview.library("save", { name, draft: readDraft() });
  if (!savedKey) throw new Error("Theme could not be saved");
  await refreshLibrary();
  if (typeof savedKey === "string") {
    previewKey = savedKey;
    setPreviewBaseline();
    refreshEditedPreview();
  }
  status.textContent = `已另存为「${name}」。`;
}));

async function savePreviewToTheme(key) {
  const appearance = readAppearance();
  const name = await window.themePreview.library("update", { key, draft: readDraft() });
  if (!name) return;
  removeDraft("library:" + key);
  if (previewKey === key) {
    setPreviewBaseline(appearance);
    refreshEditedPreview();
  }
  await refreshLibrary();
  status.textContent = `已将当前预览保存到「${name}」。`;
}

field("save-preview-theme").addEventListener("click", run(async () => {
  if (libraryEntries.some(({ key }) => key === previewKey)) await savePreviewToTheme(previewKey);
}));
field("library-update").addEventListener("click", run(async () => {
  const keys = selectedThemeKeys(false);
  if (keys.length !== 1) {
    status.textContent = "请只勾选一套要更新的主题。";
    return;
  }
  const [key] = keys;
  await savePreviewToTheme(key);
}));

const confirmDeleteDialog = field("confirm-delete-dialog");
let pendingDeleteResolver = null;
field("cancel-delete")?.addEventListener("click", () => confirmDeleteDialog.close("cancel"));
field("confirm-delete")?.addEventListener("click", () => confirmDeleteDialog.close("confirm"));
confirmDeleteDialog?.addEventListener("close", () => {
  const resolve = pendingDeleteResolver;
  pendingDeleteResolver = null;
  resolve?.(confirmDeleteDialog.returnValue === "confirm");
});

function askDeleteConfirmation(keys) {
  if (!confirmDeleteDialog) return Promise.resolve(false);
  setShellPeek(false);
  const targets = libraryEntries.filter((entry) => keys.includes(entry.key));
  field("confirm-delete-summary").textContent = targets.length <= 1
    ? `将「${targets[0]?.name || "所选主题"}」移至回收站？保留最近 10 批。`
    : `将所选的 ${targets.length} 套主题移至回收站？保留最近 10 批。`;
  const previewItems = targets.slice(0, 5).map((entry) => {
    const li = document.createElement("li");
    li.textContent = entry.name;
    return li;
  });
  if (targets.length > 5) {
    const more = document.createElement("li");
    more.textContent = `…等共 ${targets.length} 套主题`;
    previewItems.push(more);
  }
  field("confirm-delete-list").replaceChildren(...previewItems);
  confirmDeleteDialog.returnValue = "";
  return new Promise((resolve) => {
    pendingDeleteResolver = resolve;
    confirmDeleteDialog.showModal();
  });
}

async function requestDeleteThemes(keys) {
  if (busy) return;
  if (!keys.length) { status.textContent = "请先勾选要删除的主题。"; return; }
  if (!await askDeleteConfirmation(keys)) return;
  await run(() => deleteThemes(keys))();
}

async function deleteThemes(keys) {
  if (!keys.length) { status.textContent = "请先勾选要删除的主题。"; return; }
  if (!await window.themePreview.library("delete", { keys, confirmed: true })) return;
  for (const key of keys) removeDraft("library:" + key);
  offerDraft(drafts.get(currentDraftKey()));
  await refreshLibrary();
  status.textContent = "已移入回收站，可在「我的主题 → 回收站」撤销。";
}

field("library-delete").addEventListener("click", () => { void requestDeleteThemes(selectedThemeKeys(false)); });
field("downloaded-delete").addEventListener("click", () => { void requestDeleteThemes(selectedThemeKeys(true)); });
field("downloaded-manage").addEventListener("click", () => {
  manageDownloads = !manageDownloads;
  const toggle = field("downloaded-manage");
  toggle.textContent = manageDownloads ? "完成" : "管理";
  toggle.setAttribute("aria-pressed", String(manageDownloads));
  field("downloaded-delete").hidden = !manageDownloads;
  field("downloaded-select-visible").hidden = !manageDownloads;
  if (!manageDownloads) for (const key of selectedThemeKeys(true)) librarySelection.delete(key);
  renderLibrary();
});
field("cancel-rename").addEventListener("click", () => field("rename-dialog").close());
field("rename-dialog").addEventListener("close", run(async () => {
  const name = field("rename-value").value.trim();
  if (field("rename-dialog").returnValue !== "save" || !name) return;
  if (!await window.themePreview.library("rename", { key: renameKey, name })) {
    throw new Error("Theme no longer exists");
  }
  await refreshLibrary();
  status.textContent = "主题名称已更新。";
}));
field("library-rename").addEventListener("click", run(async () => {
  const name = field("library-name").value.trim();
  const keys = selectedThemeKeys(false);
  if (keys.length !== 1 || !name) {
    status.textContent = "请只勾选一套主题，并在主题名称中填写新名称。";
    return;
  }
  if (!await window.themePreview.library("rename", { key: keys[0], name })) {
    status.textContent = "重命名失败，请刷新后重试。";
    return;
  }
  await refreshLibrary();
  status.textContent = "主题名称已更新。";
}));

field("import-preset").addEventListener("click", run(async () => {
  const preset = await window.themePreview.importPreset();
  if (!preset) return;
  showPage("appearance");
  showPreset(preset);
}));

field("export-preset").addEventListener("click", run(async () => {
  if (await window.themePreview.exportPreset(readDraft())) status.textContent = "主题包已导出。";
}));
const backupDialog = field("backup-dialog");
let backupPreview = null;

function showBackupPreview(preview) {
  backupPreview = preview;
  const collisions = preview.items.filter((item) => item.name !== item.originalName || item.duplicateCommunity).length;
  field("backup-summary").textContent = `将新增 ${preview.items.length} 套主题，发现 ${collisions} 项冲突。`;
  if (preview.full) field("backup-summary").textContent += " 此备份会替换当前外观、启动视频、音量、窗口模式和紧凑视图设置。";
  if (preview.suiteCount!=null) field("backup-summary").textContent += " 将用备份中的 "+preview.suiteCount+" 套组合替换当前套装。";
  if (preview.full) field("backup-summary").textContent += " 恢复前会保留一个回退点。";
  field("backup-items").replaceChildren(...preview.items.map((item) => {
    const row = document.createElement("li");
    row.textContent = item.originalName === item.name ? item.name : item.originalName + " → " + item.name;
    if (item.duplicateCommunity) row.textContent += "（导入到我的主题）";
    if (item.missingWallpaper) row.textContent += "（备份中缺少原壁纸）";
    return row;
  }));
  field("backup-opacity-option").hidden = !preview.hasOpacityPreset;
  field("backup-opacity").checked = preview.hasOpacityPreset && !preview.existingOpacity;
  if (!backupDialog.open) backupDialog.showModal();
}

async function exportWorkbenchBackup(full) {
  status.textContent = full ? "正在准备完整工作台备份…" : "正在准备皮肤库备份…";
  try {
    const result = await window.themePreview.exportBackup(full);
    status.textContent = result
      ? `已备份 ${result.count} 套主题。${result.missing ? `其中 ${result.missing} 套的原壁纸已不可用。` : ""}`
      : "已取消备份。";
  } catch (error) {
    status.textContent = /ENOENT/.test(String(error.message)) ? "当前素材缺失，请先到「素材管理」重新定位。"
      : String(error.message).includes("128 MB") ? "皮肤库超过 128 MB。" : "无法保存备份，请检查素材和磁盘空间。";
  }
}
field("export-library").addEventListener("click", run(() => exportWorkbenchBackup(false)));
field("export-full").addEventListener("click", run(() => exportWorkbenchBackup(true)));
field("import-library").addEventListener("click", run(async () => {
  try {
    const preview = await window.themePreview.openBackup();
    if (preview) showBackupPreview(preview);
  } catch {
    status.textContent = "无法读取备份。请选择有效的皮肤库或完整工作台备份。";
  }
}));
field("confirm-backup").addEventListener("click", run(async () => {
  if (!backupPreview) return;
  const result = await window.themePreview.restoreBackup(backupPreview.token, field("backup-opacity").checked);
  if (result?.changed) {
    showBackupPreview(result.changed);
    field("backup-summary").textContent += " 皮肤库有新变化，请重新确认。";
    return;
  }
  if (!result) throw new Error("Backup no longer available");
  backupPreview = null;
  backupDialog.close();
  if (result.full) {
    await initialize(true);
    await refreshSuites();
  } else {
    if (result.appearancePreset) {
      const saved = await window.themePreview.appearancePresets("save", {
        name: "备份预设",
        preset: result.appearancePreset
      }).catch(() => null);
      if (Array.isArray(saved?.presets)) {
        customAppearancePresets = saved.presets;
        renderCustomAppearancePresets();
      }
    }
    await refreshLibrary();
  }
  status.textContent = `已从备份恢复 ${result.count} 套主题${result.full ? "和工作台设置" : ""}。`;
}));
field("rollback-backup").addEventListener("click", run(async () => {
  if (!await window.themePreview.rollbackBackup()) return;
  await initialize(true);
  await refreshSuites();
  status.textContent = "已回到上次完整恢复前的工作台设置。";
}));
field("cancel-backup").addEventListener("click", () => backupDialog.close());
backupDialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
backupDialog.addEventListener("close", () => {
  if (backupPreview) window.themePreview.cancelBackup(backupPreview.token);
  backupPreview = null;
});
field("community-jump").addEventListener("click", run(() => window.themePreview.openCommunity()));
field("downloaded-browse").addEventListener("click", browseGallery);
field("community-import").addEventListener("click", run(async () => {
  try {
    const result = await window.themePreview.communityImport();
    if (!result) return;
    showPage("appearance");
    previewKey = "";
    customUrl = result.url;
    missingWallpaper = "";
    offerDraft();
    field("x").value = 50;
    field("y").value = 50;
    setPreviewBaseline();
    status.textContent = "已载入社区壁纸，可以预览、微调后应用。";
  } catch {
    status.textContent = "无法导入。请选择含单个 background 图片或视频（不超过 12 MB）的主题包。";
  }
}));

async function showApplyResult(apply) {
  status.textContent = "正在应用…";
  const result = await apply();
  currentComparison = null;
  await updateUndoAvailability();
  status.textContent = {
    applied: "已应用到 Codex。",
    saved: "已保存。通过工作台启动 Codex 后生效。",
    partial: "部分窗口已应用，可以再次应用。",
    failed: "已保存设置，暂时未能应用到客户端。",
    unavailable: "找不到这套皮肤的壁纸，请重新下载。"
  }[result] || "应用失败，请重试。";
  return result;
}

async function updateUndoAvailability() {
  const current = await window.themePreview.currentAppearance();
  field("undo-apply").hidden = !current?.canUndo;
}

field("undo-apply").addEventListener("click", run(async () => {
  const result = await window.themePreview.undoApply();
  if (["applied", "saved", "partial", "failed"].includes(result)) {
    appliedPreviewKey = "";
    livePreviewSent = false;
  }
  currentComparison = null;
  await updateUndoAvailability();
  status.textContent = {
    applied: "已恢复应用前的外观。",
    saved: "已恢复应用前的外观设置，下次启动生效。",
    partial: "已恢复外观设置，部分窗口已更新。",
    failed: "已恢复外观设置，暂时未能更新客户端。",
    missing: "上次使用的壁纸已缺失，请到「素材管理」重新定位后再撤回。",
    stale: "外观已从其他入口更新，这次撤回已失效。"
  }[result];
}));

field("apply").addEventListener("click", run(async () => {
  const key = currentDraftKey();
  const appearance = readAppearance();
  const requested = readDraft();
  const result = await showApplyResult(() => window.themePreview.apply(requested));
  if (!["applied","saved","partial","failed"].includes(result)) return;
  livePreviewSent = false;
  appliedPreviewKey = JSON.stringify(requested);
  applyFeedback(result, appliedPreviewKey);
  previewApplyState = { applied: "已应用到 Codex", saved: "已保存，下次启动生效",
    partial: "部分窗口已应用", failed: "已保存，等待重新应用" }[result] || "";
  if (key.startsWith("builtin:") && ["applied", "saved", "partial"].includes(result)) {
    builtinLooks[key.slice(8)] = { id: key.slice(8), ...appearance };
    setPreviewBaseline(appearance);
    offerDraft();
    refreshEditedPreview();
  }
}));

field("restore").addEventListener("click", run(async () => {
  const result = await window.themePreview.restore();
  livePreviewSent = false;
  appliedPreviewKey = "";
  currentComparison = null;
  await updateUndoAvailability();
  status.textContent = result === "failed" ? "已保存关闭皮肤的设置，当前客户端暂未更新。" : "已关闭皮肤。";
}));

function applyImportedWallpaperResult(result) {
  if (!result) return;
  if (result.error) { status.textContent = result.error; return; }
  if (result.kind === "preset" && result.preset) {
    showPage("appearance");
    showPreset(result.preset);
    scheduleLivePreview(true);
    status.textContent = `已载入主题包「${result.name}」，可微调后应用。`;
    return;
  }
  showPage("appearance");
  previewKey = "";
  customUrl = result.url;
  missingWallpaper = "";
  offerDraft();
  field("x").value = 50;
  field("y").value = 50;
  setPreviewBaseline();
  status.textContent = result.compressed
    ? `已自动优化超大壁纸（${formatMediaSize(result.originalBytes)} → ${formatMediaSize(result.compressedBytes)}）· 可先预览，再应用。`
    : result.kind === "community"
      ? `已载入社区壁纸包「${result.name}」· 可先预览，再应用。`
      : result.name + " · 可先预览，再应用。";
  scheduleLivePreview(true);
}
async function importWallpaper(kind) {
  status.textContent = "";
  const result = await window.themePreview.pick(kind);
  applyImportedWallpaperResult(result);
}
const hasDraggedFiles = (event) => Boolean(event.dataTransfer && Array.from(event.dataTransfer.types || []).includes("Files"));
const videoDropZone = field("boot-overlay-video-drop");
const clearAllDropTargets = () => {
  viewport.classList.remove("is-drop-target");
  videoDropZone?.classList.remove("is-drop-target");
};
document.addEventListener("dragover", (event) => {
  if (hasDraggedFiles(event)) event.preventDefault();
});
document.addEventListener("drop", (event) => {
  if (hasDraggedFiles(event) && !viewport.contains(event.target) && !videoDropZone?.contains(event.target)) {
    event.preventDefault();
    clearAllDropTargets();
  }
});
viewport.addEventListener("dragenter", (event) => {
  if (busy || !hasDraggedFiles(event)) return;
  event.preventDefault();
  viewport.classList.add("is-drop-target");
});
viewport.addEventListener("dragover", (event) => {
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = busy ? "none" : "copy";
  if (!busy) viewport.classList.add("is-drop-target");
});
viewport.addEventListener("dragleave", (event) => {
  if (!event.relatedTarget || !viewport.contains(event.relatedTarget)) viewport.classList.remove("is-drop-target");
});
viewport.addEventListener("drop", (event) => {
  viewport.classList.remove("is-drop-target");
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
  if (busy) return;
  const file = event.dataTransfer?.files?.[0];
  if (!file) return;
  void run(async () => {
    status.textContent = "正在载入壁纸…";
    const result = await window.themePreview.importDroppedFile(file);
    applyImportedWallpaperResult(result);
  })();
});
window.addEventListener("dragend", clearAllDropTargets);
window.addEventListener("blur", () => {
  clearAllDropTargets();
  setShellPeek(false);
});
videoDropZone?.addEventListener("dragenter", (event) => {
  if (busy || !hasDraggedFiles(event)) return;
  event.preventDefault();
  videoDropZone.classList.add("is-drop-target");
});
videoDropZone?.addEventListener("dragover", (event) => {
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = busy ? "none" : "copy";
  if (!busy) videoDropZone.classList.add("is-drop-target");
});
videoDropZone?.addEventListener("dragleave", (event) => {
  if (!event.relatedTarget || !videoDropZone.contains(event.relatedTarget)) {
    videoDropZone.classList.remove("is-drop-target");
  }
});
videoDropZone?.addEventListener("drop", (event) => {
  videoDropZone.classList.remove("is-drop-target");
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
  if (busy) return;
  const file = event.dataTransfer?.files?.[0];
  if (!file) return;
  void run(async () => {
    setStartupStatus("正在载入拖入的开屏视频…");
    const result = await window.themePreview.importDroppedStartupVideo(file);
    if (!result || result.error) {
      setStartupStatus(result?.error || "无法载入拖入的开屏视频。");
      return;
    }
    startupName(result.name);
    startupUrl = result.url;
    setStartupStatus(result.compatWarning || `已将「${result.name}」设为默认开屏视频。`);
    void refreshBootOverlay().catch(() => {});
  })();
});
document.addEventListener("paste", (event) => {
  if (activePage !== "appearance") return;
  if (busy || document.querySelector("dialog[open]")) return;
  const activeTag = document.activeElement?.tagName;
  if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;
  const items = Array.from(event.clipboardData?.items || []);
  const imageItem = items.find((item) => item.type.startsWith("image/"));
  const plainText = event.clipboardData?.getData("text/plain") || "";
  if (!imageItem && plainText.trim()) return;
  if (imageItem) {
    const file = imageItem.getAsFile();
    if (!file) return;
    event.preventDefault();
    void run(async () => {
      status.textContent = "正在载入剪贴板图片…";
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = await window.themePreview.importPastedImage({ bytes, mime: file.type });
      applyImportedWallpaperResult(result);
    })();
    return;
  }
  event.preventDefault();
  void run(async () => {
    const result = await window.themePreview.importPastedImage({ fromClipboard: true });
    if (result) applyImportedWallpaperResult(result);
  })();
});
field("import-wallpaper").addEventListener("click", run(() => importWallpaper("wallpaper")));
field("import-motion").addEventListener("click", run(() => importWallpaper("video-wallpaper")));
field("repair-wallpaper").addEventListener("click", run(async () => {
  if (!missingWallpaper) return;
  const result = await window.themePreview.relinkMaterial(missingWallpaper, true);
  if (!result?.url) { status.textContent = result?.error || "素材路径未更改。"; return; }
  customUrl = result.url;
  missingWallpaper = "";
  await refreshLibrary();
  await refreshMissingCount();
  status.textContent = `已重新定位壁纸「${result.name}」。`;
}));

const launchControls = [
  {element:field("dim-strength"),key:"focusStrength",property:"value"},
  {element:field("dim-seconds"),key:"focusSeconds",property:"value"},
  { element: field("focus-dim"), key: "focusDim", property: "checked" },
  { element: field("startup-auto-random"), key: "autoRandomTheme", property: "checked" },
  { element: field("startup-auto-start-tray"), key: "autoStartTray", property: "checked" },
  { element: field("startup-video-power-saver"), key: "videoPowerSaver", property: "checked" },
  { element: field("startup-auto-rotate-minutes"), key: "autoRotateMinutes", property: "value" },
  { element: field("startup-auto-rotate-scope"), key: "autoRotateScope", property: "value" },
  { element: field("startup-global-shortcuts"), key: "globalShortcutsEnabled", property: "checked" },
  { element: field("startup-cdp-port"), key: "cdpPort", property: "value" }
];
for (const action of ["scan", "manual", "auto"]) {
  field("desktop-" + action).addEventListener("click", run(async () => {
    const label = field("desktop-client-path");
    const previous = label.textContent;
    label.textContent = "正在检测客户端…";
    try {
      const result = await window.themePreview.desktopClient(action);
      label.textContent = result?.error || (result?.path
        ? `${result.manual ? "手动指定" : result.kind === "msix" ? "商店安装" : "已自动检测"} · ${result.path}`
        : result ? "未发现客户端，可以手动选择 EXE。" : previous);
      if (result && !result.error) field("desktop-auto").hidden = !result.manual;
    } catch {
      label.textContent = "无法检测客户端，请重试或手动选择 EXE。";
    }
  }));
}
function setStartupStatus(message) {
  if (activePage === "startup") status.textContent = message;
  else pageMessages.set("startup", message);
}
const { renderBootOverlayState, refreshBootOverlay } = globalThis.createBootOverlayPanel({
  field,
  run,
  syncRangeProgress,
  setStartupStatus,
  summarizeOverlayEvents,
  bootOverlayApi: (action, payload) => window.themePreview.bootOverlay(action, payload)
});
const defaultKeys={toggleSkin:"CommandOrControl+Alt+S",randomTheme:"CommandOrControl+Alt+R",picker:"Alt+Shift+S"};
const shortcutFields={};
for(const [name,label] of Object.entries({toggleSkin:"开关皮肤",randomTheme:"随机换肤",picker:"快捷面板"})){
  const row=document.createElement("label"),input=document.createElement("input");
  input.readOnly=true;
  input.onkeydown=e=>{
    if(e.key==="Tab"||e.key==="Escape")return;
    e.preventDefault();
    const mods=[e.ctrlKey&&"Ctrl",e.altKey&&"Alt",e.shiftKey&&"Shift"].filter(Boolean);
    if(e.metaKey||mods.length!==2||!/^([A-Za-z]|[0-9])$/.test(e.key))return showToast("请选择两个修饰键和一个字母或数字");
    input.value=mods.join("+")+"+"+e.key.toUpperCase();
  };
  row.append(label,input);field("key-fields").append(row);shortcutFields[name]=input;
}
function fillKeys(keys){for(const [name,input] of Object.entries(shortcutFields))input.value=keys[name].replace("CommandOrControl","Ctrl")}
field("keys-reset").onclick=()=>fillKeys(defaultKeys);
field("keys-save").onclick=async()=>{
  const keys=Object.fromEntries(Object.entries(shortcutFields).map(([k,v])=>[k,v.value.replace("Ctrl","CommandOrControl")]));
  const result=await window.themePreview.launchPreferences("shortcutKeys",keys).catch(()=>null);
  if(result)reflectLaunchPreferences(result);
  showToast(result?"已保存快捷键":"快捷键重复或冲突，无法保存");
};
function renderGlobalShortcutHint(preferences) {
  const keys=preferences.shortcutKeys||defaultKeys;
  fillKeys(keys);
  const st=preferences.globalShortcutStatus||{};
  const label=k=>keys[k].replace("CommandOrControl","Ctrl")+(preferences.globalShortcutsEnabled&&!st[k]?"（未注册）":"");
  field("global-shortcut-hint").textContent="开关皮肤 "+label("toggleSkin")+" · 随机换肤 "+label("randomTheme");
  field("picker-hint").textContent="快速换肤 "+label("picker");
  const pending=preferences.pendingClient;
  field("version-guard").hidden=!pending;
  if(pending){
    field("version-detail").textContent=pending.product+" · "+pending.before+" → "+pending.version+"。请确认更新来源，连接时仍会校验签名。";
    field("version-confirm").onclick=async()=>{
      const response=await window.themePreview.launchPreferences("confirmVersion",pending.product+"@"+pending.version).catch(()=>null);
      if(response)reflectLaunchPreferences(response);
      showToast(response?"版本已确认，请重新连接":"无法确认，检查安全模式或刷新设置");
    };
  }
}
function initDayNightHourSelects() {
  for (const id of ["startup-day-start-hour", "startup-night-start-hour"]) {
    const select = field(id);
    if (!select || select.options.length > 0) continue;
    for (let h = 0; h < 24; h++) {
      const option = document.createElement("option");
      option.value = String(h);
      option.textContent = String(h).padStart(2, "0") + ":00";
      select.append(option);
    }
  }
}
function populateDayNightThemeSelects(dayRef = currentDayNightPrefs?.dayThemeRef, nightRef = currentDayNightPrefs?.nightThemeRef) {
  const daySelect = field("startup-day-theme");
  const nightSelect = field("startup-night-theme");
  if (!daySelect || !nightSelect || !themes.length) return;
  const usableLibrary = libraryEntries.filter((entry) => !entry.missing);
  for (const [select, preferred] of [[daySelect, dayRef || daySelect.value], [nightSelect, nightRef || nightSelect.value]]) {
    select.replaceChildren();
    const builtinGroup = document.createElement("optgroup");
    builtinGroup.label = "内置皮肤";
    for (const theme of themes) {
      const opt = document.createElement("option");
      opt.value = "builtin:" + theme.id;
      opt.textContent = theme.label;
      builtinGroup.append(opt);
    }
    select.append(builtinGroup);
    if (usableLibrary.length) {
      const libGroup = document.createElement("optgroup");
      libGroup.label = "我的主题 / 已下载";
      for (const entry of usableLibrary) {
        const opt = document.createElement("option");
        opt.value = "library:" + entry.key;
        opt.textContent = entry.name;
        libGroup.append(opt);
      }
      select.append(libGroup);
    }
    if (preferred && [...select.options].some((o) => o.value === preferred)) {
      select.value = preferred;
    } else if (preferred) {
      const missingOpt = document.createElement("option");
      missingOpt.value = preferred;
      missingOpt.disabled = true;
      missingOpt.textContent = "⚠ 原绑定主题不可用（请重新选择）";
      select.prepend(missingOpt);
      select.value = preferred;
    } else if (select.options.length) {
      select.selectedIndex = 0;
    }
  }
}
initDayNightHourSelects();
function reflectDayNightPreferences(preferences) {
  const dn = preferences?.dayNight;
  if (!dn) return;
  currentDayNightPrefs = dn;
  field("startup-day-night-mode").value = dn.mode || "off";
  field("day-night-config").hidden = dn.mode === "off";
  field("day-night-hours").hidden = dn.mode !== "schedule";
  field("startup-day-start-hour").value = String(dn.dayStartHour ?? 7);
  field("startup-night-start-hour").value = String(dn.nightStartHour ?? 19);
  populateDayNightThemeSelects(dn.dayThemeRef, dn.nightThemeRef);
  const hint = field("day-night-hint");
  if (hint) {
    const active = preferences.dayNightActivePeriod;
    const missing = preferences.dayNightMissing;
    if (dn.mode !== "off" && (missing?.day || missing?.night)) {
      hint.dataset.status = "warn";
      hint.textContent = "部分日夜外观绑定主题或壁纸已不可用，请重新选择对应主题。";
    } else {
      delete hint.dataset.status;
      hint.textContent = dn.mode === "off" ? ""
        : active === "night" ? "当前识别为夜间 · 已启用夜间外观配置（已自动暂停定时/启动随机）"
        : active === "day" ? "当前识别为日间 · 已启用日间外观配置（已自动暂停定时/启动随机）"
        : "";
    }
  }
}
function reflectLaunchPreferences(preferences) {
  field("preferences-error").hidden = true;
  field("startup-auto-start-tray").disabled=!!preferences.loginError;
  field("login-label").textContent=preferences.loginError?"启动项冲突":preferences.autoStartTray?"已开启":"已关闭";
  for (const { element, key, property } of launchControls) element[property] = preferences[key];
  renderGlobalShortcutHint(preferences);
  reflectDayNightPreferences(preferences);
  if (preferences?.bootOverlay) {
    renderBootOverlayState({ config: preferences.bootOverlay });
  }
}
for (const [id, patchKey] of [
  ["startup-day-night-mode", "mode"],
  ["startup-day-start-hour", "dayStartHour"],
  ["startup-night-start-hour", "nightStartHour"],
  ["startup-day-theme", "dayThemeRef"],
  ["startup-night-theme", "nightThemeRef"]
]) {
  const el = field(id);
  el?.addEventListener("change", async () => {
    const rawVal = el.value;
    const val = patchKey === "dayStartHour" || patchKey === "nightStartHour" ? Number(rawVal) : rawVal;
    const prevMode = currentDayNightPrefs?.mode || "off";
    el.disabled = true;
    try {
      const next = await window.themePreview.launchPreferences("dayNight", { [patchKey]: val });
      if (!next) throw new Error("Day/night update rejected");
      reflectLaunchPreferences(next);
      setStartupStatus(
        next.dayNight?.mode === "off"
          ? "已关闭日间 / 夜间双外观自动切换。"
          : prevMode === "off"
            ? "日间 / 夜间双外观已启用，并已自动关闭定时轮播与启动随机换肤以免冲突。"
            : "日间 / 夜间双外观设置已保存并立即生效。"
      );
    } catch {
      await refreshLaunchPreferences().catch(() => {});
      setStartupStatus("保存日间 / 夜间双外观设置失败。");
    } finally {
      el.disabled = false;
    }
  });
}
async function loadStartupPanel() {
  const retry = field("preferences-retry");
  if (retry.disabled) return;
  retry.disabled = true;
  try {
    await refreshLaunchPreferences();
  } catch {
    field("preferences-error").hidden = false;
    field("startup-auto-start-tray").disabled = true;
    field("login-label").textContent = "状态未知";
  } finally {
    retry.disabled = false;
  }
}
field("preferences-retry").addEventListener("click", loadStartupPanel);
async function refreshLaunchPreferences() {
  const preferences = await window.themePreview.launchPreferences();
  if (!preferences) throw new Error("Launch preferences unavailable");
  reflectLaunchPreferences(preferences);
}
window.themePreview.onLaunchPreferences(reflectLaunchPreferences);
for (const { element, key, property } of launchControls) {
  element.addEventListener("change", async () => {
    const value = key === "focusStrength" || key === "focusSeconds" || key === "volume" || key === "cdpPort" || key === "autoRotateMinutes"
      ? Number(element.value) : element[property];
    if(key.startsWith("focus")&&property==="value"&&(!element.value||!element.validity.valid)){
      await refreshLaunchPreferences().catch(()=>{});setStartupStatus("数值超出允许范围，已恢复原值。");return;
    }
    if (key === "cdpPort" && (!Number.isInteger(value) || value < 1024 || value > 65535)) {
      await refreshLaunchPreferences().catch(() => {});
      setStartupStatus("请输入 1024 ~ 65535 之间的有效端口号。");
      return;
    }
    const prevDayNightMode = currentDayNightPrefs?.mode || "off";
    element.disabled = true;
    try {
      const next = await window.themePreview.launchPreferences(key, value);
      if (!next) throw new Error("Launch setting rejected");
      reflectLaunchPreferences(next);
      const disabledDayNight = prevDayNightMode !== "off" && next.dayNight?.mode === "off";
      setStartupStatus(
        key === "focusDim" ? (value?"已开启专注模式。":"已关闭专注模式。")
          : key === "autoStartTray" ? (value?"已开启开机自启动，登录后静默进入托盘。":"已关闭开机自启动。")
          : key === "cdpPort" ? "CDP 调试端口已保存，下次启动客户端生效。"
          : key === "autoRotateMinutes"
            ? (value > 0
              ? (disabledDayNight ? `已开启每 ${value} 分钟自动轮播，并自动关闭日夜双外观以免冲突。` : `已开启每 ${value} 分钟自动轮播换肤。`)
              : "已关闭定时自动轮播。")
          : key === "autoRandomTheme" && value
            ? (disabledDayNight ? "已开启每次启动随机换肤，并自动关闭日夜双外观以免冲突。" : "启动设置已保存。")
          : key === "autoRotateScope" ? "随机 / 轮播范围已更新。"
          : key === "globalShortcutsEnabled" ? (value ? "已更新全局快捷键设置。" : "已关闭全局快捷键。")
          : key === "videoPowerSaver" ? (value ? "已开启锁屏与电池供电动态壁纸省电守护。" : "已关闭动态壁纸省电守护。")
          : "启动设置已保存。"
      );
    } catch {
      await refreshLaunchPreferences().catch(() => {});
      setStartupStatus("启动设置保存失败。");
    } finally {
      element.disabled = false;
    }
  });
}

field("startup-cdp-port")?.addEventListener("input", () => {
  const hint = field("cdp-port-hint");
  if (hint) {
    hint.hidden = true;
    hint.textContent = "";
    delete hint.dataset.status;
  }
});
field("check-cdp-port")?.addEventListener("click", run(async () => {
  const port = Number(field("startup-cdp-port")?.value);
  const hint = field("cdp-port-hint");
  const result = await window.themePreview.checkCdpPort(port);
  if (hint && result) {
    hint.dataset.status = result.status || "";
    hint.textContent = result.message || "";
    hint.hidden = !hint.textContent;
  }
}));

field("import-video").addEventListener("click", run(async () => {
  status.textContent = "";
  const result = await window.themePreview.pick("video");
  if (!result) return;
  if (result.error) { status.textContent = result.error; return; }
  status.textContent = result.compatWarning || "已设置贴窗开屏视频素材，下次打开已勾选应用时自动播放。";
  startupName(result.name);
  startupUrl = result.url;
  void refreshBootOverlay().catch(() => {});
}));

field("reset-video").addEventListener("click", run(async () => {
  await window.themePreview.resetVideo();
  status.textContent = "已还原内置开屏视频素材。";
  startupName("");
  startupUrl = "";
  void refreshBootOverlay().catch(() => {});
}));
field("builtin-startup").addEventListener("change", async (event) => {
  const select = event.currentTarget;
  const choice = select.value;
  if (choice === "custom") return;
  select.disabled = true;
  try {
    if (!await window.themePreview.setBuiltinStartup(choice)) throw new Error("Selection unavailable");
    builtinStartup = choice;
    startupUrl = "";
    startupName("");
    setStartupStatus("已切换内置开屏视频素材，贴窗守护将立即使用新视频。");
    void refreshBootOverlay().catch(() => {});
  } catch {
    select.value = hasCustomStartup ? "custom" : builtinStartup;
    setStartupStatus("无法保存开屏视频选择，请重试。");
  } finally {
    select.disabled = false;
    syncStartupChoiceCards();
  }
});
field("repair-startup").addEventListener("click", run(async () => {
  if (!missingStartup) return;
  const result = await window.themePreview.relinkMaterial(missingStartup);
  if (!result?.url) { setStartupStatus(result?.error || "素材路径未更改。"); return; }
  startupName(result.name);
  startupUrl = result.url;
  setStartupStatus(`已重新定位启动视频「${result.name}」。`);
  await refreshMissingCount();
  void refreshBootOverlay().catch(() => {});
}));

const videoDialog = field("video-dialog");
const previewVideo = field("startup-preview-media");
const videoHint = "拖动两端裁剪，中间定位。仅保存后生效，原视频不变。";
let cutFrame = 0, cutConfig = {}, cutStep = null;
let clipEditor, cutSaving=false, cutSession=0;
let previewVolume = 0.85;
let lastGain = null;
function setPreviewGain(level) {
  lastGain = previewVolume * level;
  if (previewVideo.volume !== lastGain) previewVideo.volume = lastGain;
}
previewVideo.addEventListener("volumechange", () => {
  if (previewVideo.volume !== lastGain) previewVolume = previewVideo.volume;
});
function clipLevel(seconds, duration) {
  const x = Math.max(0, Math.min(1, seconds / Math.max(0.01, duration)));
  return x*x*(3-2*x);
}
function clipTiming(c) {
  const rate = c.speed/100, start = c.clipStart/1000;
  const end = Math.min(c.clipEnd/1000 || previewVideo.duration, previewVideo.duration,
    start + rate*(cutConfig.maxDurationSec || Infinity));
  return {rate,start,end,length:(end-start)/rate};
}
function refreshCutMeter() {
  clipEditor?.paint();
  const c=readCut(true);
  const valid=Boolean(c && Number.isFinite(previewVideo.duration));
  field("cut-play").disabled=!valid;
  field("cut-save").disabled=!valid||cutSaving;
  const region=field("cut-region");
  region.hidden=!valid;
  if(!valid) {
    field("cut-duration").textContent=Number.isFinite(previewVideo.duration)?"片段时间无效":"读取视频中…";
    return;
  }
  const {start,end,length}=clipTiming(c);
  region.style.left=(100*start/previewVideo.duration)+"%";
  region.style.width=(100*(end-start)/previewVideo.duration)+"%";
  field("cut-duration").textContent="片段 "+length.toFixed(2)+" 秒 · "+c.speed/100+"×";
}
const cutCursor = field("cut-cursor");
const cutSeek = field("cut-seek");
const cutTime = field("cut-time");
function showPlayhead() {
  if (!Number.isFinite(previewVideo.duration) || previewVideo.duration<=0) return;
  const percent = Math.min(100,Math.max(0,100*previewVideo.currentTime/previewVideo.duration));
  cutCursor.style.transform = "translateX("+percent.toFixed(3)+"%)";
}
function syncSeekTime() {
  const time = previewVideo.currentTime || 0;
  const label = time.toFixed(2)+" 秒";
  if (cutTime.textContent!==label) cutTime.textContent=label;
  if (!cutSeek.disabled) cutSeek.value=String(time);
  showPlayhead();
}
function syncSeekBounds() {
  const duration = previewVideo.duration;
  cutSeek.disabled=!Number.isFinite(duration) || duration<=0;
  cutSeek.max=cutSeek.disabled ? "1" : String(duration);
  if (cutSeek.disabled) {
    cutSeek.value="0";
    cutTime.textContent="0.00 秒";
    cutCursor.style.transform="translateX(0%)";
  } else syncSeekTime();
}
for (const event of ["durationchange","emptied"]) previewVideo.addEventListener(event,syncSeekBounds);
for (const event of ["timeupdate","seeked","pause"]) previewVideo.addEventListener(event,syncSeekTime);
function seekPreview(time) {
  if (!videoDialog.open || cutSeek.disabled || !Number.isFinite(time)) return;
  // Switch to a paused source frame without changing the saved clip or the form.
  if (cutStep || !previewVideo.paused || !field("cut-replay").hidden) stopCut();
  if (Math.abs(previewVideo.currentTime-time)>0.0001) previewVideo.currentTime=time;
  syncSeekTime();
}
cutSeek.addEventListener("input",()=>seekPreview(cutSeek.valueAsNumber));
// The entire track is draggable, including when the first press misses the native thumb.
let scrubPointer=null, lastScrubAt=0;
function scrubAt(event) {
  const rect=cutSeek.getBoundingClientRect();
  if (!rect.width) return;
  const fraction=Math.min(1,Math.max(0,(event.clientX-rect.left)/rect.width));
  cutSeek.value=String(fraction * previewVideo.duration);
  seekPreview(cutSeek.valueAsNumber);
  lastScrubAt=event.timeStamp;
}
cutSeek.addEventListener("pointerdown",event=>{
  if (!event.isPrimary || event.button!==0 || cutSeek.disabled) return;
  event.preventDefault();
  cutSeek.focus({preventScroll:true});
  cutSeek.setPointerCapture(event.pointerId);
  scrubPointer=event.pointerId;
  scrubAt(event);
});
cutSeek.addEventListener("pointermove",event=>{
  // Limit decoder work during a drag. The final position is always committed on release.
  if (event.pointerId===scrubPointer && event.timeStamp-lastScrubAt>=32) scrubAt(event);
});
cutSeek.addEventListener("pointerup",event=>{
  if (event.pointerId!==scrubPointer) return;
  scrubPointer=null;
  scrubAt(event);
});
for (const type of ["pointercancel","lostpointercapture"]) cutSeek.addEventListener(type,event=>{
  if (event.pointerId===scrubPointer) scrubPointer=null;
});
previewVideo.addEventListener("ended",()=>cutStep?.());
document.querySelector(".cut-grid").addEventListener("input",()=>{
  refreshCutMeter();
  if(!field("cut-play").disabled) field("video-info").textContent=videoHint;
  else field("video-info").textContent="请检查片段范围，至少保留 0.5 秒，终点不能超过片尾。";
});
previewVideo.addEventListener("playing",()=>{if(cutStep){cancelAnimationFrame(cutFrame);cutStep();}});
function showCut(cfg) {
  field("cut-start").value = (cfg.clipStart || 0)/1000;
  field("cut-end").value = cfg.clipEnd ? cfg.clipEnd/1000 : "";
  field("cut-speed").value = cfg.speed || 100;
  field("cut-in").value = (cfg.fadeIn ?? 100)/1000;
  field("cut-out").value = (cfg.fadeOut ?? 650)/1000;
}
function readCut(silent=false) {
  const ms = id => Math.round(Number(field("cut-"+id).value)*1000);
  const values = {clipStart:ms("start"),clipEnd:ms("end"),speed:Number(field("cut-speed").value),fadeIn:ms("in"),fadeOut:ms("out")};
  const duration = previewVideo.duration * 1000;
  if ([...document.querySelectorAll(".cut-grid input")].some(i=>!i.validity.valid || (!i.value && i.id!=="cut-end")) ||
      (field("cut-end").value && !values.clipEnd) ||
      (values.clipEnd && values.clipEnd > duration+6) ||
      (values.clipEnd || duration)-values.clipStart < 500) {
    if(!silent) field("video-info").textContent = "请检查时间，片段至少需要 0.5 秒，终点不能超过片尾。";
    return null;
  }
  return values;
}
function stopCut(finished=false) {
  cutStep = null;
  cancelAnimationFrame(cutFrame);
  previewVideo.pause();
  previewVideo.style.opacity = finished ? "0" : "";
  field("cut-replay").hidden = !finished;
  previewVideo.playbackRate = 1;
  setPreviewGain(1);
  showPlayhead();
}
for(const [key,id] of [["in","start"],["out","end"]]) {
  field("cut-mark-"+key).onclick=()=>{
    const input=field("cut-"+id);
    input.value=previewVideo.currentTime.toFixed(2);
    input.dispatchEvent(new Event("input",{bubbles:true}));
  };
}
field("cut-reset").onclick=()=>{
  stopCut();showCut({});refreshCutMeter();
  field("video-info").textContent=videoHint;
};
field("cut-source").onclick=()=>{
  stopCut();
  previewVideo.currentTime=0;
  field("video-info").textContent="原片 · 1×，不使用剪辑或淡入淡出。";
  previewVideo.play().catch(()=>{});
};
function playCut() {
  const v=previewVideo,c=readCut();
  refreshCutMeter();
  if(!c || !Number.isFinite(v.duration)) return;
  stopCut();
  const {rate,start,length}=clipTiming(c);
  const fadeIn=Math.min(length/2,c.fadeIn/1000);
  const fadeOut=Math.min(length/2,c.fadeOut/1000);
  setPreviewGain(0);
  v.style.opacity="0";
  v.currentTime=start;
  v.playbackRate=rate;
  field("video-info").textContent=videoHint;
  let lastCursorAt = -Infinity;
  function step() {
    if(cutStep!==step) return;
    if(v.seeking || v.readyState<2) {
      setPreviewGain(0);
      if(!v.paused) cutFrame=requestAnimationFrame(step);
      return;
    }
    const t=(v.currentTime-start)/rate;
    if(t < -0.01 && !v.seeking) {v.currentTime=start;}
    if(t>=length || v.ended || !videoDialog.open) {stopCut(videoDialog.open);return}
    const level=v.seeking?0:clipLevel(t,fadeIn)*clipLevel(length-t,fadeOut);
    if(v.style.opacity!==String(level)) v.style.opacity=String(level);
    setPreviewGain(level);
    // Keep the gain and clip boundary checks independent of cursor painting.
    const now = performance.now();
    if (now-lastCursorAt>=16) { showPlayhead(); lastCursorAt=now; }
    if(!v.paused) cutFrame=requestAnimationFrame(step);
  }
  cutStep=step;
  v.play().then(()=>{
    if(cutStep===step){cancelAnimationFrame(cutFrame);step();}
  }).catch(()=>{if(cutStep===step) stopCut()});
}
field("cut-play").onclick=field("cut-replay").onclick=playCut;
clipEditor=globalThis.createClipEditor({field,video:previewVideo,seekPreview,refreshCutMeter,stopCut});
previewVideo.addEventListener("loadedmetadata",()=>{
  if(!videoDialog.open) return;
  syncSeekBounds();
  const restored=clipEditor.open(startupUrl?"":builtinStartup);
  refreshCutMeter();
  if(!field("cut-play").disabled && !document.hidden) playCut();
  else if(field("cut-play").disabled) field("video-info").textContent="已保存的片段不适用于此视频，请重置时间或播放原片。";
  if(restored)field("video-info").textContent=field("cut-play").disabled?"已恢复草稿，请检查片段范围。":"已恢复这段视频的草稿，保存后生效。";
});
field("cut-save").onclick=async()=>{
  const c=readCut(); if(!c||cutSaving||!videoDialog.open) return;
  const session=cutSession, values=clipEditor.snapshot();
  cutSaving=true;
  refreshCutMeter();
  try {
    const next=await window.themePreview.bootOverlay("set",c);
    if(!next?.config) throw Error();
    renderBootOverlayState(next);
    if(session!==cutSession)return;
    cutConfig=next.config;
    clipEditor.saved(values);
    field("video-info").textContent=clipEditor.snapshot()===values?"已保存，下一次贴窗播放生效。":"已保存上次提交，后续调整仍为草稿。";
  } catch {if(session===cutSession)field("video-info").textContent="保存失败，已保留草稿。"}
  finally{cutSaving=false;if(videoDialog.open)refreshCutMeter();}
};
field("retry-launch").addEventListener("click", run(() => window.themePreview.launch()));
field("retry-skin").addEventListener("click", run(() => showApplyResult(() => window.themePreview.retrySkin())));

field("preview-video").addEventListener("click", async () => {
  if(videoDialog.open)return;
  const session=++cutSession;
  const state=await window.themePreview.bootOverlay("get").catch(()=>null);
  if(session!==cutSession||activePage!=="startup")return;
  cutConfig = state?.config || {};
  showCut(cutConfig);
  setShellPeek(false);
  field("video-info").textContent = videoHint;
  syncStartupThumbVideos(false);
  motion.pause();
  syncLibraryVideoThumbs(false);
  field("cut-play").disabled=field("cut-save").disabled=true;
  field("cut-duration").textContent="读取视频中…";
  field("cut-region").hidden=true;
  syncSeekBounds();
  previewVideo.src = startupUrl || "../assets/" + (builtinStartupFiles[builtinStartup] || "startup-video.mp4");
  previewVolume=(cutConfig.volume ?? 85)/100;
  previewVideo.muted=Boolean(cutConfig.muted);
  setPreviewGain(0);
  videoDialog.showModal();
});
field("close-video").addEventListener("click", () => videoDialog.close());
previewVideo.addEventListener("error", () => {
  if (videoDialog.open) field("video-info").textContent = "无法播放此文件，请检查视频格式或文件是否已移走。";
});
videoDialog.addEventListener("close", () => {
  cutSession++;
  clipEditor.close();
  scrubPointer=null;
  syncLibraryVideoThumbs(activePage==="library");
  stopCut();
  previewVideo.removeAttribute("src");
  previewVideo.load();
  syncSeekBounds();
  syncStartupThumbVideos(activePage==="startup" && !document.hidden);
  if(selected) refreshPreview();
});

field("launch").addEventListener("click", run(() => window.themePreview.launch()));

const sceneButtons = [...document.querySelectorAll("[data-preview-scene]")];
const wallpaperButton = field("toggle-shell");
let lastScene = "home";
function selectScene(scene) {
  renderPreviewScene(scene);
  try { localStorage.setItem("studio.previewScene",scene); } catch {}
}
wallpaperButton.addEventListener("click", () => {
  selectScene(viewport.classList.contains("is-shell-hidden") ? lastScene : "wallpaper");
});
function renderPreviewScene(scene) {
  const onlyWallpaper = scene === "wallpaper";
  viewport.classList.toggle("is-shell-hidden", onlyWallpaper);
  wallpaperButton.setAttribute("aria-pressed", String(onlyWallpaper));
  wallpaperButton.title = onlyWallpaper ? "切回上次的模拟场景" : "只看壁纸与调色，按住空格可看原图";
  for (const btn of sceneButtons) {
    btn.setAttribute("aria-pressed", String(btn.dataset.previewScene === scene));
  }
  if (onlyWallpaper) return;
  lastScene = scene;
  const content = field("scene-content");
  content.replaceChildren();
  const makeMsg = (role, tag, text) => {
    const box = document.createElement("div");
    box.className = "sample-msg sample-msg--" + role;
    const inner = document.createElement(tag);
    inner.textContent = text;
    box.append(inner);
    return box;
  };
  if (scene === "home") {
    const title = document.createElement("strong");
    title.textContent = "我们要构建什么？";
    content.append(title);
    inspection.refreshSample();
    return;
  }
  if (scene === "chat") {
    content.append(
      makeMsg("user", "span", "帮我检查一下这次改动。"),
      makeMsg("assistant", "p", "已修复窄窗口下的按钮重叠，正在检查键盘操作。")
    );
    inspection.refreshSample();
    return;
  }
  const code = document.createElement("pre");
  const tok = (cls, text) => {
    const span = document.createElement("span");
    span.className = cls;
    span.textContent = text;
    return span;
  };
  code.append(
    tok("tok-kw", "if "),
    document.createTextNode("(workspace."),
    tok("tok-fn", "ready"),
    document.createTextNode(") {\n  wallpaper."),
    tok("tok-fn", "play"),
    document.createTextNode("();\n}")
  );
  content.append(makeMsg("user", "span", "窗口就绪后自动播放动态壁纸"), code);
  inspection.refreshSample();
}
for (const btn of sceneButtons) {
  btn.addEventListener("click", () => selectScene(btn.dataset.previewScene || "home"));
}
let initialScene = "wallpaper";
try {
  const saved = localStorage.getItem("studio.previewScene");
  if (sceneButtons.some(button=>button.dataset.previewScene===saved)) initialScene=saved;
} catch {}
renderPreviewScene(initialScene);
field("preview-scene-tabs").addEventListener("keydown", event => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const buttons = [wallpaperButton,...sceneButtons];
  const i = buttons.indexOf(event.target);
  if (i < 0 || !["ArrowLeft","ArrowRight"].includes(event.key)) return;
  event.preventDefault();
  const next = buttons[(i + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length];
  next.focus({preventScroll:true});
  selectScene(next.dataset.previewScene || "wallpaper");
});

const { setStartupHistory } = globalThis.createStartupDiagnosticsPanel({
  field,
  run,
  setStartupStatus,
  computeStartupTimelineSegments,
  maintenance: (action, value) => window.themePreview.maintenance(action, value)
});

function showCompact(compact) {
  document.body.classList.toggle("is-compact", compact);
  document.querySelector(".masthead")?.classList.toggle("is-compact", compact);
  const advanced = document.querySelector(".appearance-advanced");
  if (advanced) {
    try { advanced.open = localStorage.getItem("studio.advanced." + compact) === "open"; } catch {}
    advanced.ontoggle = () => {
      try { localStorage.setItem("studio.advanced." + compact, advanced.open ? "open" : "closed"); } catch {}
    };
  }
  const button = field("compact-view");
  button.setAttribute("aria-pressed", String(compact));
  field("compact-label").textContent = compact ? "标准视图" : "紧凑视图";
  button.title = field("compact-label").textContent;
  button.setAttribute("aria-label",button.title);
}

field("compact-view").addEventListener("click", run(async () => {
  const compact = field("compact-view").getAttribute("aria-pressed") !== "true";
  if (!await window.themePreview.setCompact(compact)) throw new Error("View preference unavailable");
  showCompact(compact);
}));

async function initialize(skipDraft = false) {
  const data = await window.themePreview.list();
  const desktopPath = data?.desktopClientPath;
  field("desktop-client-path").textContent = desktopPath ? "手动指定 · " + desktopPath : "启动时自动检测 ChatGPT 或 Codex。";
  field("desktop-auto").hidden = !desktopPath;
  for (const section of ["library", "downloaded"]) {
    const sort = data?.librarySort?.[section];
    field(section + "-sort").value = ["recent", "name", "favorite","manual"].includes(sort) ? sort : "recent";
  }
  renderWorkbenchStatus(data?.workbenchStatus);
  if (!data?.themes.length) throw new Error("missing themes");
  themes = data.themes;
  const validBuiltinIds = new Set(themes.map((t) => t.id));
  if (Array.isArray(data.builtinStars) && data.builtinStars.length) {
    builtinStars.clear();
    for (const id of data.builtinStars) if (validBuiltinIds.has(id)) builtinStars.add(id);
  } else if (builtinStars.size) {
    const migratedStars = [...builtinStars].filter((id) => validBuiltinIds.has(id));
    builtinStars.clear();
    for (const id of migratedStars) builtinStars.add(id);
    if (migratedStars.length) {
      void window.themePreview.library("set-builtin-stars", migratedStars).catch(() => {});
    }
  }
  const cfgQuickOrder = data.quickBarOrder && typeof data.quickBarOrder === "object" ? data.quickBarOrder : {};
  for (const src of ["featured", "favorites"]) {
    if (Array.isArray(cfgQuickOrder[src]) && cfgQuickOrder[src].length) {
      quickBarOrder[src] = cfgQuickOrder[src];
    } else if (Array.isArray(quickBarOrder[src]) && quickBarOrder[src].length) {
      void window.themePreview.library("set-quick-order", { source: src, ids: quickBarOrder[src] }).catch(() => {});
    }
  }
  if (Array.isArray(data.libraryManualOrder) && data.libraryManualOrder.length) {
    manualOrder = data.libraryManualOrder;
  } else if (manualOrder.length) {
    void window.themePreview.library("set-manual-order", manualOrder).catch(() => {});
  }
  grid.replaceChildren();
  builtinLooks = data.builtinLooks || {};
  drafts.clear();
  setStartupHistory(data.startupHistory);
  field("rollback-backup").hidden = !data.canRollbackBackup;
  for (const [key, value] of Object.entries(data.drafts || {})) drafts.set(key, value);
  customAppearancePresets = Array.isArray(data.appearancePresets) ? data.appearancePresets : [];
  showCompact(data.compact === true);
  for (const theme of themes) {
    const card = document.createElement("button");
    card.className = "theme";
    card.dataset.id = theme.id;
    card.dataset.category = theme.category || "official";
    card.dataset.styles = Object.keys(stylesByName).filter(key => stylesByName[key].test(theme.label)).join(" ");
    if(theme.preview?.dark && !card.dataset.styles.includes("暗色"))card.dataset.styles+=" 暗色";
    if(theme.preview?.green && !card.dataset.styles.includes("自然"))card.dataset.styles+=" 自然";
    card.dataset.searchLabel = (theme.label + " " + card.dataset.styles).toLocaleLowerCase();
    card.style.setProperty("--card-color", theme.accent);
    card.title = [theme.label, card.dataset.styles].filter(Boolean).join(" · ");
    card.type = "button";
    const thumbnail = document.createElement(theme.wallpaper ? "img" : "div");
    if (theme.wallpaper) {
      const size = theme.preview;
      thumbnail.title = size ? theme.label+" · "+size.width+" × "+size.height : theme.label;
      if(!size)thumbnail.addEventListener("load",()=>{
        thumbnail.title = theme.label+" · "+thumbnail.naturalWidth+" × "+thumbnail.naturalHeight;
      },{once:true});
      setCardSource(thumbnail,theme);
      thumbnail.alt = "";
    } else {
      thumbnail.className = "swatch";
    }
    const name = document.createElement("span");
    name.textContent = theme.label;
    name.title = theme.label;
    card.append(thumbnail, name);
    appendCardState(card);
    card.addEventListener("click", () => {
      showPage("appearance");
      choose(theme);
      skinRail.revealChoice(theme.id);
    });
    grid.append(card);
  }
  filterBuiltinThemes();
  if (field("subtab-builtin-badge")) field("subtab-builtin-badge").textContent = String(themes.length);
  choose(themes.find((theme) => theme.id === data.current) || themes[0],false);
  customUrl = data.custom;
  missingWallpaper = data.wallpaperMissing || "";
  appliedSkin = data.applied;
  if (data.framing) {
    for (const id of [...Object.keys(ranges), "fit"]) {
      if (data.framing[id] !== undefined) field(id).value = data.framing[id];
    }
  }
  if (/^#[\da-f]{6}$/i.test(data.accent)) field("accent").value = data.accent;
  builtinStartup = data.builtinStartupVideo || "original";
  builtinStartupFiles = data.builtinStartupFiles || {};
  startupName(data.startup, data.startupMissing);
  startupUrl = data.startupUrl || "";
  setPreviewBaseline();
  appliedPreviewKey = JSON.stringify(readDraft());
  previewApplyState = data.enabled === false ? "皮肤已关闭" : data.applied?.id === data.current && data.applied.custom === data.custom
    ? "已应用到 Codex" : "已保存，下次启动生效";
  setStatusSilently(data.wallpaperMissing
    ? "当前壁纸文件已移走，可在这里重新定位。"
    : data.enabled ? "" : "皮肤目前已关闭。");
  await Promise.all([refreshLibrary(),refreshMissingCount(),updateUndoAvailability()]);
  renderCustomAppearancePresets();
  previewKey = libraryEntries.find((entry) => entry.downloaded && entry.thumbnail && entry.thumbnail === customUrl && entry.themeId === selected.id)?.key || "";
  const lastDraft = [...drafts.keys()].reverse().find((key) =>
    key.startsWith("builtin:") ? themes.some(({ id }) => id === key.slice(8)) :
      libraryEntries.some((entry) => entry.key === key.slice(8)));
  if (!skipDraft && lastDraft && lastDraft !== currentDraftKey()) {
    const id = lastDraft.slice(8);
    if (lastDraft.startsWith("library:")) showPreset(await window.themePreview.library("open", id), id);
    else choose(themes.find((theme) => theme.id === id));
  }
  offerDraft(drafts.get(currentDraftKey()));
  updateCardStates();
  initialized = true;
  void refreshBootOverlay().catch(() => {});
  if (pendingPreview) void openPendingPreview();
  void checkUpdateSilently();
}

const materialsDialog = field("materials-dialog");
const materialsState = field("materials-state");
let materialEntries = [];
function renderWorkbenchStatus(current) {
  if (!current) return;
  clientConnected = Boolean(current.connected);
  const liveToggle = field("live-sync-codex");
  if (liveToggle) {
    liveToggle.disabled = !clientConnected;
    const help=clientConnected ? "调整参数时实时同步到 Codex" :
      field("safe-banner").hidden ? "尚未连接。通过工作台启动 Codex 后可实时同步" : "安全模式下已暂停实时同步";
    field("live-sync-wrap").title=help;
    liveToggle.setAttribute("aria-label","实时同步 · "+help);
    if (!clientConnected) {
      liveToggle.checked = false;
      livePreviewSent = false;
      clearTimeout(livePreviewTimer);
    }
  }
  const topTheme = field("top-theme");
  if (!selected) topTheme.textContent = current.enabled ? "已保存皮肤 · " + current.theme : "皮肤已关闭";
  if (!selected) topTheme.title = topTheme.textContent;
  topTheme.dataset.enabled = String(Boolean(current.enabled));
  const topClient = field("top-client");
  topClient.textContent = !current.connected ? "客户端未连接" : current.injected ? "客户端已连接 · 皮肤已应用" : "客户端已连接";
  topClient.title = topClient.textContent + "（点击配置客户端与启动项）";
  topClient.setAttribute("aria-label",topClient.title);
  topClient.dataset.connected = String(Boolean(current.connected));
  topClient.dataset.injected = String(Boolean(current.injected));
  if (selected) updateCardStates();
  const topStartup = field("top-startup");
  topStartup.textContent = current.startup ? "贴窗开屏已开启" : "贴窗开屏已暂停";
  topStartup.title = topStartup.textContent + "（点击前往启动配置）";
  topStartup.dataset.startup = String(Boolean(current.startup));
  const recovery = field("config-recovery");
  recovery.textContent = { backup: "主配置无法读取，已载入最近一份可用配置。", defaults: "配置无法读取，当前使用默认设置。" }[current.recovery] || "";
  recovery.hidden = !recovery.textContent;
}
async function refreshMissingCount() {
  const entries = await window.themePreview.materials();
  if (!entries) return;
  const count = entries.filter(item => item.missing).length;
  const button = field("missing-materials");
  button.hidden = !count;
  button.textContent = `修复缺失素材（${count}）`;
}
window.themePreview.onWorkbenchStatus(renderWorkbenchStatus);
const sizeFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });
function formatMediaSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return sizeFormat.format(bytes / 1024) + " KB";
  return sizeFormat.format(bytes / (1024 * 1024)) + " MB";
}
async function renderMaterials() {
  const entries = await window.themePreview.materials();
  if (!entries) throw new Error("Unavailable media catalog");
  materialEntries = entries;
  renderMaterialList();
}
function renderMaterialList() {
  const filter = field("materials-filter").value;
  const entries = materialEntries.filter((entry) =>
    filter === "all" || (filter === "missing" ? entry.missing : filter === entry.kind));
  const kindNames = { image: "图片", motion: "动态壁纸", startup: "启动视频" };
  field("materials-list").replaceChildren(...entries.map((entry) => {
    const row = document.createElement("li");
    row.className = "material-row";
    const thumbnail = document.createElement("div");
    thumbnail.className = "material-thumbnail";
    thumbnail.textContent = entry.missing ? "文件缺失" : kindNames[entry.kind];
    if (entry.thumbnail) {
      const image = document.createElement(entry.kind === "image" ? "img" : "video");
      image.setAttribute("aria-hidden", "true");
      if (image instanceof HTMLImageElement) {
        image.loading = "lazy";
        image.alt = "";
      } else {
        image.preload = "metadata";
        image.muted = true;
        image.addEventListener("loadedmetadata", () => {
          if (Number.isFinite(image.duration) && image.duration > 0) image.currentTime = Math.min(0.05, image.duration / 2);
        }, { once: true });
      }
      image.addEventListener("error", () => { thumbnail.textContent = kindNames[entry.kind]; }, { once: true });
      image.src = entry.thumbnail;
      thumbnail.replaceChildren(image);
    }
    const details = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = entry.name;
    title.title = entry.file;
    const uses = document.createElement("p");
    const size = entry.missing ? "文件缺失" : formatMediaSize(entry.bytes);
    uses.textContent = [kindNames[entry.kind], size, entry.uses.join("、") || "未使用"].join(" · ");
    details.append(title, uses);
    row.append(thumbnail, details);
    if (entry.missing) {
      const locate = document.createElement("button");
      locate.textContent = "重新定位";
      locate.addEventListener("click", run(async () => {
        try {
          const result = await window.themePreview.relinkMaterial(entry.file);
          if (!result || result.error) { materialsState.textContent = result?.error || "未更换素材。"; return; }
          await initialize(true);
          await renderMaterials();
          materialsState.textContent = `素材已替换为「${result.name}」。`;
        } catch {
          materialsState.textContent = "无法替换素材，请重试。";
        }
      }));
      details.append(locate);
    }
    return row;
  }));
  materialsState.textContent = entries.length ? `显示 ${entries.length} / ${materialEntries.length} 项`
    : materialEntries.length ? "没有符合筛选条件的素材。" : "还没有导入本地素材。";
}
field("materials-filter").addEventListener("change", renderMaterialList);
let pendingCleanup;
const cleanupDialog = field("cleanup-dialog");
field("cleanup-open").addEventListener("click", run(async () => {
  pendingCleanup = await window.themePreview.previewCleanup();
  if (!pendingCleanup?.items.length) { materialsState.textContent = "暂无可清理的素材。刚导入的文件会暂时保留。"; return; }
  const total = pendingCleanup.items.reduce((sum, item) => sum + item.bytes, 0);
  field("cleanup-summary").textContent = `${pendingCleanup.items.length} 项，共 ${formatMediaSize(total)}。确认后移到 Windows 回收站。`;
  field("cleanup-list").replaceChildren(...pendingCleanup.items.map((item) => {
    const row = document.createElement("li");
    row.textContent = `${item.name} · ${formatMediaSize(item.bytes)}`;
    return row;
  }));
  cleanupDialog.showModal();
}));
cleanupDialog.addEventListener("close", () => { pendingCleanup = null; });
field("cleanup-commit").addEventListener("click", run(async () => {
  if (!pendingCleanup) return;
  const result = await window.themePreview.commitCleanup(pendingCleanup.token);
  cleanupDialog.close();
  await renderMaterials();
  if (!result) { materialsState.textContent = "清理预览已过期，请重新预览。"; return; }
  materialsState.textContent = `已将 ${result.count} 项（${formatMediaSize(result.bytes)}）移到回收站。`
    + (result.skipped ? `跳过 ${result.skipped} 项。` : "");
}));
field("materials-open").addEventListener("click", run(async () => {
  await renderMaterials();
  if (!materialsDialog.open) materialsDialog.showModal();
}));
field("missing-materials").addEventListener("click", run(async () => {
  field("materials-filter").value = "missing";
  await renderMaterials();
  if (!materialsDialog.open) materialsDialog.showModal();
}));
materialsDialog?.addEventListener("close", () => {
  const list = field("materials-list");
  if (list) {
    for (const video of list.querySelectorAll("video")) {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    list.replaceChildren();
  }
  materialEntries = [];
});

const { checkUpdateSilently } = globalThis.createMaintenancePanel({
  field,
  run,
  formatMediaSize,
  showPage,
  renderBootOverlayState,
  themePreview: window.themePreview
});
field("live-sync-codex")?.addEventListener("change", async () => {
  if (field("live-sync-codex").checked) {
    scheduleLivePreview(true);
    return;
  }
  clearTimeout(livePreviewTimer);
  if (livePreviewSent) {
    livePreviewSent = false;
    await window.themePreview.revertLivePreview().catch(() => {});
    status.textContent = "已停止实时同步，客户端已恢复已保存外观。";
  }
});

window.themePreview.onOpenSaved((key) => {
  pendingPreview = key;
  if (initialized) void openPendingPreview();
});

window.themePreview.onAppliedSkin((value) => {
  appliedSkin = value;
  updateCardStates();
});
window.themePreview.onExternalSkinChanged?.((data) => {
  if (!data) return;
  if (Object.hasOwn(data, "applied")) appliedSkin = data.applied;
  field("undo-apply").hidden = !data.canUndo;
  updateCardStates();
  const draftChanged = Boolean(previewBaseline && controls.some((id) => field(id).value !== previewBaseline[id]));
  const hasUnsavedDraft = !initialized || busy || draftChanged ||
    Boolean(document.querySelector("dialog[open]")) ||
    Boolean(previewKey) ||
    Boolean(appliedPreviewKey && appliedPreviewKey !== JSON.stringify(readDraft()));
  if (hasUnsavedDraft) return;
  const theme = themes.find((item) => item.id === data.id);
  if (!theme) return;
  choose(theme);
  customUrl = data.custom || "";
  missingWallpaper = data.wallpaperMissing || "";
  if (data.framing) {
    for (const id of [...Object.keys(ranges), "fit"]) {
      if (data.framing[id] !== undefined) field(id).value = data.framing[id];
    }
  }
  if (/^#[\da-f]{6}$/i.test(data.accent)) field("accent").value = data.accent;
  setPreviewBaseline();
  appliedPreviewKey = JSON.stringify(readDraft());
  previewApplyState = data.enabled === false ? "皮肤已关闭"
    : appliedSkin?.id === data.id && appliedSkin.custom === (data.custom || "")
    ? "已应用到 Codex" : "已保存，下次启动生效";
  updateCardStates();
  void window.themePreview.syncCurrentWallpaper().catch(() => {});
});
window.themePreview.onStartupDiagnostics(setStartupHistory);

window.themePreview.onLibraryChanged(() => {
  Promise.all([refreshLibrary(), refreshMissingCount()]).catch(() => { status.textContent = "无法刷新主题库。"; });
});

function closeDownloadedMenus(except = null, restoreFocus = false) {
  for (const menu of document.querySelectorAll("details.downloaded-menu[open]")) {
    if (menu === except) continue;
    const focusedInside = restoreFocus && menu.contains(document.activeElement);
    menu.open = false;
    if (focusedInside) menu.querySelector("summary")?.focus({ preventScroll: true });
  }
}
document.addEventListener("toggle", (event) => {
  const target = event.target;
  if (target instanceof HTMLDetailsElement && target.classList.contains("downloaded-menu") && target.open) {
    closeDownloadedMenus(target);
  }
}, true);
document.addEventListener("pointerdown", (event) => {
  if (!event.target?.closest?.("details.downloaded-menu[open]")) {
    closeDownloadedMenus();
  }
});
for (const searchInput of [builtinQuery, field("downloaded-query"), field("library-query")]) {
  searchInput?.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !searchInput.value) return;
    event.preventDefault();
    event.stopPropagation();
    searchInput.value = "";
    searchInput.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
for (const dialogEl of document.querySelectorAll("dialog")) {
  dialogEl.addEventListener("pointerdown", (event) => {
    if (event.target !== dialogEl) return;
    const rect = dialogEl.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
      dialogEl.close();
    }
  });
}

document.addEventListener("keydown", (event) => {
  if (event.code === "Space" && !event.ctrlKey && !event.metaKey && !event.altKey) {
    if (activePage === "appearance" && !document.querySelector("dialog[open]")) {
      const tag = event.target?.tagName;
      if (!["INPUT", "TEXTAREA", "SELECT", "BUTTON", "SUMMARY", "A"].includes(tag) && event.target?.getAttribute?.("role") !== "slider") {
        event.preventDefault();
        if (!event.repeat) setShellPeek(true);
        return;
      }
    }
  }
  if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
    closeDownloadedMenus(null, true);
    return;
  }
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  if (busy || document.querySelector("dialog[open]")) return;
  const lowerKey = event.key.toLowerCase();
  if (activePage === "appearance" && (lowerKey === "z" || lowerKey === "y")) {
    const activeEl = document.activeElement;
    const isTextEditable = activeEl && (
      activeEl.tagName === "TEXTAREA" ||
      (activeEl.tagName === "INPUT" && ["text", "search", "number", "password", "url", "email"].includes((activeEl.type || "text").toLowerCase()))
    );
    if (!isTextEditable) {
      if (lowerKey === "z" && !event.shiftKey) {
        event.preventDefault();
        const prev = appearanceHistory.undo();
        if (prev) applyAppearanceSnapshot(prev, "已撤销上一步外观调整。");
        else status.textContent = "已回到本次最早的参数状态。";
        return;
      }
      if ((lowerKey === "y" && !event.shiftKey) || (lowerKey === "z" && event.shiftKey)) {
        event.preventDefault();
        const next = appearanceHistory.redo();
        if (next) applyAppearanceSnapshot(next, "已重做外观调整。");
        else status.textContent = "已是最新参数状态。";
        return;
      }
    }
  }
  if (event.shiftKey) return;
  if (event.key === "Enter") {
    event.preventDefault();
    const applyBtn = field("apply");
    if (applyBtn && !applyBtn.disabled) applyBtn.click();
    return;
  }
  if (event.key.toLowerCase() === "s") {
    event.preventDefault();
    const savePreviewBtn = field("save-preview-theme");
    const libraryNameInput = field("library-name");
    const librarySaveBtn = field("library-save");
    if (savePreviewBtn && !savePreviewBtn.hidden && !savePreviewBtn.disabled) {
      savePreviewBtn.click();
    } else if (activePage === "library" && libraryNameInput?.value.trim() && librarySaveBtn && !librarySaveBtn.disabled) {
      librarySaveBtn.click();
    } else if (!missingWallpaper) {
      openSaveThemeDialog();
    } else {
      status.textContent = "当前壁纸文件缺失，请先重新定位。";
    }
  }
});
document.addEventListener("keyup", (event) => {
  if (event.code === "Space") setShellPeek(false);
});

function updateImmersive(){
  const active=field("studio-immersive").checked&&!document.body.classList.contains("eco-mode");
  document.body.classList.toggle("studio-immersive",active);
  const img=field("studio-backdrop");
  const src=active&&!wallpaper.hidden&&wallpaper.complete&&wallpaper.naturalWidth?(wallpaper.srcset||wallpaper.getAttribute("src")):"";
  if(!src) img.removeAttribute("src");
  else if(img.getAttribute("src")!==src)img.src=src;
}
try{field("studio-immersive").checked=localStorage.getItem("studio.immersive")==="on"}catch{}
field("studio-immersive").onchange=()=>{
  updateImmersive();
  try{localStorage.setItem("studio.immersive",field("studio-immersive").checked?"on":"off")}catch{}
  if(document.body.classList.contains("eco-mode"))showToast("节能模式下暂停沉浸背景");
};
field("auto-frame").onclick=()=>{
  if(!selected||busy||comparing||currentComparison)return;
  const data=sampleMediaImageData();
  if(!data)return showToast("请等待图片或视频首帧加载");
  let total=0,sx=0,sy=0;
  for(let y=1;y<35;y++)for(let x=1;x<35;x++){
    const i=4*(y*36+x);
    let edge=0;
    for(let c=i;c<i+3;c++)edge+=Math.abs(data[c-4]-data[c+4])+Math.abs(data[c-144]-data[c+144]);
    const weight=Math.min(700,edge)**2*Math.sin(x*Math.PI/35)*Math.sin(y*Math.PI/35);
    total+=weight;sx+=weight*x;sy+=weight*y;
  }
  if(!total)return showToast("画面缺少可识别的细节，请手动调整");
  const focal=n=>Math.round(Math.min(100,Math.max(0,50+(n/total-17.5)*5)));
  appearanceHistory.push(readAppearance());
  field("fit").value="cover";
  const subject=sx/total/35;
  const rail=viewport.querySelector(".sample-rail")?.getBoundingClientRect();
  const rect=viewport.getBoundingClientRect();
  const occupied=rail?.width && rect.width ? (rail.right-rect.left)/rect.width : .26;
  const target=Math.min(.72,Math.max(.5,(1+occupied)/2));
  const media=motion.hidden?wallpaper:motion;
  const ratio=motion.hidden?media.naturalWidth/media.naturalHeight:media.videoWidth/media.videoHeight;
  const excess=Math.max(1,ratio*viewport.clientHeight/viewport.clientWidth)*(Number(field("zoom").value)/100)-1;
  field("x").value=excess>.02?Math.round(100*Math.max(0,Math.min(1,(subject*(1+excess)-target)/excess))):focal(sx);
  const vertical=Math.max(1,viewport.clientWidth/(ratio*viewport.clientHeight))*(Number(field("zoom").value)/100)-1;
  field("y").value=vertical>.02?Math.round(100*Math.max(0,Math.min(1,((sy/total/35)*(1+vertical)-.46)/vertical))):focal(sy);
  refreshEditedPreview();
  clearTimeout(appearanceHistoryTimer);appearanceHistory.push(readAppearance());
  showToast("已按画面细节调整取景 · Ctrl+Z 可撤销");
};
function applyEnergyMode(){
  const eco=performanceEco || workbenchScene==="eco";
  document.body.classList.toggle("eco-mode",eco);
  if (eco) { inspection.cancelTrial(); releaseCard(); removeBlend(); }
  updateImmersive();
  syncStartupThumbVideos(activePage==="startup"&&!document.hidden&&!videoDialog.open);
  if(selected&&!videoDialog.open)refreshPreview();
}
studioUI=globalThis.createStudioUI({field,toast:showToast,refresh:next=>{
  if(workbenchScene===next)return;
  workbenchScene=next;
  applyEnergyMode();
}});
initialize().catch(() => { status.textContent = "工作台加载失败。"; });

function syncStudioColor(src) {
  const accentCss = (follow.checked && src && src === lastSwatchesSrc && sampledAccent) || document.body.style.getPropertyValue("--preview-accent") || "#eac0ed";
  studioUI?.color(follow.checked?accentCss:"#7153cf");
  if (document.body.style.getPropertyValue("--studio-color")===accentCss) return;
  document.body.style.setProperty("--studio-color", accentCss);
  const primaryPalette = resolvePrimaryButtonPalette(accentCss);
  document.body.style.setProperty("--primary-bg-1", primaryPalette.bg1);
  document.body.style.setProperty("--primary-bg-2", primaryPalette.bg2);
  document.body.style.setProperty("--primary-hover-1", primaryPalette.hover1);
  document.body.style.setProperty("--primary-hover-2", primaryPalette.hover2);
  document.body.style.setProperty("--primary-border", primaryPalette.border);
  document.body.style.setProperty("--primary-ink", primaryPalette.ink);
  document.body.style.setProperty("--primary-kbd-bg", primaryPalette.kbdBg);
  document.body.style.setProperty("--primary-kbd-border", primaryPalette.kbdBorder);
}

// A workbench-only preference, independent of the client's skin settings.
{
  const rail = field("rail-toggle");
  const nav = document.querySelectorAll(".workbench-tabs button, #sidebar-community, #launch, #compact-view, #maintenance-open");
  function setRail(small) {
    document.body.classList.toggle("rail-small", small);
    rail.setAttribute("aria-expanded", String(!small));
    rail.title = small ? "展开导航" : "收起导航";
    rail.setAttribute("aria-label", rail.title);
    for (const item of nav) {
      if (!item.title) item.title = item.textContent.trim();
      if (!item.hasAttribute("aria-label")) item.setAttribute("aria-label", item.title);
    }
  }
  const narrow = matchMedia("(max-width: 1060px)");
  let manualRail = false;
  try { manualRail = localStorage.getItem("studio.rail") === "small"; } catch {}
  function syncRail(){
    document.body.classList.remove("rail-expanded");
    setRail(narrow.matches || manualRail);
  }
  narrow.addEventListener("change",syncRail);
  syncRail();
  function closeFlyout(){
    if(document.body.classList.contains("rail-expanded"))syncRail();
  }
  field("rail-close").onclick=()=>{closeFlyout();rail.focus();};
  document.addEventListener("focusin",event=>{
    if(!event.target.closest(".app-sidebar,#rail-toggle"))closeFlyout();
  });
  document.addEventListener("pointerdown", event=>{
    if(!event.target.closest(".app-sidebar,#rail-toggle"))closeFlyout();
  },true);
  document.querySelector(".app-sidebar").addEventListener("click",event=>{
    if(event.target.closest("button") && !rail.contains(event.target))closeFlyout();
  });
  document.addEventListener("keydown",event=>{
    if(event.key==="Escape" && document.body.classList.contains("rail-expanded")){
      event.preventDefault();event.stopImmediatePropagation();closeFlyout();rail.focus();
    }
  },true);
  rail.onclick = () => {
    const small = !document.body.classList.contains("rail-small");
    setRail(small);
    if(narrow.matches){
      document.body.classList.toggle("rail-expanded",!small);
      if(!small) field("rail-close").focus();
      return;
    }
    manualRail = small;
    try { localStorage.setItem("studio.rail", small ? "small" : "full"); } catch {}
  };
  const toggle = document.getElementById("focus-preview");
  const controls = document.getElementById("appearance-controls");
  const panel = document.getElementById("panel-appearance");
  function showControls(open) {
    controls.hidden = !open;
    panel.classList.toggle("preview-wide", !open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.title = open ? "收起调色" : "展开调色";
    toggle.setAttribute("aria-label",toggle.title);
  }
  try { showControls(localStorage.getItem("studio.controls") !== "closed"); } catch { showControls(true); }
  toggle.addEventListener("click", () => {
    showControls(controls.hidden);
    try { localStorage.setItem("studio.controls", controls.hidden ? "closed" : "open"); } catch {}
    if (!controls.hidden && controls.getBoundingClientRect().top > innerHeight)
      controls.scrollIntoView({block:"start"});
  });
}

(async function setupSafety() {
  const notice=document.getElementById("safety-error");
  try {
    const mode=await window.themePreview.safety();
    if (!mode) return;
    if (mode.safeMode) {
      document.getElementById("safe-banner").hidden=false;
      document.getElementById("launch").disabled=true;
      document.getElementById("launch-label").textContent="安全模式";
    }
    for (const [id,key] of [["safe-next","next"],["clean-exit","cleanup"]]) {
      const box=document.getElementById(id);
      box.checked=Boolean(mode[key]);
      box.onchange=async()=>{
        box.disabled=true;
        try {
          const saved=await window.themePreview.safety(key,box.checked);
          box.checked=saved[key];
          notice.textContent="已保存";
        } catch {
          box.checked=!box.checked;
          notice.textContent="无法保存，请检查工作台数据目录。";
        } finally {box.disabled=false;}
      };
    }
  } catch {notice.textContent="无法读取启动保护设置。";}
})();

(async function performanceOptions(){
  const picker=field("perf-mode"),note=field("perf-note");
  async function update(value){
    const state=await window.themePreview.performanceMode(value);
    if(!state)return;
    picker.value=state.mode;
    const eco=state.eco ?? state.mode==="eco";
    if(!value && note.dataset.last===state.mode+eco)return;
    note.dataset.last=state.mode+eco;
    performanceEco=eco;
    applyEnergyMode();
    note.textContent=state.mode==="auto"?(eco?"自动节能中，电源和内存恢复后自动退出。":"自动模式 · 当前使用均衡效果。"):value?"已保存，完全退出并重开工作台后切换解码设置。":
      "工作台视频硬件解码"+(state.decode==="enabled"?"可用":"未启用或不可用")+"，不影响独立贴窗播放器。";
  }
  const refreshAuto=()=>{if(!document.hidden && picker.value==="auto")void update().catch(()=>{});};
  setInterval(refreshAuto,15000);
  document.addEventListener("visibilitychange",refreshAuto);
  picker.onchange=()=>update(picker.value).catch(()=>note.textContent="无法保存性能设置");
  await update().catch(()=>note.textContent="无法读取性能设置");
})();

(function monitorPreview(v){
  if(!v.getVideoPlaybackQuality)return;
  const meter=field("frame-meter");
  let timer,base,last,stamp;
  function stop(){clearInterval(timer);timer=null}
  function sample(){
    const q=v.getVideoPlaybackQuality(),now=performance.now();
    if(!base||q.totalVideoFrames<last.totalVideoFrames){base=last=q;stamp=now;return}
    const count=q.totalVideoFrames-base.totalVideoFrames;
    const dropped=q.droppedVideoFrames-base.droppedVideoFrames;
    const frames=q.totalVideoFrames-last.totalVideoFrames-q.droppedVideoFrames+last.droppedVideoFrames;
    if(now-stamp<250)return;
    meter.hidden=false;
    meter.textContent="预览 · "+Math.max(0,frames*1000/(now-stamp)).toFixed(1)+" FPS · 掉帧 "+dropped+" / "+count+
      (count>=60 && dropped/count>0.05?" · 建议尝试其他性能模式":"");
    last=q;stamp=now;
  }
  v.addEventListener("playing",()=>{
    stop();last=v.getVideoPlaybackQuality();base??=last;stamp=performance.now();
    timer=setInterval(sample,1000);
  });
  for(const event of ["pause","waiting","seeking","ended"])v.addEventListener(event,()=>{if(timer)sample();stop()});
  function reset(){stop();base=null;meter.hidden=true}
  v.addEventListener("emptied",reset);
  videoDialog.addEventListener("close",reset);
})(previewVideo);

(function setupArtPreview(){
  const art=field("hover-art");
  let timer;
  function hide(){
    clearTimeout(timer);art.hidden=true;art.removeAttribute("src");
  }
  document.addEventListener("pointerover",event=>{
    const card=event.target.closest("#panel-library button.theme");
    if(!card||card.contains(event.relatedTarget)||event.pointerType==="touch")return;
    const img=card.querySelector("img");
    if(!img||!img.src)return;
    hide();
    card.addEventListener("pointerleave",hide,{once:true});
    timer=setTimeout(()=>{
      if(!card.isConnected||!card.matches(":hover")||draggedKey||document.hidden||!img.naturalWidth)return;
      const rect=card.getBoundingClientRect();
      const room=Math.max(rect.left,innerWidth-rect.right)-28;
      const width=Math.min(440,room,innerHeight*0.78);
      if(width<200)return;
      const x=rect.left>innerWidth-rect.right?rect.left-width-12:rect.right+12;
      art.style.width=width+"px";art.style.left=x+"px";
      art.style.top=Math.max(12,Math.min(innerHeight-width*0.5625-14,rect.top+(rect.height-width*0.5625)/2))+"px";
      art.src=img.dataset.src||img.src;art.hidden=false;
    },360);
  });
  for(const type of ["scroll","pointerdown","keydown","visibilitychange","dragstart"])document.addEventListener(type,hide,true);
  window.addEventListener("blur",hide);window.addEventListener("resize",hide);
})();

field("measure-volume").addEventListener("click",async event=>{
  const button=event.currentTarget,note=field("measure-note"),volume=field("boot-overlay-volume");
  const source=()=>startupUrl || "../assets/"+(builtinStartupFiles[builtinStartup]||"startup-video.mp4");
  const url=source(),before=volume.value;
  if(button.disabled || busy)return;
  const video=document.createElement("video");
  let ctx,timeout;
  button.disabled=true;
  note.textContent="正在静音采样，约需 5 秒…";
  try{
    ctx=new AudioContext();
    const analyzer=ctx.createAnalyser(),silence=ctx.createGain();
    silence.gain.value=0;
    video.src=url;
    ctx.createMediaElementSource(video).connect(analyzer).connect(silence).connect(ctx.destination);
    const data=new Float32Array(analyzer.fftSize);
    const deadline=new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error("timeout")),12000)});
    await Promise.race([Promise.all([ctx.resume(),video.play()]),deadline]);
    let energy=0,count=0,peak=0;
    const start=performance.now();
    while(!video.ended && performance.now()-start<5500){
      await new Promise(resolve=>setTimeout(resolve,50));
      if(document.hidden || url!==source() || volume.value!==before || busy) {
        note.textContent="采样已取消，音量未改动。";return;
      }
      analyzer.getFloatTimeDomainData(data);
      let sum=0;
      for(const n of data){sum+=n*n;peak=Math.max(peak,Math.abs(n))}
      if(sum/data.length>1e-6){energy+=sum/data.length;count++}
    }
    if(count<4)throw Error("silent");
    const recommended=Math.max(1,Math.round(100*Math.min(1,.1/Math.sqrt(energy/count),.94/peak)));
    if(Number(before)===0){note.textContent="建议 "+recommended+"%，已保留静音。";return;}
    volume.value=String(recommended);
    volume.dispatchEvent(new Event("input"));
    volume.dispatchEvent(new Event("change"));
    note.textContent="按开头采样调至 "+recommended+"%，可手动微调。";
  }catch{note.textContent="未检测到可用音轨，保留原音量。"}
  finally{
    clearTimeout(timeout);video.pause();video.removeAttribute("src");video.load();
    if(ctx)void ctx.close().catch(()=>{});
    button.disabled=busy;
  }
});
