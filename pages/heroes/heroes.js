import {
  setupAddCard,
  watchOrderedCollection,
} from "../shared/list_page.js?v=20260611_hide_add_for_users";

const COLLECTION = "heroes_pages";
const TIER_ORDER = ["S", "A", "B", "C", "D", "E"];
const HERO_IMG_BASE = "../../img/heroes/";
const LAYOUT_MODE_KEY = "hero_tier_mode";

const listEl = document.getElementById("pageList");
const addCard = document.getElementById("addCard");
let mode = localStorage.getItem(LAYOUT_MODE_KEY) || "base";
let tierModeHelp = null;

if (!listEl) throw new Error("Missing required DOM: #pageList");

const addCardState = setupAddCard(addCard, "./heroes_add.html");

function text(v, fallback = "") {
  const value = (v ?? "").toString().trim();
  return value || fallback;
}

function normalizeTier(item) {
  const tier = text(item.tier || item.heroTier || item.grade, "E").toUpperCase();
  return TIER_ORDER.includes(tier) ? tier : "E";
}

function normalizeFinalTier(item) {
  const tier = text(item.finalTier || item.endTier || item.talentTier || item.tier || item.heroTier || item.grade, "E").toUpperCase();
  return TIER_ORDER.includes(tier) ? tier : "E";
}

function getGroupTier(item) {
  return mode === "final" ? normalizeFinalTier(item) : normalizeTier(item);
}

function tierClass(tier) {
  return `pill-${tier.toLowerCase()}`;
}

function ensureTierModeBar() {
  const shell = document.querySelector(".heroes-list-shell");
  const grid = document.getElementById("pageGrid");
  if (!shell || !grid || document.querySelector(".hero-tier-sortbar")) return;

  const bar = document.createElement("div");
  bar.className = "hero-tier-sortbar";
  bar.innerHTML = `
    <button type="button" class="hero-tier-mode-btn" data-mode="base">명함</button>
    <button type="button" class="hero-tier-mode-btn" data-mode="final">종결</button>
  `;
  bar.innerHTML = `
    <button type="button" class="hero-tier-mode-btn" data-mode="base">\uBA85\uD568</button>
    <button type="button" class="hero-tier-mode-btn" data-mode="final">\uC885\uACB0</button>
  `;
  shell.insertBefore(bar, grid);

  tierModeHelp = document.createElement("div");
  tierModeHelp.className = "hero-tier-mode-help";
  shell.insertBefore(tierModeHelp, grid);

  bar.querySelectorAll(".hero-tier-mode-btn").forEach((button) => {
    button.addEventListener("click", () => setMode(button.dataset.mode));
  });
}

function syncTierModeBar() {
  document.querySelectorAll(".hero-tier-mode-btn").forEach((button) => {
    const active = button.dataset.mode === mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  });

  if (!tierModeHelp) tierModeHelp = document.querySelector(".hero-tier-mode-help");
  if (tierModeHelp) {
    tierModeHelp.textContent = mode === "final"
      ? "운초 원하는 재능 기준 티어표입니다."
      : "고급재능이 없을 때 기준 티어표입니다.";
  }
}

function pickHeroImageFile(data) {
  return text(data?.imageFile || data?.img || data?.image);
}

function pickHeroTitle(data) {
  return text(data?.title);
}

function renderEmpty() {
  listEl.innerHTML = "";
  const div = document.createElement("div");
  div.className = "card heroes-empty-card";
  div.textContent = "등록된 영웅이 없습니다.";
  listEl.appendChild(div);
}

function makeCard(item) {
  const link = document.createElement("a");
  link.className = "card link";
  if (item.op === true || item.isOp === true) link.classList.add("hero-card-op");
  link.href = `./heroes_view.html?id=${encodeURIComponent(item.id)}`;

  const file = pickHeroImageFile(item);
  const name = pickHeroTitle(item) || "이름 없음";
  const tier = normalizeTier(item);

  const imgWrap = document.createElement("span");
  imgWrap.className = "hero-card-art";

  const img = document.createElement("img");
  img.alt = name;

  if (!file) {
    img.style.display = "none";
  } else {
    img.loading = "lazy";
    img.src = HERO_IMG_BASE + encodeURIComponent(file);
    img.onerror = () => {
      img.style.display = "none";
    };
  }

  const label = document.createElement("span");
  label.className = "hero-card-name";
  label.textContent = name;

  imgWrap.appendChild(img);
  link.appendChild(imgWrap);
  link.appendChild(label);

  if (item.op === true || item.isOp === true) {
    const badge = document.createElement("span");
    badge.className = "hero-card-badge hero-card-badge-op";
    badge.textContent = "OP";
    link.appendChild(badge);
  }

  return link;
}

function groupItems(items) {
  const groups = new Map();

  items.forEach((item) => {
    const tier = getGroupTier(item);
    if (!groups.has(tier)) groups.set(tier, []);
    groups.get(tier).push(item);
  });

  return groups;
}

function renderList(items) {
  window.__heroItems = items;
  listEl.innerHTML = "";

  if (!items.length) {
    renderEmpty();
    addCardState.setVisible();
    return;
  }

  const groups = groupItems(items);

  TIER_ORDER.forEach((tier) => {
    const groupItems = groups.get(tier) || [];
    groupItems.sort((a, b) => text(a.title).localeCompare(text(b.title), "ko"));

    const group = document.createElement("div");
    group.className = "hero-tier-group";

    const head = document.createElement("div");
    head.className = "hero-tier-head";

    const pill = document.createElement("div");
    pill.className = `hero-tier-pill ${tierClass(tier)}`;
    pill.textContent = tier;

    const grid = document.createElement("div");
    grid.className = "hero-tier-grid";
    groupItems.forEach((item) => grid.appendChild(makeCard(item)));

    head.appendChild(pill);
    group.appendChild(head);
    group.appendChild(grid);
    listEl.appendChild(group);
  });

  addCardState.setVisible();
}

function setMode(nextMode) {
  mode = nextMode === "final" ? "final" : "base";
  localStorage.setItem(LAYOUT_MODE_KEY, mode);
  syncTierModeBar();
  if (window.__heroItems) renderList(window.__heroItems);
}

ensureTierModeBar();
syncTierModeBar();

watchOrderedCollection(COLLECTION, renderList, () => {
  renderEmpty();
  addCardState.setVisible();
});
