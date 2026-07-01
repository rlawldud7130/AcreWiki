import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  updateDoc,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "../../audit.js";

const COLLECTIONS = {
  troops: "troops_pages",
  heroes: "heroes_pages",
  weapons: "weapons_pages",
  policies: "policy_pages",
};

const IMG_BASE = {
  troops: "../../img/troops/",
  heroes: "../../img/heroes/",
  weapons: "../../img/weapons/",
  policies: "../../img/policy/",
};

const TROOP_MANIFEST_URL = "../../img/troops/manifest.json";

const LIMITS = {
  troops: 2,
  heroes: 4,
  weapons: Infinity,
  policies: Infinity,
};

const FARMING_SET_SQUAD_COUNT = 5;
const FARMING_MAX_SOLDIERS = 9;

const state = {
  troops: [],
  heroes: [],
  weapons: [],
  policies: [],
  farmingSets: [],
};

const grids = {
  troops: document.getElementById("troopGrid"),
  heroes: document.getElementById("heroGrid"),
  weapons: document.getElementById("weaponGrid"),
  policies: document.getElementById("policyGrid"),
};

const form = document.getElementById("comboForm");
const summaryInput = document.getElementById("summaryInput");
const farmingSquadList = document.getElementById("farmingSquadList");
const farmingSquadAddBtn = document.getElementById("farmingSquadAddBtn");
const descriptionInputs = {
  troops: document.getElementById("troopDescriptionInput"),
  heroes: document.getElementById("heroDescriptionInput"),
  weapons: document.getElementById("weaponDescriptionInput"),
  policies: document.getElementById("policyDescriptionInput"),
};
const saveBtn = document.getElementById("saveBtn");
const cancelBtn = document.getElementById("cancelBtn");
const editId = new URLSearchParams(location.search).get("id") || "";
const isEditMode = !!editId;

let currentUser = null;
let currentRole = "";
let editDataLoaded = false;

function canWriteRole(role){
  return ["admin", "party_leader", "master"].includes((role || "").toString().trim().toLowerCase());
}

async function getUserRole(uid){
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? snap.data().role || "" : "";
}

function text(value, fallback = ""){
  const normalized = (value ?? "").toString().trim();
  return normalized || fallback;
}

function imageFile(data){
  return text(data.imageFile || data.image || data.img);
}

function isExclusiveWeapon(data){
  const file = imageFile(data);
  return data?.weaponType === "exclusive" || file.startsWith("exclusive/");
}

function titleOf(data){
  return text(data.title || data.name, "\uC774\uB984 \uC5C6\uC74C");
}

function toEntry(kind, item){
  const file = imageFile(item);
  return {
    id: item.id,
    title: titleOf(item),
    imageFile: file,
    imagePath: file ? IMG_BASE[kind].replace("../../", "") + file : "",
  };
}

function fileToTitle(file){
  return text(file).replace(/\.[^.]+$/, "");
}

function hasSelected(kind, id){
  return state[kind].some((item) => item.id === id);
}

function toggle(kind, item){
  syncFarmingSquadsFromDom();
  const idx = state[kind].findIndex((selected) => selected.id === item.id);
  if (idx >= 0) {
    state[kind].splice(idx, 1);
  } else {
    if (state[kind].length >= LIMITS[kind]) {
      alert(kind === "troops" ? "\uBCD1\uC885\uC740 2\uAC1C\uAE4C\uC9C0 \uC120\uD0DD\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4." : "\uC601\uC6C5\uC740 4\uAC1C\uAE4C\uC9C0 \uC120\uD0DD\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4.");
      return;
    }
    state[kind].push(toEntry(kind, item));
  }
  renderGrid(kind, window.comboSource?.[kind] || []);
  if (kind === "troops" || kind === "heroes" || kind === "weapons") renderFarmingSquads();
}

function makePickCard(kind, item){
  const button = document.createElement("button");
  button.type = "button";
  button.className = "combo-pick-card" + (hasSelected(kind, item.id) ? " selected" : "");

  const file = imageFile(item);
  if (file) {
    const img = document.createElement("img");
    img.alt = titleOf(item);
    img.src = IMG_BASE[kind] + encodeURIComponent(file);
    button.appendChild(img);
  }

  const label = document.createElement("span");
  label.textContent = titleOf(item);
  button.appendChild(label);

  if (hasSelected(kind, item.id)) {
    const badge = document.createElement("span");
    badge.className = "combo-selected-badge";
    badge.textContent = "\uC120\uD0DD\uB428";
    button.appendChild(badge);
  }

  button.addEventListener("click", () => toggle(kind, item));
  return button;
}

function renderGrid(kind, items){
  grids[kind].innerHTML = "";
  const visibleItems = kind === "weapons" ? items.filter((item) => !isExclusiveWeapon(item)) : items;
  visibleItems.forEach((item) => grids[kind].appendChild(makePickCard(kind, item)));
}

function emptyFarmingSquad(){
  return {
    heroId: "",
    soldiers: [],
  };
}

function emptyFarmingSet(){
  return {
    description: "",
    squads: Array.from({ length: FARMING_SET_SQUAD_COUNT }, () => emptyFarmingSquad()),
  };
}

function normalizeFarmingSet(set = {}){
  const squads = Array.isArray(set.squads) ? set.squads : [];
  return {
    description: text(set.description),
    squads: Array.from({ length: FARMING_SET_SQUAD_COUNT }, (_, index) => ({
      ...emptyFarmingSquad(),
      ...(squads[index] || {}),
    })),
  };
}

function syncFarmingSquadsFromDom(){
  if (!farmingSquadList) return;

  const setCards = [...farmingSquadList.querySelectorAll(".farming-set-card")];

  state.farmingSets = setCards.map((setCard) => {
    const description = setCard.querySelector(".farming-set-description")?.value || "";
    const squads = [...setCard.querySelectorAll(".farming-squad-card")].map((card) => {
      const heroId = card.querySelector(".farming-hero-select")?.value || "";
      const soldiers = [];

      card.querySelectorAll(".farming-soldier-row").forEach((row) => {
        const troopId = row.querySelector(".farming-troop-select")?.value || "";
        const count = Number(row.querySelector(".farming-troop-count")?.value || 0);
        const weaponKey = row.querySelector(".farming-weapon-select")?.value || "";
        if (troopId || count > 0 || weaponKey) soldiers.push({ troopId, count, weaponKey });
      });

      return { heroId, soldiers };
    });

    return normalizeFarmingSet({ description, squads });
  });
}

function selectedHeroOptions(selectedId){
  const options = [`<option value="">\uC601\uC6C5 \uC5C6\uC74C</option>`];
  state.heroes.forEach((hero) => {
    const selected = hero.id === selectedId ? " selected" : "";
    options.push(`<option value="${hero.id}"${selected}>${hero.title}</option>`);
  });
  return options.join("");
}

function troopOptions(selectedId){
  const options = [`<option value="">\uBCD1\uC885 \uC120\uD0DD</option>`];
  (window.comboSource?.troops || []).forEach((troop) => {
    const selected = troop.id === selectedId ? " selected" : "";
    options.push(`<option value="${troop.id}"${selected}>${titleOf(troop)}</option>`);
  });
  return options.join("");
}

function dedicatedWeaponsForTroop(troopId){
  const troop = (window.comboSource?.troops || []).find((item) => item.id === troopId);
  const recs = Array.isArray(troop?.weaponRecs) ? troop.weaponRecs : [];
  const files = new Map();

  recs.forEach((rec) => {
    ["core", "good", "usable", "required"].forEach((tier) => {
      (Array.isArray(rec?.tiers?.[tier]) ? rec.tiers[tier] : Array.isArray(rec?.[tier]) ? rec[tier] : []).forEach((file) => {
        const normalized = text(file);
        if (normalized && !files.has(normalized)) files.set(normalized, fileToTitle(normalized));
      });
    });
  });

  return [...files.entries()].map(([file, title]) => ({
    key: `dedicated:${file}`,
    id: `dedicated:${file}`,
    title,
    imageFile: file,
  }));
}

function exclusiveWeaponForTroop(troopId){
  if (!troopId) return null;
  return (window.comboSource?.weapons || []).find((weapon) => {
    const linkedTroopId = text(weapon?.exclusiveTroopId || weapon?.exclusiveTroop?.id);
    return isExclusiveWeapon(weapon) && linkedTroopId === troopId;
  }) || null;
}

function weaponOptions(selectedKey, troopId){
  const options = [`<option value="">\uBB34\uAE30 \uC5C6\uC74C</option>`];
  options.push(`<option value="exclusive"${selectedKey === "exclusive" ? " selected" : ""}>\uC804\uC6A9\uBB34\uAE30</option>`);

  state.weapons.forEach((weapon) => {
    const key = `combo:${weapon.id}`;
    const selected = key === selectedKey ? " selected" : "";
    options.push(`<option value="${key}"${selected}>\uC120\uD0DD\uBB34\uAE30 - ${weapon.title}</option>`);
  });

  dedicatedWeaponsForTroop(troopId).forEach((weapon) => {
    const selected = weapon.key === selectedKey ? " selected" : "";
    options.push(`<option value="${weapon.key}"${selected}>\uC804\uC6A9\uBB34\uAE30 - ${weapon.title}</option>`);
  });

  return options.join("");
}

function makeSoldierRow(soldier = {}, index = 0){
  const row = document.createElement("div");
  row.className = "farming-soldier-row";
  row.dataset.rowIndex = String(index);
  row.innerHTML = `
    <select class="farming-troop-select">${troopOptions(soldier.troopId || soldier.id || "")}</select>
    <input class="farming-troop-count" type="number" min="0" max="${FARMING_MAX_SOLDIERS}" value="${soldier.count || ""}" placeholder="\uC778\uC6D0" />
    <select class="farming-weapon-select">${weaponOptions(soldier.weaponKey || soldier.weapon?.key || "", soldier.troopId || soldier.id || "")}</select>
    <button class="farming-row-remove" type="button" title="\uBCD1\uC0AC \uD589 \uC0AD\uC81C">\u00D7</button>
  `;
  return row;
}

function renderFarmingSquadCard(squad, setIndex, squadIndex){
    const card = document.createElement("article");
    card.className = "farming-squad-card";
    card.dataset.setIndex = String(setIndex);
    card.dataset.squadIndex = String(squadIndex);

    const title = document.createElement("h4");
    title.className = "farming-squad-title";
    title.textContent = `\uBD80\uB300 ${squadIndex + 1}`;
    card.appendChild(title);

    const heroLabel = document.createElement("label");
    heroLabel.className = "farming-field";
    heroLabel.innerHTML = `<span>\uC601\uC6C5</span><select class="farming-hero-select">${selectedHeroOptions(squad.heroId || squad.hero?.id || "")}</select>`;
    card.appendChild(heroLabel);

    const troopsWrap = document.createElement("div");
    troopsWrap.className = "farming-troop-counts";
    const soldiers = Array.isArray(squad.soldiers) && squad.soldiers.length
      ? squad.soldiers
      : Array.isArray(squad.troops)
        ? squad.troops.map((troop) => ({ troopId: troop.id, count: troop.count || 0, weaponKey: troop.weapon?.key || "" }))
        : Object.entries(squad.troopCounts || {}).map(([troopId, count]) => ({ troopId, count }));
    const visibleSoldiers = soldiers.length ? soldiers : [{}];
    visibleSoldiers.forEach((soldier, rowIndex) => {
      troopsWrap.appendChild(makeSoldierRow(soldier, rowIndex));
    });

    const total = document.createElement("div");
    total.className = "farming-total";
    total.textContent = "\uCD1D 0 / 9";
    troopsWrap.appendChild(total);
    card.appendChild(troopsWrap);

    const addRow = document.createElement("button");
    addRow.type = "button";
    addRow.className = "farming-row-add";
    addRow.textContent = "\uBCD1\uC0AC \uCD94\uAC00";
    card.appendChild(addRow);

    return card;
}

function renderFarmingSquads(){
  if (!farmingSquadList) return;

  farmingSquadList.innerHTML = "";

  state.farmingSets.forEach((set, setIndex) => {
    const normalizedSet = normalizeFarmingSet(set);
    const setCard = document.createElement("section");
    setCard.className = "farming-set-card";
    setCard.dataset.setIndex = String(setIndex);

    const head = document.createElement("div");
    head.className = "farming-set-head";
    head.innerHTML = `<h4 class="farming-set-title">\uD30C\uBC0D \uC138\uD2B8 ${setIndex + 1}</h4>`;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "farming-set-remove";
    remove.textContent = "\uC138\uD2B8 \uC0AD\uC81C";
    head.appendChild(remove);
    setCard.appendChild(head);

    const description = document.createElement("textarea");
    description.className = "farming-set-description";
    description.rows = 3;
    description.placeholder = "\uC774 \uD30C\uBC0D \uC138\uD2B8 \uC124\uBA85\uC744 \uC785\uB825\uD558\uC138\uC694.";
    description.value = normalizedSet.description || "";
    setCard.appendChild(description);

    const squadGrid = document.createElement("div");
    squadGrid.className = "farming-set-squads";
    normalizedSet.squads.forEach((squad, squadIndex) => {
      squadGrid.appendChild(renderFarmingSquadCard(squad, setIndex, squadIndex));
    });
    setCard.appendChild(squadGrid);
    farmingSquadList.appendChild(setCard);
  });

  updateFarmingTotals();
}

function updateFarmingTotals(){
  if (!farmingSquadList) return;

  farmingSquadList.querySelectorAll(".farming-squad-card").forEach((card) => {
    const troopTotal = [...card.querySelectorAll(".farming-troop-count")]
      .reduce((sum, input) => sum + Number(input.value || 0), 0);
    const heroTotal = card.querySelector(".farming-hero-select")?.value ? 1 : 0;
    const total = troopTotal + heroTotal;
    const totalEl = card.querySelector(".farming-total");
    if (totalEl) {
      totalEl.textContent = `\uCD1D ${total} / ${FARMING_MAX_SOLDIERS}`;
      totalEl.classList.toggle("invalid", total > FARMING_MAX_SOLDIERS);
    }
  });
}

function collectFarmingSquad(squad, squadIndex){
  const hero = state.heroes.find((item) => item.id === squad.heroId) || null;
  const troops = (Array.isArray(squad.soldiers) ? squad.soldiers : [])
    .map((soldier) => {
      const troop = (window.comboSource?.troops || []).find((item) => item.id === soldier.troopId);
      if (!troop) return null;
      return {
        ...toEntry("troops", troop),
        count: Number(soldier.count || 0),
        weapon: resolveFarmingWeapon(soldier.weaponKey, soldier.troopId),
      };
    })
    .filter((troop) => troop && troop.count > 0);
  const troopTotal = troops.reduce((sum, troop) => sum + troop.count, 0);
  const soldierTotal = troopTotal + (hero ? 1 : 0);

  return {
    index: squadIndex + 1,
    hero,
    troops,
    soldierTotal,
    troopTotal,
  };
}

function collectFarmingSets(){
  syncFarmingSquadsFromDom();

  return state.farmingSets.map((set, setIndex) => {
    const squads = normalizeFarmingSet(set).squads
      .map((squad, squadIndex) => collectFarmingSquad(squad, squadIndex))
      .filter((squad) => squad.hero || squad.troops.length || squad.soldierTotal > 0);

    return {
      index: setIndex + 1,
      description: text(set.description),
      squads,
    };
  }).filter((set) => set.squads.length);
}

function collectFarmingSquads(){
  return collectFarmingSets()[0]?.squads || [];
}

function resolveFarmingWeapon(key, troopId){
  if (!key) return null;

  if (key === "exclusive") {
    const exclusiveWeapon = exclusiveWeaponForTroop(troopId);
    if (exclusiveWeapon) {
      return {
        ...toEntry("weapons", exclusiveWeapon),
        key: "exclusive",
        exclusive: true,
        exclusiveSourceId: exclusiveWeapon.id,
      };
    }

    return {
      key: "exclusive",
      id: "exclusive",
      title: "전용무기",
      exclusive: true,
    };
  }

  if (key.startsWith("combo:")) {
    const id = key.replace("combo:", "");
    const weapon = state.weapons.find((item) => item.id === id);
    return weapon ? { ...weapon, key } : null;
  }

  if (key.startsWith("dedicated:")) {
    const file = key.replace("dedicated:", "");
    const weapon = dedicatedWeaponsForTroop(troopId).find((item) => item.key === key) || {
      key,
      id: key,
      title: fileToTitle(file),
      imageFile: file,
    };
    return weapon;
  }

  return null;
}

function sortItems(items){
  return items.sort((a, b) => text(a.title || a.name).localeCompare(text(b.title || b.name), "ko"));
}

async function loadTroopManifestFallback(){
  try {
    const res = await fetch(TROOP_MANIFEST_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`manifest load failed: ${res.status}`);
    const data = await res.json();
    const files = Array.isArray(data.files) ? data.files : [];
    return files.map((file) => ({
      id: `manifest:${file}`,
      title: fileToTitle(file),
      imageFile: file,
    }));
  } catch (error) {
    console.error(error);
    return [];
  }
}

async function loadItemsOnce(kind){
  try {
    const snap = await getDocs(collection(db, COLLECTIONS[kind]));
    const items = sortItems(snap.docs.map((item) => ({ id: item.id, ...item.data() })));

    if (kind === "troops" && !items.length) {
      const fallbackItems = await loadTroopManifestFallback();
      window.comboSource[kind] = fallbackItems;
      renderGrid(kind, fallbackItems);
      return;
    }

    window.comboSource[kind] = items;
    renderGrid(kind, items);
    if (kind === "troops" || kind === "heroes" || kind === "weapons") renderFarmingSquads();
  } catch (error) {
    console.error(error);
    if (kind === "troops") {
      const fallbackItems = await loadTroopManifestFallback();
      window.comboSource[kind] = fallbackItems;
      renderGrid(kind, fallbackItems);
    }
  }
}

async function getAuthorName(user){
  const snap = await getDoc(doc(db, "users", user.uid));
  const data = snap.exists() ? snap.data() : {};
  return text(data.nickname || data.displayName || data.name || user.displayName || user.email, "\uAD00\uB9AC\uC790");
}

async function saveCombo(){
  if (!currentUser || !canWriteRole(currentRole)) {
    alert("\uAD8C\uD55C\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.");
    return;
  }

  if (state.troops.length !== 2) return alert("\uBCD1\uC885 2\uAC1C\uB97C \uC120\uD0DD\uD558\uC138\uC694.");
  if (state.heroes.length !== 4) return alert("\uC601\uC6C5 4\uAC1C\uB97C \uC120\uD0DD\uD558\uC138\uC694.");

  const farmingSets = collectFarmingSets();
  const invalidFarmingSet = farmingSets.find((set) => set.squads.some((squad) => squad.soldierTotal > FARMING_MAX_SOLDIERS));
  const invalidFarmingSquad = invalidFarmingSet?.squads.find((squad) => squad.soldierTotal > FARMING_MAX_SOLDIERS);
  if (invalidFarmingSquad) {
    alert(`\uD30C\uBC0D \uC138\uD2B8 ${invalidFarmingSet.index}\uC758 \uBD80\uB300 ${invalidFarmingSquad.index}\uAC00 \uC601\uC6C5+\uBCD1\uC0AC \uD569\uACC4 9\uBA85\uC744 \uCD08\uACFC\uD588\uC2B5\uB2C8\uB2E4.`);
    return;
  }

  saveBtn.disabled = true;
  try {
    const authorName = await getAuthorName(currentUser);
    const payload = {
      troops: state.troops,
      heroes: state.heroes,
      weapons: state.weapons,
      policies: state.policies,
      farmingSets,
      farmingSquads: farmingSets[0]?.squads || [],
      descriptions: {
        troops: descriptionInputs.troops?.value.trim() || "",
        heroes: descriptionInputs.heroes?.value.trim() || "",
        weapons: descriptionInputs.weapons?.value.trim() || "",
        policies: descriptionInputs.policies?.value.trim() || "",
      },
      summary: summaryInput.value.trim(),
      updatedAt: serverTimestamp(),
    };

    if (isEditMode) {
      await updateDoc(doc(db, "combos_pages", editId), payload);
      await writeAuditLog(`추천조합 수정: ${authorName} 빌드`, { type: "update", collection: "combos_pages", docId: editId });
      location.href = `./combos_view.html?id=${encodeURIComponent(editId)}`;
    } else {
      const ref = await addDoc(collection(db, "combos_pages"), {
        ...payload,
        authorUid: currentUser.uid,
        authorName,
        createdAt: serverTimestamp(),
      });
      await writeAuditLog(`추천조합 저장: ${authorName} 빌드`, { type: "create", collection: "combos_pages", docId: ref.id });
      location.href = `./combos_view.html?id=${encodeURIComponent(ref.id)}`;
    }
  } catch (error) {
    console.error(error);
    alert(`\uCD94\uCC9C\uC870\uD569\uC744 \uC800\uC7A5\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.\n${error?.message || error}`);
  } finally {
    saveBtn.disabled = false;
  }
}

async function loadEditData(){
  if (!isEditMode || editDataLoaded) return;

  const snap = await getDoc(doc(db, "combos_pages", editId));
  if (!snap.exists()) {
    alert("\uC218\uC815\uD560 \uBE4C\uB4DC\uB97C \uCC3E\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    location.href = "./combos.html";
    return;
  }

  const data = snap.data() || {};
  ["troops", "heroes", "weapons", "policies"].forEach((kind) => {
    state[kind] = Array.isArray(data[kind]) ? data[kind] : [];
  });
  state.weapons = state.weapons.filter((item) => !isExclusiveWeapon(item));
  const legacySquads = Array.isArray(data.farmingSquads) ? data.farmingSquads : [];
  const sourceSets = Array.isArray(data.farmingSets) && data.farmingSets.length
    ? data.farmingSets
    : legacySquads.length
      ? [{ squads: legacySquads }]
      : [];
  state.farmingSets = sourceSets.map((set) => normalizeFarmingSet({
    description: set.description || "",
    squads: (Array.isArray(set.squads) ? set.squads : []).map((squad) => ({
      heroId: squad.heroId || squad.hero?.id || "",
      soldiers: Array.isArray(squad.soldiers)
        ? squad.soldiers
        : Array.isArray(squad.troops)
          ? squad.troops.map((troop) => ({
            troopId: troop.id || "",
            count: Number(troop.count || 0),
            weaponKey: troop.weapon?.key || "",
          }))
          : Object.entries(squad.troopCounts || {}).map(([troopId, count]) => ({
            troopId,
            count: Number(count || 0),
            weaponKey: "",
          })),
    })),
  }));

  if (descriptionInputs.troops) descriptionInputs.troops.value = data.descriptions?.troops || data.troopsDescription || "";
  if (descriptionInputs.heroes) descriptionInputs.heroes.value = data.descriptions?.heroes || data.heroesDescription || "";
  if (descriptionInputs.weapons) descriptionInputs.weapons.value = data.descriptions?.weapons || data.weaponsDescription || "";
  if (descriptionInputs.policies) descriptionInputs.policies.value = data.descriptions?.policies || data.policiesDescription || "";
  if (summaryInput) summaryInput.value = data.summary || "";
  if (saveBtn) saveBtn.textContent = "\uBE4C\uB4DC \uC218\uC815 \uC800\uC7A5";

  editDataLoaded = true;
  Object.keys(COLLECTIONS).forEach((kind) => {
    renderGrid(kind, window.comboSource?.[kind] || []);
  });
  renderFarmingSquads();
}

function watchItems(kind){
  return onSnapshot(collection(db, COLLECTIONS[kind]), (snap) => {
    const items = sortItems(snap.docs.map((item) => ({ id: item.id, ...item.data() })));

    if (kind === "troops" && !items.length) {
      loadTroopManifestFallback().then((fallbackItems) => {
        window.comboSource[kind] = fallbackItems;
        renderGrid(kind, fallbackItems);
      });
      return;
    }

    window.comboSource[kind] = items;
    renderGrid(kind, items);
    if (kind === "troops" || kind === "heroes" || kind === "weapons") renderFarmingSquads();
  }, (error) => {
    console.error(error);
    if (kind === "troops") {
      loadTroopManifestFallback().then((fallbackItems) => {
        window.comboSource[kind] = fallbackItems;
        renderGrid(kind, fallbackItems);
      });
      return;
    }
    alert(`${kind} \uC790\uB8CC\uB97C \uBD88\uB7EC\uC62C \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.\n${error?.message || error}`);
  });
}

function init(){
  window.comboSource = {
    troops: [],
    heroes: [],
    weapons: [],
    policies: [],
  };

  Object.keys(COLLECTIONS).forEach((kind) => {
    loadItemsOnce(kind);
    watchItems(kind);
  });
  renderFarmingSquads();
}

cancelBtn?.addEventListener("click", () => {
  location.href = isEditMode ? `./combos_view.html?id=${encodeURIComponent(editId)}` : "./combos.html";
});

form?.addEventListener("submit", (event) => {
  event.preventDefault();
  saveCombo();
});

farmingSquadList?.addEventListener("input", (event) => {
  if (event.target.matches(".farming-troop-count")) updateFarmingTotals();
});

farmingSquadList?.addEventListener("change", (event) => {
  if (event.target.matches(".farming-troop-select")) {
    const row = event.target.closest(".farming-soldier-row");
    const weaponSelect = row?.querySelector(".farming-weapon-select");
    if (weaponSelect) weaponSelect.innerHTML = weaponOptions("", event.target.value || "");
  }
  syncFarmingSquadsFromDom();
  updateFarmingTotals();
});

farmingSquadList?.addEventListener("click", (event) => {
  const addBtn = event.target.closest(".farming-row-add");
  const removeBtn = event.target.closest(".farming-row-remove");
  const removeSetBtn = event.target.closest(".farming-set-remove");

  if (removeSetBtn) {
    syncFarmingSquadsFromDom();
    const setCard = removeSetBtn.closest(".farming-set-card");
    const setIndex = Number(setCard?.dataset.setIndex || -1);
    if (setIndex >= 0) {
      state.farmingSets.splice(setIndex, 1);
      renderFarmingSquads();
    }
    return;
  }

  if (addBtn) {
    const card = addBtn.closest(".farming-squad-card");
    const wrap = card?.querySelector(".farming-troop-counts");
    const total = wrap?.querySelector(".farming-total");
    const rowCount = wrap?.querySelectorAll(".farming-soldier-row").length || 0;
    if (!wrap || !total || rowCount >= FARMING_MAX_SOLDIERS) return;
    wrap.insertBefore(makeSoldierRow({}, rowCount), total);
    syncFarmingSquadsFromDom();
  }

  if (removeBtn) {
    const row = removeBtn.closest(".farming-soldier-row");
    const wrap = row?.closest(".farming-troop-counts");
    row?.remove();
    if (wrap && !wrap.querySelector(".farming-soldier-row")) {
      wrap.insertBefore(makeSoldierRow({}, 0), wrap.querySelector(".farming-total"));
    }
    updateFarmingTotals();
    syncFarmingSquadsFromDom();
  }
});

farmingSquadAddBtn?.addEventListener("click", () => {
  syncFarmingSquadsFromDom();
  state.farmingSets.push(emptyFarmingSet());
  renderFarmingSquads();
});

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  currentRole = user ? await getUserRole(user.uid) : "";
  if (!canWriteRole(currentRole)) {
    form.style.display = "none";
    return;
  }
  loadEditData();
});

init();

