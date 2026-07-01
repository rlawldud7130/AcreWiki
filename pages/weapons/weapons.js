import {
  setupAddCard,
  watchOrderedCollection,
} from "../shared/list_page.js?v=20260611_hide_add_for_users";

const COL = "weapons_pages";

const listEl = document.getElementById("pageList");
const addCard = document.getElementById("addCard");

const addCardState = setupAddCard(addCard, "./weapons_add.html");
let unsub = null;
let lastItems = [];

function safeDecode(v){
  try { return decodeURIComponent(v); } catch { return v; }
}

function pickWeaponTitle(data) {
  return (data?.title || "").toString().trim();
}

function pickWeaponImageFile(data) {
  return safeDecode((data?.imageFile || data?.img || data?.image || "").toString().trim());
}

function weaponImageSrc(file) {
  return "/img/weapons/" + file.split("/").map((part) => encodeURIComponent(part)).join("/");
}

function isExclusiveWeapon(data) {
  const file = pickWeaponImageFile(data);
  return data?.weaponType === "exclusive" || file.startsWith("exclusive/");
}

function appendDivider(frag, label) {
  const divider = document.createElement("div");
  divider.className = "weapon-list-divider";
  divider.innerHTML = `<span>${label}</span>`;
  frag.appendChild(divider);
}

function appendWeaponCard(frag, it) {
  const a = document.createElement("a");
  a.className = "card weapon-card link";
  a.href = `./weapons_view.html?id=${encodeURIComponent(it.id)}`;

  const file = pickWeaponImageFile(it);
  const title = pickWeaponTitle(it);
  const name = title || "?? ??";

  const imgWrap = document.createElement("span");
  imgWrap.className = "weapon-card-art";

  const img = document.createElement("img");
  img.alt = name;

  if (!file) {
    img.style.display = "none";
  } else {
    img.src = weaponImageSrc(file);
    img.loading = "lazy";
    img.onerror = () => {
      img.style.display = "none";
    };
  }

  const label = document.createElement("span");
  label.className = "weapon-card-name";
  label.textContent = name;

  imgWrap.appendChild(img);
  a.appendChild(imgWrap);
  a.appendChild(label);
  frag.appendChild(a);
}

function renderList(items) {
  lastItems = items;
  listEl.innerHTML = "";

  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "card weapons-empty-card";
    empty.textContent = "??? ??? ????.";
    listEl.appendChild(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  const normalItems = items.filter((it) => !isExclusiveWeapon(it));
  const exclusiveItems = items.filter((it) => isExclusiveWeapon(it));

  appendDivider(frag, "일반 무기");
  normalItems.forEach((it) => appendWeaponCard(frag, it));

  appendDivider(frag, "전용 무기");
  exclusiveItems.forEach((it) => appendWeaponCard(frag, it));

  listEl.appendChild(frag);
  requestAnimationFrame(() => fillWeaponRow(items.length));
}

function fillWeaponRow(itemCount) {
  if (!listEl || itemCount <= 0) return;

  listEl.querySelectorAll(".weapon-card-placeholder").forEach((slot) => slot.remove());

  const styles = getComputedStyle(listEl);
  const gap = parseFloat(styles.columnGap || styles.gap) || 14;
  const contentWidth =
    listEl.clientWidth -
    (parseFloat(styles.paddingLeft) || 0) -
    (parseFloat(styles.paddingRight) || 0);
  const cardWidth = 70;
  const perRow = Math.max(1, Math.floor((contentWidth + gap) / (cardWidth + gap)));
  const remainder = itemCount % perRow;
  const fillCount = remainder === 0 ? 0 : perRow - remainder;

  for (let i = 0; i < fillCount; i++) {
    const slot = document.createElement("div");
    slot.className = "card weapon-card-placeholder";
    slot.setAttribute("aria-hidden", "true");
    listEl.appendChild(slot);
  }
}

function setAddVisible() {
  addCardState.setVisible();
}

function startWatchOnce() {
  if (unsub) return;

  unsub = watchOrderedCollection(COL, (items) => {
    renderList(items);
    setAddVisible();
  });
}

startWatchOnce();

window.addEventListener("resize", () => {
  fillWeaponRow(lastItems.length);
});
