import {
  setupAddCard,
  watchOrderedCollection,
} from "../shared/list_page.js?v=20260611_hide_add_for_users";

const COL = "combos_pages";
const TROOP_IMG_BASE = "../../img/troops/";
const VIEWS_API = "./combos_api.php";

const listEl = document.getElementById("comboList");
const emptyText = document.getElementById("emptyText");
const addCard = document.getElementById("addCard");

setupAddCard(addCard, "./combos_add.html");

function text(value, fallback = ""){
  const normalized = (value ?? "").toString().trim();
  return normalized || fallback;
}

function getTroops(item){
  return Array.isArray(item.troops) ? item.troops.slice(0, 2) : [];
}

function renderTroop(troop){
  const card = document.createElement("div");
  card.className = "combo-troop-chip";

  const file = text(troop.imageFile || troop.image || troop.img);
  if (file) {
    const img = document.createElement("img");
    img.alt = text(troop.title, "병종");
    img.src = TROOP_IMG_BASE + encodeURIComponent(file);
    card.appendChild(img);
  }

  const name = document.createElement("span");
  name.textContent = text(troop.title, "병종");
  card.appendChild(name);

  return card;
}

async function loadViewCounts(){
  try {
    const response = await fetch(`${VIEWS_API}?action=list&v=${Date.now()}`, { cache: "no-store" });
    const data = await response.json();
    return response.ok && data?.ok && data.views && typeof data.views === "object" ? data.views : {};
  } catch (error) {
    console.warn("combo view counts load failed", error);
    return {};
  }
}

async function renderList(items){
  const viewCounts = await loadViewCounts();
  listEl.innerHTML = "";
  emptyText.style.display = items.length ? "none" : "";

  items.forEach((item) => {
    const link = document.createElement("a");
    link.className = "combo-card";
    link.href = `./combos_view.html?id=${encodeURIComponent(item.id)}`;

    const troopRow = document.createElement("div");
    troopRow.className = "combo-card-troops";
    getTroops(item).forEach((troop) => troopRow.appendChild(renderTroop(troop)));

    const author = document.createElement("div");
    author.className = "combo-card-author";
    const views = Math.max(0, Number(viewCounts[item.id]) || 0).toLocaleString("ko-KR");

    const authorName = document.createElement("span");
    authorName.className = "combo-card-author-name";
    authorName.textContent = `${text(item.authorName, "-")} 빌드`;

    const viewCount = document.createElement("span");
    viewCount.className = "combo-card-views";
    viewCount.textContent = `조회 ${views}`;

    author.append(authorName, viewCount);

    link.appendChild(troopRow);
    link.appendChild(author);
    listEl.appendChild(link);
  });
}

watchOrderedCollection(COL, renderList, () => {
  listEl.innerHTML = "";
  emptyText.style.display = "";
});
