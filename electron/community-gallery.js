"use strict";

if (window.parent !== window) {
  window.communityGallery = window.parent.communityGallery;
  document.body.classList.add("embedded");
}

const gallery = document.getElementById("gallery");
const notice=document.createElement("div");
notice.className="gallery-notice";notice.setAttribute("role","status");
document.body.append(notice);let noticeTimer;
const status = document.getElementById("status");
new MutationObserver(()=>{
  const msg=status.textContent.trim();
  if(!msg||/^(暂无|未找到|当前列表)/.test(msg))return;
  notice.textContent=msg;
  notice.dataset.tone=/失败|错误|无法/.test(msg)?"error":/暂时|离线|请先/.test(msg)?"warn":"success";
  notice.hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>notice.hidden=true,2600);
}).observe(status,{childList:true,characterData:true,subtree:true});
const refresh = document.getElementById("refresh");
const more = document.getElementById("more");
const search = document.getElementById("search");
const clearSearch = document.getElementById("clear-search");
const queryInput = document.getElementById("query");
const coverPreview = document.getElementById("cover-preview");
const coverAuthor = document.getElementById("cover-author");
const coverDownload = document.getElementById("cover-download");
const coverApply = document.getElementById("cover-apply");
const coverModalStatus = document.getElementById("cover-modal-status");
const coverPrev = document.getElementById("cover-prev");
const coverNext = document.getElementById("cover-next");
const coverCounter = document.getElementById("cover-counter");
const galleryFilterButtons = [...document.querySelectorAll("[data-gallery-filter]")];
let activeModalItemId = null;
let activeModalHandler = null;
let activeModalApplyHandler = null;
let activeModalIndex = -1;
let activeFilter = "all";
let galleryItems = [];
let offset = 0;
let query = "";
let loadSeq = 0;

const queueButton = id=>document.getElementById("queue-"+id);
const failedJobs = new Map();
const downloads=new DownloadQueue(({active,waiting,done,paused})=>{
  queueButton("pause").textContent=paused?"继续队列":"暂停队列";
  queueButton("clear").disabled=!waiting;
  queueButton("state").textContent="进行中 "+active+" · 等待 "+waiting+" · 已完成 "+done;
});
window.communityGallery.onProgress?.(({id,percent})=>downloads.jobs.get(id)?.progress("下载中 "+percent+"%"));
queueButton("pause").onclick=()=>downloads.pause(!downloads.paused);
queueButton("clear").onclick=()=>downloads.clear();
function syncPicks(){
  const rows=getVisibleGalleryItems().filter(x=>!x.isSaved()&&!downloads.jobs.has(x.id));
  const count=rows.filter(x=>x.pick.checked).length;
  queueButton("select").disabled=!rows.length;
  queueButton("select").textContent=rows.length&&count===rows.length?"取消全选":"全选可下载";
  queueButton("add").textContent=count?"下载选中（"+count+"）":"下载选中";
  queueButton("add").disabled=!count;
}
queueButton("select").onclick=()=>{
  const rows=getVisibleGalleryItems().filter(x=>!x.isSaved()&&!downloads.jobs.has(x.id));
  const select=rows.some(x=>!x.pick.checked);
  for(const row of rows)row.pick.checked=select;
  syncPicks();
};
gallery.addEventListener("change",syncPicks);
queueButton("add").onclick=()=>{
  const picks=getVisibleGalleryItems().filter(x=>x.pick.checked&&!x.isSaved());
  if(!picks.length) status.textContent="请先勾选需要下载的主题。";
  for(const row of picks) void row.download().finally(syncPicks);
  syncPicks();
};
queueButton("retry").onclick=()=>{
  for(const retry of [...failedJobs.values()]) void retry();
};
function getVisibleGalleryItems() {
  return galleryItems.filter((entry) => !entry.card.hidden);
}

function applyGalleryFilter() {
  let visibleCount = 0;
  for (const entry of galleryItems) {
    const isSaved = entry.isSaved();
    const show = activeFilter === "all"
      || (activeFilter === "saved" && isSaved)
      || (activeFilter === "unsaved" && !isSaved);
    entry.card.hidden = !show;
    if (show) visibleCount++;
  }
  if (galleryItems.length > 0 && visibleCount === 0) {
    status.textContent = activeFilter === "saved" ? "当前列表暂无已下载主题。" : "当前列表全部已下载。";
  } else if (visibleCount > 0 && (status.textContent === "当前列表暂无已下载主题。" || status.textContent === "当前列表全部已下载。")) {
    status.textContent = "";
  }
  syncPicks();
  syncModalNav();
}

for (const button of galleryFilterButtons) {
  button.addEventListener("click", () => {
    activeFilter = button.dataset.galleryFilter || "all";
    for (const item of galleryFilterButtons) item.setAttribute("aria-pressed", String(item === button));
    applyGalleryFilter();
  });
}

function syncClearSearchVisibility() {
  clearSearch.hidden = !queryInput.value && !query;
}

function syncModalNav() {
  const visible = getVisibleGalleryItems();
  const visibleIndex = visible.findIndex((entry) => entry.id === activeModalItemId);
  if (coverCounter) coverCounter.textContent = visible.length && visibleIndex >= 0 ? `${visibleIndex + 1} / ${visible.length}` : "";
  if (coverPrev) coverPrev.disabled = visibleIndex <= 0;
  if (coverNext) coverNext.disabled = visibleIndex < 0 || visibleIndex >= visible.length - 1;
}

function stepModal(delta) {
  const visible = getVisibleGalleryItems();
  if (!coverPreview.open || !visible.length) return;
  const currentPos = visible.findIndex((entry) => entry.id === activeModalItemId);
  const nextIndex = currentPos + delta;
  if (nextIndex < 0 || nextIndex >= visible.length) return;
  visible[nextIndex].open();
}

coverPrev?.addEventListener("click", () => stepModal(-1));
coverNext?.addEventListener("click", () => stepModal(1));
coverDownload?.addEventListener("click", () => {
  activeModalHandler?.();
});
coverApply?.addEventListener("click", () => {
  activeModalApplyHandler?.();
});
coverPreview.addEventListener("close", () => {
  activeModalItemId = null;
  activeModalHandler = null;
  activeModalApplyHandler = null;
  activeModalIndex = -1;
});
coverPreview.addEventListener("pointerdown", (event) => {
  if (event.target !== coverPreview) return;
  const rect = coverPreview.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
    coverPreview.close();
  }
});
document.addEventListener("keydown", (event) => {
  if (!coverPreview.open) return;
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    stepModal(-1);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    stepModal(1);
  }
});

function createCard(item) {
  const card = document.createElement("article");
  card.className = "gallery-card";
  const cover = document.createElement("button");
  cover.type = "button";
  cover.className = "cover is-loading";
  cover.disabled = true;
  cover.setAttribute("aria-label", "放大预览 " + item.name);
  const image = document.createElement("img");
  image.alt = item.name + "的壁纸预览";
  image.loading = "lazy";
  image.decoding = "async";
  const thumbBaseSrc = "https://api.dreamskin.cc/v1/themes/" + encodeURIComponent(item.id) + "/preview/thumbnail";
  const errorHint = document.createElement("span");
  errorHint.className = "cover-error-hint";
  errorHint.textContent = "预览图加载失败 · 点击重试";
  errorHint.hidden = true;
  image.addEventListener("load", () => {
    cover.classList.remove("is-loading", "is-error");
    cover.classList.add("is-ready");
    errorHint.hidden = true;
    cover.disabled = false;
  });
  image.addEventListener("error", () => {
    cover.classList.remove("is-loading", "is-ready");
    cover.classList.add("is-error");
    errorHint.hidden = false;
    cover.disabled = false;
  });
  if (item.local && /\.(mp4|webm)$/i.test(item.local)) {
    errorHint.textContent="本地视频 · 点击查看已下载";errorHint.hidden=false;cover.disabled=false;cover.classList.remove("is-loading");
  } else image.src = item.local && !/\.(mp4|webm)$/i.test(item.local) ? item.local : thumbBaseSrc;
  const pickLabel=document.createElement("label");
  const pick=document.createElement("input");
  pick.type="checkbox";
  pickLabel.className="queue-pick";
  pickLabel.append(pick,"加入批量下载");
  pickLabel.hidden=Boolean(item.saved);
  const savedBadge = document.createElement("span");
  savedBadge.className = "cover-saved-badge";
  savedBadge.textContent = "已下载";
  savedBadge.hidden = !item.saved;
  const mediaBadge = document.createElement("span");
  mediaBadge.className = "cover-media-badge";
  const formatPackageSize = (bytes) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
    return Math.max(1, Math.round(bytes / 1024)) + " KB";
  };
  const sizeText = formatPackageSize(item.packageBytes);
  const kindLabels = { video: "动态视频", gif: "动图 GIF", image: "静态壁纸" };
  const kindLabel = kindLabels[item.mediaKind] || "";
  if (kindLabel) {
    mediaBadge.dataset.kind = item.mediaKind;
    mediaBadge.textContent = kindLabel;
    if (sizeText) mediaBadge.title = kindLabel + " · " + sizeText;
  } else if (sizeText) {
    mediaBadge.dataset.kind = "size";
    mediaBadge.textContent = sizeText;
    mediaBadge.title = "主题包体积 " + sizeText;
  } else {
    mediaBadge.hidden = true;
  }
  cover.append(image, errorHint, savedBadge, mediaBadge);
  const details = document.createElement("div");
  details.className = "card-details";
  const name = document.createElement("h2");
  name.textContent = item.name;
  const author = document.createElement("p");
  author.textContent = item.author;
  author.hidden = !item.author;
  const actions = document.createElement("div");
  actions.className = "card-actions";
  const download = document.createElement("button");
  const applyBtn = document.createElement("button");
  applyBtn.className = "soft-accent";
  const cardStatus = document.createElement("p");
  cardStatus.className = "card-download-status";
  cardStatus.setAttribute("role", "status");
  let saved = item.saved;
  let missing = item.missing;
  const idleLabel = () => saved ? "查看已下载" : missing ? "文件缺失 · 重新下载" : "下载壁纸";
  const applyIdleLabel = () => saved ? "立即应用" : "下载并应用";
  let busy = false;
  const syncModalState = () => {
    if (!coverPreview.open || activeModalItemId !== item.id || !coverDownload || !coverModalStatus) return;
    coverDownload.textContent = download.textContent;
    coverDownload.disabled = download.disabled;
    if (coverApply) {
      coverApply.textContent = applyBtn.textContent;
      coverApply.disabled = applyBtn.disabled;
    }
    coverModalStatus.textContent = cardStatus.textContent;
  };
  const syncSaved = (nextSaved, nextMissing) => {
    saved = Boolean(nextSaved);
    pickLabel.hidden=saved;
    if(saved) pick.checked=false;
    missing = Boolean(nextMissing);
    savedBadge.hidden = !saved;
    if (!busy) {
      download.textContent = idleLabel();
      applyBtn.textContent = applyIdleLabel();
    }
    if (!saved && !missing && cardStatus.textContent === "已保存到「已下载皮肤」。") {
      cardStatus.textContent = "";
    }
    syncModalState();
  };
  const handleDownload = async () => {
    if (busy) return;
    busy = true;
    download.disabled = true;
    applyBtn.disabled = true;
    cardStatus.textContent = "";
    download.textContent = saved ? "正在打开…" : "正在下载…";
    syncModalState();
    try {
      if (saved) {
        if (!await window.communityGallery.preview(item.id)) {
          saved = false;
          missing = true;
          savedBadge.hidden = true;
          cardStatus.textContent = "本地文件缺失，可以重新下载。";
        } else if (coverPreview.open && activeModalItemId === item.id) {
          coverPreview.close();
        }
      } else {
        cardStatus.textContent="等待下载…";
        failedJobs.delete(item.id);
        const ok=await downloads.add(item.id,()=>window.communityGallery.download(item.id),msg=>{
          cardStatus.textContent=msg;syncModalState();
        });
        if (!ok) throw new Error("Download unavailable");
        pick.checked=false;
        pickLabel.hidden=true;
        applyGalleryFilter();
        saved = true;
        missing = false;
        savedBadge.hidden = false;
        status.textContent = "壁纸已保存。点击「查看已下载」可定位到本地卡片。";
        cardStatus.textContent = "已保存到「已下载皮肤」。";
      }
      download.textContent = idleLabel();
      applyBtn.textContent = applyIdleLabel();
    } catch (error) {
      if(error.message==="cancelled") {download.textContent=idleLabel();cardStatus.textContent="已取消";return;}
      if(!saved) failedJobs.set(item.id,handleDownload);
      download.textContent = saved ? "打开失败，点击重试" : "下载失败，点击重试";
      applyBtn.textContent = applyIdleLabel();
      cardStatus.textContent = saved ? "暂时无法定位本地皮肤。" : "暂时无法下载此主题。";
    } finally {
      queueButton("retry").hidden=!failedJobs.size;
      busy = false;
      download.disabled = false;
      applyBtn.disabled = false;
      syncModalState();
    }
  };
  const handleDownloadAndApply = async () => {
    if (busy) return;
    busy = true;
    download.disabled = true;
    applyBtn.disabled = true;
    cardStatus.textContent = "";
    applyBtn.textContent = saved ? "正在应用…" : "正在下载并应用…";
    syncModalState();
    try {
      const outcome = await window.communityGallery.downloadAndApply(item.id);
      if (!outcome?.ok) throw new Error("Download and apply unavailable");
      saved = true;
      missing = false;
      savedBadge.hidden = false;
      const resultText = {
        applied: "已下载并应用到 Codex。",
        saved: "已下载并保存，启动 Codex 后生效。",
        partial: "已保存并应用到部分 Codex 窗口。",
        failed: "壁纸已下载并保存，当前未能应用到客户端。"
      }[outcome.result] || "已下载并保存主题。";
      cardStatus.textContent = resultText;
      status.textContent = `「${outcome.name || item.name}」${resultText}`;
      download.textContent = idleLabel();
      applyBtn.textContent = applyIdleLabel();
    } catch {
      applyBtn.textContent = saved ? "应用失败，重试" : "下载并应用";
      cardStatus.textContent = "暂时无法下载或应用此主题。";
    } finally {
      busy = false;
      download.disabled = false;
      applyBtn.disabled = false;
      syncModalState();
    }
  };
  download.textContent = idleLabel();
  applyBtn.textContent = applyIdleLabel();
  download.addEventListener("click", handleDownload);
  applyBtn.addEventListener("click", handleDownloadAndApply);
  actions.append(applyBtn, download);
  const openModal = () => {
    document.getElementById("cover-title").textContent = item.name;
    if (coverAuthor) coverAuthor.textContent = item.author ? "作者：" + item.author : "";
    const largeImage = document.getElementById("cover-image");
    largeImage.alt = image.alt;
    if (largeImage.getAttribute("src") !== image.src) {
      largeImage.classList.add("is-swapping");
      largeImage.addEventListener("load", () => largeImage.classList.remove("is-swapping"), { once: true });
      largeImage.src = image.src;
      if (largeImage.complete) largeImage.classList.remove("is-swapping");
    }
    activeModalItemId = item.id;
    activeModalHandler = handleDownload;
    activeModalApplyHandler = handleDownloadAndApply;
    activeModalIndex = itemIndex;
    if (!coverPreview.open) coverPreview.showModal();
    syncModalState();
    syncModalNav();
  };
  const itemIndex = galleryItems.length;
  galleryItems.push({ id: item.id, pick, download:handleDownload, card, isSaved: () => saved, open: openModal, syncSaved });
  cover.addEventListener("click", () => {
    if(item.local && !image.hasAttribute("src")) { void handleDownload();return; }
    if (cover.classList.contains("is-error")) {
      cover.classList.remove("is-error");
      cover.classList.add("is-loading");
      errorHint.hidden = true;
      cover.disabled = true;
      image.src = `${thumbBaseSrc}?retry=${Date.now()}`;
      return;
    }
    openModal();
  });
  details.append(name, author, pickLabel, actions, cardStatus);
  card.append(cover, details);
  return card;
}

function createSkeletonCard(extraClass = "") {
  const card = document.createElement("article");
  card.className = extraClass
    ? "gallery-card gallery-card--skeleton " + extraClass
    : "gallery-card gallery-card--skeleton";
  card.setAttribute("aria-hidden", "true");
  const cover = document.createElement("div");
  cover.className = "skeleton-cover";
  const details = document.createElement("div");
  details.className = "card-details";
  const title = document.createElement("div");
  title.className = "skeleton-line skeleton-line--title";
  const author = document.createElement("div");
  author.className = "skeleton-line skeleton-line--author";
  const btn = document.createElement("div");
  btn.className = "skeleton-btn";
  details.append(title, author, btn);
  card.append(cover, details);
  return card;
}

function renderSkeletons(count = 8) {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i++) frag.append(createSkeletonCard());
  gallery.replaceChildren(frag);
}

function clearAppendSkeletons() {
  for (const el of gallery.querySelectorAll(".gallery-card--more-skeleton")) el.remove();
}

function appendSkeletons(count = 4) {
  clearAppendSkeletons();
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i++) frag.append(createSkeletonCard("gallery-card--more-skeleton"));
  gallery.append(frag);
}

const pageCache=new Map();
async function loadPage(reset, nextQuery = query) {
  if (!reset && more.disabled) return;
  const seq = ++loadSeq;
  more.disabled = true;
  if (reset) {
    query = nextQuery;
    offset = 0;
    more.hidden = true;
    galleryItems = [];
    syncClearSearchVisibility();
    renderSkeletons(8);
  } else {
    appendSkeletons(4);
  }
  status.textContent = query ? "正在搜索…" : "正在加载社区主题…";
  try {
    const key=JSON.stringify([offset,query]);
    const cached=pageCache.get(key);
    const page=cached && Date.now()-cached.time<45000 ? structuredClone(cached.data) : await window.communityGallery.list(offset, query);
    if (seq !== loadSeq) return;
    if (!page) throw new Error("Catalog unavailable");
    if(!page.offline && (!cached || Date.now()-cached.time>=45000)){
      pageCache.set(key,{time:Date.now(),data:structuredClone(page)});
      if(pageCache.size>8)pageCache.delete(pageCache.keys().next().value);
    }
    status.textContent="";
    if(page.offline) status.textContent="社区暂时不可用，显示本机已下载主题。";
    clearAppendSkeletons();
    const cards = page.items.map(createCard);
    if (reset) gallery.replaceChildren(...cards);
    else gallery.append(...cards);
    offset = page.next;
    more.hidden = !page.more;
    applyGalleryFilter();
    if (!galleryItems.length) {
      status.textContent = query ? "未找到匹配的皮肤。" : "暂无可显示的主题。";
    }
  } catch {
    if (seq !== loadSeq) return;
    clearAppendSkeletons();
    if (reset) {
      const box = document.createElement("div");
      box.className = "gallery-error-box";
      const msg = document.createElement("span");
      msg.textContent = "无法加载社区目录，请检查网络后重试。";
      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "soft-accent";
      retryBtn.textContent = "重新加载";
      retryBtn.addEventListener("click", () => void loadPage(true));
      box.append(msg, retryBtn);
      gallery.replaceChildren(box);
    }
    status.textContent = "无法加载社区目录，请刷新重试。";
  } finally {
    if (seq === loadSeq) {
      more.disabled = false;
    }
  }
}

window.communityGallery.onSyncSaved?.((payload) => {
  const savedSet = new Set(payload?.saved || []);
  const missingSet = new Set(payload?.missing || []);
  for (const entry of galleryItems) {
    entry.syncSaved(savedSet.has(entry.id), missingSet.has(entry.id));
  }
  applyGalleryFilter();
});

refresh.addEventListener("click", () => {pageCache.clear();void loadPage(true);});
more.addEventListener("click", () => loadPage(false));
document.getElementById("search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  void loadPage(true, queryInput.value.trim());
});
queryInput.addEventListener("input", syncClearSearchVisibility);
queryInput.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || (!queryInput.value && !query)) return;
  event.preventDefault();
  queryInput.value = "";
  syncClearSearchVisibility();
  if (query) void loadPage(true, "");
});
clearSearch.addEventListener("click", () => {
  queryInput.value = "";
  syncClearSearchVisibility();
  void loadPage(true, "");
  queryInput.focus();
});
document.getElementById("site").addEventListener("click", () => {
  window.communityGallery.site().catch(() => { status.textContent = "无法打开社区网页。"; });
});
const backToTop = document.getElementById("back-to-top");
if (backToTop) {
  const syncBackToTop = () => backToTop.classList.toggle("is-visible", window.scrollY > 360);
  window.addEventListener("scroll", syncBackToTop, { passive: true });
  backToTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
  syncBackToTop();
}
void loadPage(true);
