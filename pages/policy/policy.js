import {
  setupAddCard,
  watchOrderedCollection,
} from "../shared/list_page.js?v=20260611_hide_add_for_users";

const COL = "policy_pages";
const TIER_ORDER = ["S", "A", "B", "C", "D", "E"];
const IMG_BASE = "/img/policy/";

const listEl = document.getElementById("pageList");
const addCard = document.getElementById("addCard");

const addCardState = setupAddCard(addCard, "./policy_add.html");

function text(v, fallback = ""){
  const value = (v ?? "").toString().trim();
  return value || fallback;
}

function normalizeTier(item){
  const tier = text(item.tier || item.policyTier || item.grade, "E").toUpperCase();
  return TIER_ORDER.includes(tier) ? tier : "E";
}

function tierClass(tier){
  return tier === "E" ? "pill-none" : `pill-${tier.toLowerCase()}`;
}

function makeCard(item){
  const link = document.createElement("a");
  link.className = "card policy-card";
  link.href = `./policy_view.html?id=${encodeURIComponent(item.id)}`;
  link.title = text(item.title, "(제목 없음)");

  const file = text(item.image || item.imageFile || item.img);
  if (file) {
    const img = document.createElement("img");
    img.alt = link.title;
    img.src = IMG_BASE + encodeURIComponent(file);
    link.appendChild(img);
  }

  return link;
}

function groupItems(items){
  const groups = new Map();

  items.forEach((item) => {
    const tier = normalizeTier(item);
    const key = TIER_ORDER.includes(tier) ? tier : "E";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  });

  return groups;
}

function renderList(items){
  items = items.filter((item) => item.kind !== "guide");
  listEl.innerHTML = "";

  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "card";
    empty.textContent = "등록된 정책이 없습니다.";
    listEl.appendChild(empty);
    addCardState.setVisible();
    return;
  }

  const groups = groupItems(items);

  TIER_ORDER.forEach((tier) => {
    const groupItems = groups.get(tier) || [];
    groupItems.sort((a, b) => text(a.title).localeCompare(text(b.title), "ko"));

    const group = document.createElement("div");
    group.className = "troop-group is-tier policy-group";

    const head = document.createElement("div");
    head.className = "group-head";

    const pill = document.createElement("div");
    pill.className = `group-pill ${tierClass(tier)}`.trim();
    pill.textContent = tier;

    const grid = document.createElement("div");
    grid.className = "group-grid";
    groupItems.forEach((item) => grid.appendChild(makeCard(item)));

    head.appendChild(pill);
    group.appendChild(head);
    group.appendChild(grid);
    listEl.appendChild(group);
  });

  addCardState.setVisible();
}

watchOrderedCollection(COL, renderList, () => renderList([]));
