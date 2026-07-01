import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  collection,
  addDoc,
  updateDoc,
  getDoc,
  getDocs,
  doc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "../../audit.js";

const COL = "weapons_pages";
const TROOPS_COL = "troops_pages";
const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp)$/i;
const NORMAL_WEAPON_MANIFEST = "/img/weapons/manifest.json";
const EXCLUSIVE_WEAPON_MANIFEST = "/img/weapons/exclusive/manifest.json";

const params = new URLSearchParams(location.search);
const editId = params.get("id") || "";
const isEditMode = Boolean(editId);

let editDocData = null;
let troopCache = [];
let autoTitle = "";

const addWrap = document.getElementById("addWrap");
const noAccess = document.getElementById("noAccess");
const addForm = document.getElementById("addForm");
const pageTitle = document.querySelector(".page-title");
const submitBtn = addForm?.querySelector('button[type="submit"]');
const contentInput = document.getElementById("contentInput");
const gridEl = document.getElementById("weaponImgGrid");
const imageFileInput = document.getElementById("imageFileInput");
const imgPickHint = document.getElementById("imgPickHint");
const exclusiveTroopWrap = document.getElementById("exclusiveTroopWrap");
const exclusiveTroopSelect = document.getElementById("exclusiveTroopSelect");
const normalTroopWrap = document.getElementById("normalTroopWrap");
const normalTroopList = document.getElementById("normalTroopList");
const atkMinEl = document.getElementById("atkMin");
const atkMaxEl = document.getElementById("atkMax");
const hpMinEl = document.getElementById("hpMin");
const hpMaxEl = document.getElementById("hpMax");
const statTypeEls = document.querySelectorAll('input[name="statType"]');

async function getRole(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? (snap.data().role || "") : "";
}

function setAccess(canWrite) {
  if (addWrap) addWrap.style.display = canWrite ? "block" : "none";
  if (noAccess) noAccess.style.display = canWrite ? "none" : "block";
}

function normalizeFile(value) {
  try {
    return decodeURIComponent((value || "").toString().trim());
  } catch {
    return (value || "").toString().trim();
  }
}

function troopTitle(data) {
  return (
    data?.title ||
    data?.name ||
    normalizeFile(data?.imageFile).replace(/\.[^.]+$/, "") ||
    "이름 없음"
  ).toString().trim();
}

async function loadTroops() {
  const snap = await getDocs(collection(db, TROOPS_COL));
  troopCache = snap.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .sort((a, b) => troopTitle(a).localeCompare(troopTitle(b), "ko"));
}

function renderExclusiveTroopOptions(selectedId = "") {
  if (!exclusiveTroopSelect) return;
  exclusiveTroopSelect.innerHTML = '<option value="">전용무기를 사용할 병종을 선택하세요.</option>';
  troopCache.forEach((troop) => {
    const option = document.createElement("option");
    option.value = troop.id;
    option.textContent = troopTitle(troop);
    option.selected = troop.id === selectedId;
    exclusiveTroopSelect.appendChild(option);
  });
}

function renderNormalTroopOptions(selectedIds = []) {
  if (!normalTroopList) return;
  const selected = new Set(selectedIds);
  normalTroopList.innerHTML = "";
  troopCache.forEach((troop) => {
    const label = document.createElement("label");
    label.className = "weapon-normal-troop-option";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = troop.id;
    input.checked = selected.has(troop.id);

    const text = document.createElement("span");
    text.textContent = troopTitle(troop);

    label.append(input, text);
    normalTroopList.appendChild(label);
  });
}

function isExclusiveImageSelected() {
  return (imageFileInput?.value || "").trim().startsWith("exclusive/");
}

function syncExclusiveTroopUI() {
  const isExclusive = isExclusiveImageSelected();
  if (exclusiveTroopWrap) exclusiveTroopWrap.style.display = isExclusive ? "block" : "none";
  if (normalTroopWrap) normalTroopWrap.style.display = "none";
  if (!isExclusive && exclusiveTroopSelect) exclusiveTroopSelect.value = "";
  if (isExclusive && normalTroopList) {
    normalTroopList.querySelectorAll("input").forEach((input) => {
      input.checked = false;
    });
  }
}

async function fetchUsedWeaponImages() {
  const used = new Set();
  const snap = await getDocs(collection(db, COL));
  snap.forEach((item) => {
    if (isEditMode && item.id === editId) return;
    const raw = (item.data().imageFile ?? "").toString().trim();
    const file = raw ? decodeURIComponent(raw) : "";
    if (file) used.add(file);
  });
  return used;
}

async function loadImageManifest(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return [];
  const json = await res.json();
  const files = Array.isArray(json.files) ? json.files : [];
  return files.filter((file) => typeof file === "string" && IMAGE_EXT_RE.test(file));
}

function appendImageDivider(label) {
  const divider = document.createElement("div");
  divider.className = "weapon-image-divider";
  divider.innerHTML = `<span>${label}</span>`;
  gridEl.appendChild(divider);
}

function renderImageSection(files, usedSet, options = {}) {
  const { prefix = "", basePath = "/img/weapons/", emptyText = "" } = options;

  if (!files.length) {
    if (emptyText) {
      const empty = document.createElement("div");
      empty.className = "weapon-image-empty";
      empty.textContent = emptyText;
      gridEl.appendChild(empty);
    }
    return;
  }

  files.forEach((file) => {
    const decodedFile = decodeURIComponent(file);
    const storedFile = prefix ? `${prefix}${decodedFile}` : decodedFile;

    const item = document.createElement("div");
    item.className = "img-item";
    item.dataset.file = storedFile;

    const currentImage = (editDocData?.imageFile || "").toString().trim();
    const isCurrentImage = isEditMode && storedFile === currentImage;
    const isUsed = (usedSet && usedSet.has(storedFile)) || (isEditMode && !isCurrentImage);
    if (isUsed) {
      item.classList.add("used");
      item.title = "이미 다른 무기에서 사용 중인 이미지입니다.";
    }
    if (isEditMode && !isCurrentImage && isUsed) {
      item.title = "수정 중에는 무기 이미지를 바꿀 수 없습니다.";
    }
    if (isCurrentImage) item.classList.add("selected");

    const img = document.createElement("img");
    img.alt = decodedFile;
    img.src = `${basePath}${encodeURIComponent(decodedFile)}`;
    item.appendChild(img);

    item.addEventListener("click", () => {
      if (isEditMode || item.classList.contains("used")) return;

      gridEl.querySelectorAll(".img-item").forEach((el) => el.classList.remove("selected"));
      item.classList.add("selected");

      imageFileInput.value = storedFile;
      autoTitle = decodedFile.replace(IMAGE_EXT_RE, "");
      if (imgPickHint) imgPickHint.textContent = `선택됨: ${storedFile} (제목: ${autoTitle})`;
      syncExclusiveTroopUI();
    });

    gridEl.appendChild(item);
  });
}

function renderImageGrid(files, exclusiveFiles, usedSet) {
  if (!gridEl) return;
  gridEl.innerHTML = "";

  if (!files.length && !exclusiveFiles.length) {
    if (imgPickHint) {
      imgPickHint.textContent = "이미지 목록을 불러올 수 없습니다. (/img/weapons/manifest.json 확인)";
    }
    return;
  }

  if (imgPickHint) imgPickHint.textContent = "이미지를 선택해 주세요.";

  appendImageDivider("일반 무기");
  renderImageSection(files, usedSet, {
    basePath: "/img/weapons/",
    emptyText: "일반 무기 이미지가 없습니다.",
  });

  appendImageDivider("전용 무기");
  renderImageSection(exclusiveFiles, usedSet, {
    prefix: "exclusive/",
    basePath: "/img/weapons/exclusive/",
    emptyText: "전용 무기 이미지를 img/weapons/exclusive 폴더에 넣고 manifest.json에 등록해 주세요.",
  });
}

function initWeaponStatPicker() {
  if (!atkMinEl || !atkMaxEl || !hpMinEl || !hpMaxEl || !statTypeEls?.length) return;

  const setFieldsetEnabled = (type, on) => {
    const inputs = type === "atk" ? [atkMinEl, atkMaxEl] : [hpMinEl, hpMaxEl];
    inputs.forEach((input) => {
      input.disabled = !on;
      if (!on) input.value = "";
    });
  };

  setFieldsetEnabled("atk", false);
  setFieldsetEnabled("hp", false);

  const syncEnabled = () => {
    setFieldsetEnabled("atk", [...statTypeEls].some((el) => el.value === "atk" && el.checked));
    setFieldsetEnabled("hp", [...statTypeEls].some((el) => el.value === "hp" && el.checked));
  };

  statTypeEls.forEach((el) => {
    el.addEventListener("change", syncEnabled);
  });
}

function readStatValue(type) {
  const minEl = type === "atk" ? atkMinEl : hpMinEl;
  const maxEl = type === "atk" ? atkMaxEl : hpMaxEl;
  const min = Number(minEl?.value);
  const max = Number(maxEl?.value);
  return { min, max };
}

function validateStatValue(type, label) {
  const { min, max } = readStatValue(type);
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    alert(`${label} 최소/최대 수치를 입력하세요.`);
    return null;
  }
  if (min > max) {
    alert(`${label} 최소 수치는 최대 수치보다 클 수 없습니다.`);
    return null;
  }
  return { min, max };
}

function getSavedStatTypes(data) {
  const types = Array.isArray(data?.statTypes) ? data.statTypes : [];
  const normalized = types
    .map((type) => (type || "").toString().trim())
    .filter((type) => type === "atk" || type === "hp");

  if (normalized.length) return [...new Set(normalized)];

  const legacyType = (data?.statType || "").toString().trim();
  return legacyType ? [legacyType] : [];
}

function getSavedStatValue(data, type) {
  const value = data?.statValues?.[type];
  const min = Number(value?.min);
  const max = Number(value?.max);
  if (Number.isFinite(min) && Number.isFinite(max)) return { min, max };

  if ((data?.statType || "").toString().trim() === type) {
    const legacyMin = Number(data?.statMin);
    const legacyMax = Number(data?.statMax);
    if (Number.isFinite(legacyMin) && Number.isFinite(legacyMax)) {
      return { min: legacyMin, max: legacyMax };
    }
  }

  return null;
}

function setStatFields(type, value) {
  const minEl = type === "atk" ? atkMinEl : hpMinEl;
  const maxEl = type === "atk" ? atkMaxEl : hpMaxEl;
  if (!minEl || !maxEl || !value) return;
  minEl.disabled = false;
  maxEl.disabled = false;
  minEl.value = value.min;
  maxEl.value = value.max;
}

function selectedNormalTroopIds() {
  if (!normalTroopList) return [];
  return [...normalTroopList.querySelectorAll("input:checked")].map((input) => input.value);
}

function fillEditForm(data) {
  if (!data) return;

  if (pageTitle) pageTitle.textContent = "무기 수정";
  if (submitBtn) submitBtn.textContent = "수정 저장";
  if (contentInput) contentInput.value = (data.content || "").toString();

  const imageFile = (data.imageFile || "").toString().trim();
  if (imageFileInput) imageFileInput.value = imageFile;
  autoTitle = (data.title || imageFile.replace(IMAGE_EXT_RE, "") || "").toString();
  if (imgPickHint) imgPickHint.textContent = `선택됨: ${imageFile}`;

  renderExclusiveTroopOptions(data.exclusiveTroopId || data.exclusiveTroop?.id || "");
  renderNormalTroopOptions(
    Array.isArray(data.normalTroopIds)
      ? data.normalTroopIds
      : (Array.isArray(data.normalTroops) ? data.normalTroops.map((troop) => troop.id) : []),
  );
  syncExclusiveTroopUI();

  const types = getSavedStatTypes(data);
  statTypeEls.forEach((el) => {
    el.checked = types.includes(el.value);
  });

  setStatFields("atk", getSavedStatValue(data, "atk"));
  setStatFields("hp", getSavedStatValue(data, "hp"));
}

onAuthStateChanged(auth, async (user) => {
  try {
    if (!user) {
      setAccess(false);
      return;
    }

    const role = await getRole(user.uid);
    const canWrite = ["admin", "party_leader", "alliance_leader", "master"].includes(role);
    setAccess(canWrite);

    if (!canWrite) return;

    if (isEditMode) {
      const editSnap = await getDoc(doc(db, COL, editId));
      if (!editSnap.exists()) {
        alert("수정할 무기를 찾을 수 없습니다.");
        location.href = "./weapons.html";
        return;
      }
      editDocData = editSnap.data();
    }

    await loadTroops();
    renderExclusiveTroopOptions(editDocData?.exclusiveTroopId || editDocData?.exclusiveTroop?.id || "");
    renderNormalTroopOptions(
      Array.isArray(editDocData?.normalTroopIds)
        ? editDocData.normalTroopIds
        : (Array.isArray(editDocData?.normalTroops) ? editDocData.normalTroops.map((troop) => troop.id) : []),
    );

    const usedSet = await fetchUsedWeaponImages();
    const files = await loadImageManifest(NORMAL_WEAPON_MANIFEST);
    const exclusiveFiles = await loadImageManifest(EXCLUSIVE_WEAPON_MANIFEST);
    renderImageGrid(files, exclusiveFiles, usedSet);

    initWeaponStatPicker();
    if (isEditMode) fillEditForm(editDocData);
  } catch (err) {
    console.error(err);
    if (imgPickHint) imgPickHint.textContent = "초기화 실패: " + (err?.message || err);
  }
});

addForm?.addEventListener("submit", async (event) => {
  event.preventDefault();

  const user = auth.currentUser;
  if (!user) return;

  const imageFile = (imageFileInput?.value || "").trim();
  if (!imageFile) {
    alert("무기 이미지를 선택하세요.");
    return;
  }

  const isExclusiveWeapon = imageFile.startsWith("exclusive/");
  const exclusiveTroopId = isExclusiveWeapon ? (exclusiveTroopSelect?.value || "").trim() : "";
  if (isExclusiveWeapon && !exclusiveTroopId) {
    alert("전용무기를 사용할 병종을 선택하세요.");
    return;
  }

  const exclusiveTroop = exclusiveTroopId
    ? troopCache.find((troop) => troop.id === exclusiveTroopId)
    : null;
  const normalTroopIds = selectedNormalTroopIds();
  const normalTroops = normalTroopIds
    .map((id) => troopCache.find((troop) => troop.id === id))
    .filter(Boolean)
    .map((troop) => ({
      id: troop.id,
      title: troopTitle(troop),
      imageFile: normalizeFile(troop.imageFile),
    }));

  const title = (isEditMode && editDocData?.title)
    ? editDocData.title
    : (autoTitle || imageFile.replace(IMAGE_EXT_RE, ""));
  const content = (contentInput?.value || "").trim();

  const statTypes = [...statTypeEls].filter((el) => el.checked).map((el) => el.value);
  const statType = statTypes[0] || "";
  const statValues = {};

  if (statTypes.includes("atk")) {
    const atk = validateStatValue("atk", "공격력");
    if (!atk) return;
    statValues.atk = atk;
  }

  if (statTypes.includes("hp")) {
    const hp = validateStatValue("hp", "체력");
    if (!hp) return;
    statValues.hp = hp;
  }

  const legacy = statType && statValues[statType] ? statValues[statType] : null;

  const payload = {
    title,
    content,
    imageFile,
    weaponType: isExclusiveWeapon ? "exclusive" : "normal",
    exclusiveTroopId: exclusiveTroopId || null,
    exclusiveTroop: exclusiveTroop ? {
      id: exclusiveTroop.id,
      title: troopTitle(exclusiveTroop),
      imageFile: normalizeFile(exclusiveTroop.imageFile),
    } : null,
    normalTroopIds,
    normalTroops,
    statType: statType || null,
    statTypes: statTypes.length ? statTypes : [],
    statValues,
    statMin: legacy ? legacy.min : null,
    statMax: legacy ? legacy.max : null,
    updatedAt: serverTimestamp(),
  };

  if (isEditMode) {
    await updateDoc(doc(db, COL, editId), payload);
    await writeAuditLog(`무기 수정: ${payload.title}`, { type: "update", collection: COL, docId: editId });
    location.href = `./weapons_view.html?id=${encodeURIComponent(editId)}`;
    return;
  }

  const ref = await addDoc(collection(db, COL), {
    ...payload,
    createdAt: serverTimestamp(),
    createdBy: user.uid,
  });
  await writeAuditLog(`무기 저장: ${payload.title}`, { type: "create", collection: COL, docId: ref.id });

  location.href = "./weapons.html";
});
