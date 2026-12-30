"use strict";

const el = (id) => document.getElementById(id);
const box = el("picker-grid");
const note = el("picker-note");
const queryInput = el("query");

let rows = [];
let visible = [];
let busy = false;
let selectedIndex = 0;

function estimateColumns() {
  const first = box.firstElementChild;
  if (!first) return 1;
  const top0 = first.offsetTop;
  let cols = 0;
  for (const child of box.children) {
    if (child.offsetTop !== top0) break;
    cols++;
  }
  return Math.max(1, cols);
}

function updateSelectedHighlight(scrollIntoView = false) {
  const buttons = [...box.querySelectorAll("button[data-idx]")];
  if (!buttons.length) {
    selectedIndex = -1;
    return;
  }
  selectedIndex = Math.max(0, Math.min(buttons.length - 1, selectedIndex));
  buttons.forEach((btn, idx) => {
    const active = idx === selectedIndex;
    btn.dataset.selected = active ? "true" : "false";
    btn.setAttribute("aria-selected", String(active));
    if (active && scrollIntoView) {
      btn.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  });
}

async function apply(item) {
  if (busy) return;
  busy = true;
  note.textContent = "正在应用…";
  const result = await picker.invoke(item ? (item.saved ? "saved" : "builtin") : "off", item?.id).catch(() => null);
  if (result === "applied" || result === "saved") {
    window.close();
    return;
  }
  note.textContent = result === "partial"
    ? "部分窗口未完成换肤，请在工作台重试。"
    : "未能完成换肤，请在工作台检查连接或素材。";
  busy = false;
}

function paint() {
  const onlyFav = el("fav").getAttribute("aria-pressed") === "true";
  const q = String(queryInput.value || "").trim().toLocaleLowerCase();
  visible = rows.filter((r) => (!onlyFav || r.favorite) && (!q || String(r.label || "").toLocaleLowerCase().includes(q)));

  box.replaceChildren();
  visible.forEach((item, idx) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.idx = String(idx);
    b.setAttribute("role", "option");
    if (item.current) b.dataset.current = "true";

    const img = document.createElement(item.src ? "img" : "i");
    if (item.src) {
      img.loading = "lazy";
      img.alt = "";
      img.src = item.src;
    }
    b.title = item.label;
    b.append(img);

    if (item.current) {
      const badge = document.createElement("span");
      badge.className = "card-badge";
      badge.dataset.kind = "current";
      badge.textContent = "使用中";
      b.append(badge);
    } else if (item.favorite) {
      const badge = document.createElement("span");
      badge.className = "card-badge";
      badge.dataset.kind = "favorite";
      badge.textContent = "★ 收藏";
      b.append(badge);
    }

    b.append(document.createTextNode(item.label));
    b.addEventListener("mouseenter", () => {
      selectedIndex = idx;
      updateSelectedHighlight(false);
    });
    b.onclick = () => apply(item);
    box.append(b);
  });

  const currentIdx = visible.findIndex((item) => item.current);
  selectedIndex = currentIdx >= 0 ? currentIdx : 0;
  updateSelectedHighlight(false);

  if (!visible.length) {
    note.textContent = q
      ? `没有匹配「${queryInput.value.trim()}」的皮肤，按 Esc 清空搜索。`
      : "暂无收藏，请先在工作台点亮星标。";
  } else {
    note.textContent = `共 ${visible.length} 款皮肤 · 方向键选肤，Enter 立即应用，Esc 关闭`;
  }
  el("random").disabled = !visible.length;
}

el("close").onclick = () => window.close();
el("random").onclick = () => {
  const pool = visible.filter((t) => !t.current);
  if (pool.length) apply(pool[Math.floor(Math.random() * pool.length)]);
  else note.textContent = "没有其他可选皮肤。";
};
el("off").onclick = () => apply(null);
el("fav").onclick = () => {
  el("fav").setAttribute("aria-pressed", String(el("fav").getAttribute("aria-pressed") !== "true"));
  paint();
};
queryInput.addEventListener("input", paint);

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (queryInput.value) {
      e.preventDefault();
      queryInput.value = "";
      paint();
      queryInput.focus();
      return;
    }
    window.close();
    return;
  }
  if (!visible.length) return;
  const cols = estimateColumns();
  if (e.key === "ArrowRight") {
    e.preventDefault();
    selectedIndex = Math.min(visible.length - 1, selectedIndex + 1);
    updateSelectedHighlight(true);
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    selectedIndex = Math.max(0, selectedIndex - 1);
    updateSelectedHighlight(true);
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    selectedIndex = Math.min(visible.length - 1, selectedIndex + cols);
    updateSelectedHighlight(true);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    selectedIndex = Math.max(0, selectedIndex - cols);
    updateSelectedHighlight(true);
  } else if (e.key === "Enter" && !e.target.closest("header button")) {
    e.preventDefault();
    const target = visible[selectedIndex];
    if (target) void apply(target);
  }
});

picker.invoke("list").then((items) => {
  if (!Array.isArray(items)) throw Error();
  let legacyStars = [];
  try { legacyStars = JSON.parse(localStorage.getItem("studio.builtinStars") || "[]"); } catch {}
  rows = items
    .map((item) => ({
      ...item,
      favorite: item.favorite !== undefined
        ? Boolean(item.favorite)
        : (item.saved ? true : (Array.isArray(legacyStars) && legacyStars.includes(item.id)))
    }))
    .sort((a, b) => Number(Boolean(b.current)) - Number(Boolean(a.current)) || Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)));
  paint();
  queryInput.focus();
}).catch(() => {
  note.textContent = "无法加载，请重新打开面板。";
});
