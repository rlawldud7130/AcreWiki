import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "../../audit.js";

const VIEWS_API = "./combos_api.php";

const IMG_BASE = {
  troops: "../../img/troops/",
  heroes: "../../img/heroes/",
  weapons: "../../img/weapons/",
  policies: "../../img/policy/",
};

const LABELS = {
  troops: "병종",
  heroes: "영웅",
  weapons: "무기",
  policies: "정책",
};

const DETAIL_PATHS = {
  troops: "../troops/troops_view.html",
  heroes: "../heroes/heroes_view.html",
  weapons: "../weapons/weapons_view.html",
  policies: "../policy/policy_view.html",
};

const detailBox = document.getElementById("detailBox");
const pageTitle = document.getElementById("pageTitle");
const editBtn = document.getElementById("editBtn");
const deleteBtn = document.getElementById("deleteBtn");
const viewCount = document.getElementById("comboViewCount");

let exclusiveWeaponsByTroopId = new Map();

function text(value, fallback = "") {
  const normalized = (value ?? "").toString().trim();
  return normalized || fallback;
}

function getId() {
  return new URLSearchParams(location.search).get("id") || "";
}

async function incrementViews(id) {
  const payload = new FormData();
  payload.append("action", "increment");
  payload.append("id", id);
  const response = await fetch(VIEWS_API, { method: "POST", body: payload, cache: "no-store" });
  const data = await response.json();
  if (!response.ok || data?.ok === false) throw new Error(data?.error || "조회수를 기록할 수 없습니다.");
  return Math.max(0, Number(data.views) || 0);
}

async function getUserRole(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? (snap.data().role || "") : "";
}

function canWriteRole(role) {
  return ["admin", "party_leader", "alliance_leader", "master"].includes(
    (role || "").toString().trim().toLowerCase(),
  );
}

function normalizeKey(value) {
  return text(value)
    .replace(/^manifest:/, "")
    .replace(/\.[^.]+$/, "")
    .replace(/\s+/g, "")
    .toLowerCase();
}

function normalizeFile(value) {
  try {
    return decodeURIComponent(text(value));
  } catch {
    return text(value);
  }
}

function assetSrc(kind, file) {
  return IMG_BASE[kind] + normalizeFile(file).split("/").map(encodeURIComponent).join("/");
}

function imageFile(item) {
  return text(item?.imageFile || item?.image || item?.img);
}

function toWeaponEntry(docId, data) {
  const file = imageFile(data);
  return {
    id: docId,
    key: "exclusive",
    title: text(data.title || data.name, "전용무기"),
    imageFile: file,
    imagePath: file ? IMG_BASE.weapons.replace("../../", "") + file : "",
    exclusive: true,
    exclusiveSourceId: docId,
  };
}

async function loadExclusiveWeaponsByTroop() {
  const snap = await getDocs(collection(db, "weapons_pages"));
  const map = new Map();

  snap.forEach((weaponDoc) => {
    const data = weaponDoc.data() || {};
    const file = imageFile(data);
    const isExclusive = data.weaponType === "exclusive" || file.startsWith("exclusive/");
    const troopId = text(data.exclusiveTroopId || data.exclusiveTroop?.id);
    if (!isExclusive || !troopId || map.has(troopId)) return;
    map.set(troopId, toWeaponEntry(weaponDoc.id, data));
  });

  exclusiveWeaponsByTroopId = map;
}

async function resolveTroopItems(items) {
  const hasMissingId = items.some((item) => !text(item.id) || text(item.id).startsWith("manifest:"));
  if (!hasMissingId) return items;

  try {
    const snap = await getDocs(collection(db, "troops_pages"));
    const troops = snap.docs.map((troopDoc) => ({ id: troopDoc.id, ...troopDoc.data() }));

    return items.map((item) => {
      const currentId = text(item.id);
      if (currentId && !currentId.startsWith("manifest:")) return item;

      const itemFile = normalizeKey(normalizeFile(item.imageFile || item.image || item.img || currentId));
      const itemTitle = normalizeKey(item.title || item.name || currentId);
      const matched = troops.find((troop) => {
        const troopFile = normalizeKey(normalizeFile(troop.imageFile || troop.image || troop.img));
        const troopTitle = normalizeKey(troop.title || troop.name);
        return (itemFile && itemFile === troopFile) || (itemTitle && itemTitle === troopTitle);
      });

      return matched ? { ...item, id: matched.id } : item;
    });
  } catch (error) {
    console.error(error);
    return items;
  }
}

function shouldUseTroopExclusiveWeapon(weapon) {
  return Boolean(
    weapon &&
    (weapon.exclusive || weapon.key === "exclusive" || weapon.id === "exclusive") &&
    !imageFile(weapon)
  );
}

function resolveFarmingWeaponForView(troop) {
  const weapon = troop?.weapon;
  if (!shouldUseTroopExclusiveWeapon(weapon)) return weapon;

  const exclusiveWeapon = exclusiveWeaponsByTroopId.get(text(troop.id));
  return exclusiveWeapon || weapon;
}

function resolveFarmingSetsForView(sets) {
  return sets.map((set) => ({
    ...set,
    squads: (Array.isArray(set.squads) ? set.squads : []).map((squad) => ({
      ...squad,
      troops: (Array.isArray(squad.troops) ? squad.troops : []).map((troop) => ({
        ...troop,
        weapon: resolveFarmingWeaponForView(troop),
      })),
    })),
  }));
}

function detailHref(kind, item) {
  const id = text(item.id);
  if (!id || id.startsWith("manifest:") || id.startsWith("dedicated:") || id === "exclusive") return "";
  return `${DETAIL_PATHS[kind]}?id=${encodeURIComponent(id)}`;
}

function renderSlot(kind, item) {
  const href = detailHref(kind, item);
  const slot = document.createElement(href ? "a" : "div");
  slot.className = "combo-slot" + (href ? " combo-slot-link" : "");

  if (href) {
    slot.href = href;
    slot.setAttribute("aria-label", `${text(item.title, LABELS[kind])} 상세 보기`);
  }

  const file = imageFile(item);
  if (file) {
    const img = document.createElement("img");
    img.alt = text(item.title, LABELS[kind]);
    img.src = assetSrc(kind, file);
    slot.appendChild(img);
  }

  const name = document.createElement("div");
  name.className = "combo-slot-name";
  name.textContent = text(item.title, LABELS[kind]);
  slot.appendChild(name);

  return slot;
}

function renderGroup(kind, items, description = "") {
  const group = document.createElement("section");
  group.className = `combo-detail-group combo-detail-group-${kind}`;

  const title = document.createElement("h3");
  title.className = "combo-section-title";
  title.textContent = LABELS[kind];
  group.appendChild(title);

  const row = document.createElement("div");
  row.className = `combo-slot-row combo-slot-row-${kind}`;
  items.forEach((item) => row.appendChild(renderSlot(kind, item)));
  group.appendChild(row);

  if (text(description)) {
    const desc = document.createElement("div");
    desc.className = "combo-view-desc combo-group-desc";
    desc.textContent = text(description);
    group.appendChild(desc);
  }

  return group;
}

function renderSummary(summaryText) {
  const summary = document.createElement("section");
  summary.className = "combo-detail-group combo-summary-group";

  const title = document.createElement("h3");
  title.className = "combo-section-title";
  title.textContent = "전체 설명";

  const body = document.createElement("div");
  body.className = "combo-view-desc combo-summary";
  body.textContent = summaryText;

  summary.append(title, body);
  return summary;
}

function renderCompactIcon(kind, item) {
  const file = imageFile(item);
  const href = detailHref(kind, item);
  const el = document.createElement(href ? "a" : "div");
  el.className = `combo-compact-icon combo-compact-icon-${kind}` + (href ? " combo-slot-link" : "");
  if (href) el.href = href;

  if (kind === "weapons" && (item?.exclusive || item?.key === "exclusive" || item?.id === "exclusive") && !file) {
    el.classList.add("combo-compact-icon-exclusive");
    el.title = "전용무기";
    return el;
  }

  if (file) {
    const img = document.createElement("img");
    img.alt = text(item.title, LABELS[kind]);
    img.src = assetSrc(kind, file);
    el.appendChild(img);
  }

  return el;
}

function renderFarmingSquadRows(squads) {
  const list = document.createElement("div");
  list.className = "combo-farming-view-list";

  squads.forEach((squad) => {
    const card = document.createElement("article");
    card.className = "combo-farming-view-card";

    const lineup = document.createElement("div");
    lineup.className = "combo-farming-lineup";

    if (squad.hero) {
      const heroUnit = document.createElement("div");
      heroUnit.className = "combo-farming-unit combo-farming-unit-hero";
      heroUnit.appendChild(renderCompactIcon("heroes", squad.hero));
      lineup.appendChild(heroUnit);
    }

    const troops = Array.isArray(squad.troops) ? squad.troops : [];
    troops.forEach((troop) => {
      const count = Math.max(0, Number(troop.count || 0));
      for (let i = 0; i < count; i += 1) {
        const unit = document.createElement("div");
        unit.className = "combo-farming-unit combo-farming-unit-troop";
        unit.appendChild(renderCompactIcon("troops", troop));

        if (troop.weapon) {
          const weapon = document.createElement("div");
          weapon.className = "combo-farming-unit-weapon";
          weapon.appendChild(renderCompactIcon("weapons", troop.weapon));
          unit.appendChild(weapon);
        }

        lineup.appendChild(unit);
      }
    });

    card.appendChild(lineup);
    list.appendChild(card);
  });

  return list;
}

function renderFarmingSets(sets) {
  const group = document.createElement("section");
  group.className = "combo-detail-group combo-farming-group";

  const title = document.createElement("h3");
  title.className = "combo-section-title";
  title.textContent = "파밍 조합";
  group.appendChild(title);

  sets.forEach((set, index) => {
    const setWrap = document.createElement("section");
    setWrap.className = "combo-farming-set";

    const setTitle = document.createElement("h4");
    setTitle.className = "combo-farming-set-title";
    setTitle.textContent = `파밍 세트 ${set.index || index + 1}`;
    setWrap.appendChild(setTitle);

    if (text(set.description)) {
      const description = document.createElement("div");
      description.className = "combo-view-desc combo-farming-set-description";
      description.textContent = text(set.description);
      setWrap.appendChild(description);
    }

    setWrap.appendChild(renderFarmingSquadRows(Array.isArray(set.squads) ? set.squads : []));
    group.appendChild(setWrap);
  });

  return group;
}

async function load() {
  const id = getId();
  if (!id) {
    detailBox.textContent = "id가 없습니다.";
    return;
  }

  await loadExclusiveWeaponsByTroop();

  const snap = await getDoc(doc(db, "combos_pages", id));
  if (!snap.exists()) {
    detailBox.textContent = "추천조합을 찾을 수 없습니다.";
    return;
  }

  const data = snap.data();
  try {
    const views = await incrementViews(id);
    if (viewCount) viewCount.textContent = `조회 ${views.toLocaleString("ko-KR")}`;
  } catch (error) {
    console.warn("combo view increment failed", error);
    if (viewCount) viewCount.textContent = "조회 0";
  }
  data.troops = await resolveTroopItems(Array.isArray(data.troops) ? data.troops : []);

  const troopNames = data.troops.map((item) => text(item.title)).filter(Boolean).join(" + ");
  pageTitle.textContent = troopNames || "추천조합";
  detailBox.innerHTML = "";

  ["troops", "heroes", "weapons", "policies"].forEach((kind) => {
    const items = Array.isArray(data[kind]) ? data[kind] : [];
    const description = data.descriptions?.[kind] || data[`${kind}Description`] || "";
    if (items.length) detailBox.appendChild(renderGroup(kind, items, description));
  });

  const farmingSets = Array.isArray(data.farmingSets) && data.farmingSets.length
    ? data.farmingSets
    : Array.isArray(data.farmingSquads) && data.farmingSquads.length
      ? [{ index: 1, squads: data.farmingSquads }]
      : [];

  const resolvedFarmingSets = resolveFarmingSetsForView(farmingSets);
  if (resolvedFarmingSets.length) {
    detailBox.appendChild(renderFarmingSets(resolvedFarmingSets));
  }

  if (text(data.summary)) {
    detailBox.appendChild(renderSummary(data.summary));
  }
}

load().catch((error) => {
  console.error(error);
  detailBox.textContent = "추천조합을 불러올 수 없습니다.";
});

onAuthStateChanged(auth, async (user) => {
  const id = getId();
  const role = user ? await getUserRole(user.uid) : "";
  const canWrite = canWriteRole(role);

  if (editBtn) {
    editBtn.style.display = canWrite ? "inline-flex" : "none";
    editBtn.onclick = canWrite ? () => {
      location.href = `./combos_add.html?id=${encodeURIComponent(id)}`;
    } : null;
  }

  if (deleteBtn) {
    deleteBtn.style.display = canWrite ? "inline-flex" : "none";
    deleteBtn.onclick = canWrite ? async () => {
      if (!confirm("이 빌드를 삭제할까요? 되돌릴 수 없습니다.")) return;
      await deleteDoc(doc(db, "combos_pages", id));
      await writeAuditLog(`추천조합 삭제: ${data.authorName || id} 빌드`, { type: "delete", collection: "combos_pages", docId: id });
      location.href = "./combos.html";
    } : null;
  }
});
