import {
  setupAddCard,
} from "../shared/list_page.js?v=20260613_hide_add_for_users";
import { db } from "../../firebase.js";
import {
  collection,
  onSnapshot,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { normalizeTroopImageFile, normalizeTroopTitle } from "./troop_image_map.js?v=20260608_troop_image_map_restore";

const COLLECTION = "troops_pages";
const TROOP_MANIFEST_URL = "../../img/troops/manifest.json";
const LAYOUT_MODE_KEY = "troop_layout_mode";
const TIER_ORDER = ["S", "A", "B", "C", "D", "EX"];
const TIER_MODES = ["tier", "talent"];
const DIFFICULTY_ORDER = ["easy", "mid", "hard", "unused"];
const DIFFICULTY_LABELS = {
  easy: "쉬움",
  mid: "중간",
  hard: "어려움",
  unused: "쓰지 마세요",
  "-": "-",
};

const listEl = document.getElementById("pageList");
const addCard = document.getElementById("addCard");
let sortBtns = document.querySelectorAll(".sort-btn");

let cachedItems = [];
let mode = localStorage.getItem(LAYOUT_MODE_KEY) || "tier";
let tierModeHelp = null;

const addCardState = setupAddCard(addCard, "./troops_add.html");

function normalizeSortbar() {
  const sortbar = document.querySelector(".troop-sortbar");
  if (!sortbar) return;

  const labels = {
    tier: "재능없음",
    talent: "재능있음",
    difficulty: "전투 난이도",
    farm: "파밍 난이도",
  };

  if (!sortbar.querySelector('[data-mode="talent"]')) {
    const talentButton = document.createElement("button");
    talentButton.className = "sort-btn";
    talentButton.type = "button";
    talentButton.dataset.mode = "talent";
    sortbar.insertBefore(talentButton, sortbar.querySelector('[data-mode="difficulty"]'));
  }

  Object.entries(labels).forEach(([key, label]) => {
    const button = sortbar.querySelector(`[data-mode="${key}"]`);
    if (button) {
      button.type = "button";
      button.textContent = label;
    }
  });

  sortBtns = document.querySelectorAll(".sort-btn");

  if (!tierModeHelp) {
    tierModeHelp = document.createElement("div");
    tierModeHelp.className = "troop-tier-mode-help";
    sortbar.insertAdjacentElement("afterend", tierModeHelp);
  }
}

function updateTierModeHelp() {
  if (!tierModeHelp) return;
  const messages = {
    tier: "영웅 고급재능이 없을 때 기준 티어표입니다.",
    talent: "영웅 운초 원하는 재능 기준 티어표입니다.",
  };
  tierModeHelp.textContent = messages[mode] || "";
  tierModeHelp.hidden = !messages[mode];
}

function normalizeTier(value) {
  const tier = (value || "").toString().trim().toUpperCase();
  if (tier === "E") return "EX";
  return tier || "-";
}

function normalizeDifficulty(value) {
  const difficulty = (value || "").toString().trim().toLowerCase();
  return DIFFICULTY_ORDER.includes(difficulty) ? difficulty : "-";
}

function getGroupKey(item) {
  if (mode === "difficulty") return normalizeDifficulty(item.difficulty || item.battleDifficulty);
  if (mode === "farm") return normalizeDifficulty(item.farmDifficulty);
  if (mode === "talent") return normalizeTier(item.talentTier || item.tier || item.troopTier || item.grade || item.rank);
  return normalizeTier(item.tier || item.troopTier || item.grade || item.rank);
}

function getGroupOrder() {
  if (TIER_MODES.includes(mode)) return TIER_ORDER;
  if (mode === "farm") return DIFFICULTY_ORDER.filter((key) => key !== "unused");
  return DIFFICULTY_ORDER;
}

function getPillClass(key) {
  if (TIER_MODES.includes(mode)) {
    return key === "-" ? "pill-none" : `pill-${key.toLowerCase()}`;
  }

  if (key === "easy") return "pill-easy";
  if (key === "mid") return "pill-mid";
  if (key === "hard") return "pill-hard";
  if (key === "unused") return "pill-none";
  return "pill-none";
}

function getPillLabel(key) {
  return TIER_MODES.includes(mode) ? key : DIFFICULTY_LABELS[key] || "-";
}

function isVerticalDifficultyLabel(label) {
  return !TIER_MODES.includes(mode) && Array.from((label || "").replace(/\s+/g, "")).length >= 3;
}

function verticalDifficultyLabel(label) {
  return Array.from((label || "").replace(/\s+/g, "")).join("\n");
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function makeCard(item) {
  const isFallback = (item.id || "").toString().startsWith("manifest:");
  const link = document.createElement("a");
  link.className = "card";
  if (item.op === true || item.isOp === true) link.classList.add("troop-card-op");
  if (item.newbieRecommended === true || item.newbie === true) link.classList.add("troop-card-newbie");
  link.href = isFallback
    ? `./troops_add.html?image=${encodeURIComponent(item.imageFile || "")}`
    : `./troops_view.html?id=${encodeURIComponent(item.id)}`;
  link.style.textDecoration = "none";
  link.style.color = "inherit";
  link.title = normalizeTroopTitle(item.title?.trim() ? item.title : "");

  const raw = normalizeTroopImageFile((item.imageFile ?? "").toString().trim());
  const file = raw ? safeDecode(raw) : "";

  if (file) {
    const img = document.createElement("img");
    img.alt = link.title;
    img.src = `/img/troops/${encodeURIComponent(file)}`;
    link.appendChild(img);
  }

  if (item.op === true || item.isOp === true) {
    const badge = document.createElement("span");
    badge.className = "troop-card-badge troop-card-badge-op";
    badge.textContent = "OP";
    link.appendChild(badge);
  }

  if (item.newbieRecommended === true || item.newbie === true) {
    const badge = document.createElement("span");
    badge.className = "troop-card-badge troop-card-badge-newbie";
    badge.textContent = "뉴비추천";
    link.appendChild(badge);
  }

  return link;
}

function fileToTitle(file) {
  return normalizeTroopTitle((file || "").toString().replace(/\.[^.]+$/, ""));
}

async function loadFallbackTroops() {
  try {
    const res = await fetch(TROOP_MANIFEST_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`manifest load failed: ${res.status}`);
    const data = await res.json();
    const files = Array.isArray(data.files) ? data.files : [];
    return files.map((file) => ({
      id: `manifest:${file}`,
      title: fileToTitle(file),
      imageFile: file,
      tier: "-",
    }));
  } catch (error) {
    console.error(error);
    return [];
  }
}

function groupItems(items) {
  const groups = new Map();

  items.forEach((item) => {
    const key = getGroupKey(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  });

  return groups;
}

function renderGrouped(items) {
  if (!listEl) return;

  listEl.innerHTML = "";
  const groups = groupItems(items);

  getGroupOrder().forEach((key) => {
    const groupItems = groups.get(key) || [];
    groupItems.sort((a, b) => (a.title || "").localeCompare(b.title || "", "ko"));

    const group = document.createElement("div");
    group.className = "troop-group is-tier";
    group.dataset.mode = mode;
    group.dataset.groupKey = key;

    const head = document.createElement("div");
    head.className = "group-head";

    const pill = document.createElement("div");
    pill.className = `group-pill ${getPillClass(key)}`.trim();
    const pillLabel = getPillLabel(key);
    if (isVerticalDifficultyLabel(pillLabel)) {
      pill.classList.add("is-vertical-label");
      pill.textContent = verticalDifficultyLabel(pillLabel);
    } else {
      pill.textContent = pillLabel;
    }

    const grid = document.createElement("div");
    grid.className = "group-grid";
    groupItems.forEach((item) => grid.appendChild(makeCard(item)));

    head.appendChild(pill);
    group.appendChild(head);
    group.appendChild(grid);
    listEl.appendChild(group);
  });

  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "card";
    empty.textContent = "등록된 병종이 없습니다.";
    listEl.appendChild(empty);
  }
}

function setMode(nextMode) {
  if (nextMode === "battle") nextMode = "difficulty";
  mode = ["tier", "talent", "difficulty", "farm"].includes(nextMode) ? nextMode : "tier";
  localStorage.setItem(LAYOUT_MODE_KEY, mode);

  sortBtns.forEach((button) => {
    const active = button.dataset.mode === mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  });
  updateTierModeHelp();
  renderGrouped(cachedItems);
}

normalizeSortbar();

sortBtns.forEach((button) => {
  button.addEventListener("click", () => setMode(button.dataset.mode));
});
setMode(mode);

onSnapshot(collection(db, COLLECTION), async (snap) => {
  const items = snap.docs.map((item) => ({ id: item.id, ...item.data() }));
  cachedItems = items.length ? items : await loadFallbackTroops();
  renderGrouped(cachedItems);
  addCardState.setVisible();
}, async (error) => {
  console.error(error);
  cachedItems = await loadFallbackTroops();
  renderGrouped(cachedItems);
});

setMode(mode);
