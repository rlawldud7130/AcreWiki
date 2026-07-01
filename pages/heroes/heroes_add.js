import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  collection,
  addDoc,
  updateDoc,
  getDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  getDocs,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "../../audit.js";

/* =========================
   CONST
========================= */
const HEROES_COL = "heroes_pages";
const TROOPS_COL = "troops_pages";
const params = new URLSearchParams(location.search);
const editId = params.get("id") || "";
const isEditMode = !!editId;

const MANIFEST_URL = "../../img/heroes/manifest.json";
const HERO_IMG_BASE = "../../img/heroes/";
const TROOP_IMG_BASE = "../../img/troops/";

/* =========================
   DOM
========================= */
function must(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`필수 DOM 누락: #${id}`);
  return el;
}

const paletteEl = must("heroPalette");
const form = must("addForm");
const titleInput = must("titleInput");
const tierInput = document.getElementById("tierInput");
let finalTierInput = document.getElementById("finalTierInput");
let opFlagInput = document.getElementById("opFlag");
const contentInput = must("contentInput");
const usageInput = document.getElementById("usageInput");
const msg = must("msg");
const pageTitleEl = document.querySelector(".admin-page-title");
const submitButton = form.querySelector('button[type="submit"]');

const pickedImg = must("pickedImg");
const pickedEmpty = must("pickedEmpty");

const troopPickEl = must("troopPick");
const troopHint = must("troopHint");

const talentHighList = must("talentHighList");
const talentMidList = must("talentMidList");
const talentLowList = must("talentLowList");
const talentAddBtns = document.querySelectorAll(".talent-add-btn");

/* =========================
   STATE
========================= */
let manifestFiles = [];
let usedSet = new Set();         // 사용 중인 영웅 이미지 파일명
let selectedFile = "";           // 선택한 영웅 이미지 파일명

let troopList = [];              // [{id,title,imageFile}]
let selectedTroopId = "";
let selectedTroopTitle = "";
let selectedTroopImageFile = "";
let editDocData = null;

/* =========================
   UTIL
========================= */
function baseName(file) {
  return (file || "").replace(/\.[^/.]+$/, "");
}

function safeDecode(v) {
  try { return decodeURIComponent(v); } catch { return v; }
}
function normalize(v) {
  return safeDecode(v || "").toString().trim();
}

function normalizeTier(v) {
  const tier = normalize(v).toUpperCase();
  return ["S", "A", "B", "C", "D", "E"].includes(tier) ? tier : "E";
}

function ensureTierFields() {
  if (tierInput) {
    const label = tierInput.closest(".hero-tier-field");
    const title = label?.querySelector(".hero-subtitle");
    if (title) title.textContent = "명함 티어";
  }

  if (!tierInput || finalTierInput) return;

  const baseLabel = tierInput.closest(".hero-tier-field");
  if (!baseLabel) return;

  const label = baseLabel.cloneNode(true);
  const title = label.querySelector(".hero-subtitle");
  const select = label.querySelector("select");

  if (title) title.textContent = "종결 티어";
  if (select) {
    select.id = "finalTierInput";
    select.value = tierInput.value || "E";
  }

  baseLabel.insertAdjacentElement("afterend", label);
  finalTierInput = document.getElementById("finalTierInput");
}

function ensureFlagFields() {
  if (opFlagInput || !form) return;

  const anchor = finalTierInput?.closest(".hero-tier-field") || tierInput?.closest(".hero-tier-field");
  if (!anchor) return;

  const label = document.createElement("label");
  label.className = "hero-flag-toggle";

  const input = document.createElement("input");
  input.type = "checkbox";
  input.id = "opFlag";

  const text = document.createElement("span");
  text.textContent = "OP";

  label.appendChild(input);
  label.appendChild(text);
  anchor.insertAdjacentElement("afterend", label);
  opFlagInput = input;
}

async function getRole(uid) {
  const ref = doc(db, "users", uid);
  const snap = await getDoc(ref);
  return snap.exists() ? (snap.data().role || "") : "";
}

function canWriteRole(role) {
  const r = (role || "").toString().trim().toLowerCase();
  return r === "admin" || r === "party_leader" || r === "master";
}

/* =========================
   TALENTS (여러 개
========================= */
function addTalentRow(listEl, value = "") {
  const row = document.createElement("div");
  row.className = "talent-row";

  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = "재능 이름";
  input.value = value;

  const del = document.createElement("button");
  del.type = "button";
  del.className = "talent-del-btn";
  del.textContent = "×";
  del.addEventListener("click", () => row.remove());

  row.appendChild(input);
  row.appendChild(del);
  listEl.appendChild(row);

  input.focus();
}

function readTalentList(listEl) {
  const values = [];
  listEl.querySelectorAll("input").forEach((inp) => {
    const v = (inp.value || "").toString().trim();
    if (v) values.push(v);
  });
  return values;
}

function resetTalentList(listEl, values = []) {
  listEl.innerHTML = "";
  const list = Array.isArray(values) ? values : [];
  if (!list.length) {
    addTalentRow(listEl);
    return;
  }
  list.forEach((value) => addTalentRow(listEl, value));
}

function initTalentUI() {
  talentAddBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const tier = btn.dataset.tier;
      if (tier === "high") addTalentRow(talentHighList);
      if (tier === "mid") addTalentRow(talentMidList);
      if (tier === "low") addTalentRow(talentLowList);
    });
  });

  // 湲곕낯 1移몄뵫
  if (!talentHighList.children.length) addTalentRow(talentHighList);
  if (!talentMidList.children.length) addTalentRow(talentMidList);
  if (!talentLowList.children.length) addTalentRow(talentLowList);
}

/* =========================
   HERO IMAGE PALETTE
========================= */
function setPicked(file) {
  selectedFile = file;

  if (!file) {
    pickedImg.style.display = "none";
    pickedEmpty.style.display = "block";
    titleInput.value = "";
    renderPalette();
    return;
  }

  pickedImg.src = HERO_IMG_BASE + encodeURIComponent(file);
  pickedImg.style.display = "block";
  pickedEmpty.style.display = "none";

  // 제목은 이미지 이름으로 고정(수정 불가)
  titleInput.value = isEditMode && editDocData?.title
    ? normalize(editDocData.title)
    : baseName(file);

  renderPalette();
}

function renderPalette() {
  paletteEl.innerHTML = "";

  manifestFiles.forEach((file) => {
    const isCurrentEditImage = isEditMode && selectedFile === file;
    const isUsed = isEditMode ? !isCurrentEditImage : usedSet.has(file);
    const isSelected = selectedFile === file;

    const item = document.createElement("div");
    item.className =
      "hero-item" +
      (isUsed ? " is-used" : "") +
      (isSelected ? " is-selected" : "");

    const img = document.createElement("img");
    img.src = HERO_IMG_BASE + encodeURIComponent(file);
    img.alt = baseName(file);

    item.appendChild(img);

    if (isUsed) {
      const badge = document.createElement("div");
      badge.className = "hero-badge";
      badge.textContent = isEditMode ? "현재" : "사용중";
      item.appendChild(badge);
    } else {
      if (!isEditMode) {
        item.addEventListener("click", () => setPicked(file));
      }
    }

    paletteEl.appendChild(item);
  });
}

async function loadManifest() {
  const res = await fetch(MANIFEST_URL, { cache: "no-store" });
  if (!res.ok) throw new Error("manifest.json 로드 실패");
  const data = await res.json();
  manifestFiles = Array.isArray(data.files) ? data.files : [];
}

/* =========================
   USED IMAGES WATCH
   - 기존 문서의 이미지 파일을 사용 중으로 처리
========================= */
function watchUsedImages() {
  const q = query(collection(db, HEROES_COL));
  onSnapshot(q, (snap) => {
    const next = new Set();

    snap.docs.forEach((d) => {
      if (isEditMode && d.id === editId) return;
      const data = d.data() || {};
      const f = normalize(data.imageFile || data["이미지파일"] || data.img || data["이미지"]);
      if (f) next.add(f);
    });

    usedSet = next;

    // 선택한 것이 사용 중이면 선택 해제
    if (!isEditMode && selectedFile && usedSet.has(selectedFile)) {
      setPicked("");
    } else {
      renderPalette();
    }
  });
}

/* =========================
   TROOPS (병종 1개 선택: 이미지 버튼)
========================= */
function pickTroopTitle(data) {
  return (data.title || data["제목"] || "").toString().trim();
}
function pickTroopImageFile(data) {
  return normalize(data.imageFile || data["이미지?뚯씪"] || data.img || data["이미지"]);
}

async function loadTroops() {
  const snap = await getDocs(collection(db, TROOPS_COL));
  const items = [];

  snap.forEach((d) => {
    const data = d.data() || {};
    const title = pickTroopTitle(data);
    const imageFile = pickTroopImageFile(data);

    if (!title) return;

    items.push({
      id: d.id,
      title,
      imageFile,
    });
  });

  items.sort((a, b) => a.title.localeCompare(b.title, "ko"));
  troopList = items;
}

function renderTroopPick() {
  troopPickEl.innerHTML = "";

  troopList.forEach((t) => {
    const label = document.createElement("label");
    label.className = "troop-chip" + (selectedTroopId === t.id ? " is-selected" : "");

    // 단일 선택 유지. 라디오 스타일은 CSS에서 처리한다.
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "troopRadio";
    radio.value = t.id;
    radio.checked = (selectedTroopId === t.id);

    radio.addEventListener("change", () => {
      selectedTroopId = t.id;
      selectedTroopTitle = t.title;
      selectedTroopImageFile = t.imageFile || "";
      troopHint.style.display = "none";
      renderTroopPick();
    });

    label.appendChild(radio);

    const img = document.createElement("img");
    img.className = "troop-img";
    img.alt = t.title;
    img.loading = "lazy";

    if (t.imageFile) {
      img.src = TROOP_IMG_BASE + encodeURIComponent(t.imageFile);
    } else {
      // 이미지가 없으면 표시하지 않고, 있으면 크게 렌더링한다.
      img.style.display = "none";
    }

    label.appendChild(img);
    troopPickEl.appendChild(label);
  });

  troopHint.style.display = selectedTroopId ? "none" : "block";
}

function pickHeroImage(data) {
  return normalize(data.imageFile || data["이미지파일"] || data.img || data["이미지"]);
}

function pickHeroTalents(data) {
  const talents = data.talents || data["재능"] || {};
  const norm = (value) =>
    (Array.isArray(value) ? value : [])
      .map((item) => normalize(item))
      .filter(Boolean);

  return {
    high: norm(talents.high || data.talentHigh),
    mid: norm(talents.mid || data.talentMid),
    low: norm(talents.low || data.talentLow),
  };
}

async function loadEditDoc() {
  if (!isEditMode) return;

  const snap = await getDoc(doc(db, HEROES_COL, editId));
  if (!snap.exists()) throw new Error("수정할 영웅을 찾을 수 없습니다.");

  editDocData = snap.data() || {};

  if (pageTitleEl) pageTitleEl.textContent = "영웅 수정";
  if (submitButton) submitButton.textContent = "수정 저장";

  const file = pickHeroImage(editDocData);
  selectedFile = file;
  setPicked(file);

  contentInput.value = normalize(editDocData.content || editDocData["콘텐츠"] || editDocData["내용"]);
  if (tierInput) tierInput.value = normalizeTier(editDocData.tier || editDocData.heroTier || editDocData.grade);
  if (finalTierInput) finalTierInput.value = normalizeTier(editDocData.finalTier || editDocData.endTier || editDocData.talentTier || editDocData.tier || editDocData.heroTier || editDocData.grade);
  if (opFlagInput) opFlagInput.checked = editDocData.op === true || editDocData.isOp === true;
  if (usageInput) usageInput.value = normalize(editDocData.usage || editDocData.strategy || "");

  selectedTroopId = normalize(editDocData.troopId || editDocData["병종ID"]);
  selectedTroopTitle = normalize(editDocData.troopTitle || editDocData.troopName || editDocData["병종"]);
  selectedTroopImageFile = normalize(editDocData.troopImageFile);

  if (!selectedTroopImageFile && selectedTroopId) {
    const troop = troopList.find((item) => item.id === selectedTroopId);
    selectedTroopImageFile = troop?.imageFile || "";
    selectedTroopTitle = selectedTroopTitle || troop?.title || "";
  }

  const talents = pickHeroTalents(editDocData);
  resetTalentList(talentHighList, talents.high);
  resetTalentList(talentMidList, talents.mid);
  resetTalentList(talentLowList, talents.low);
}

/* =========================
   INIT
========================= */
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    location.href = "./heroes.html";
    return;
  }

  const role = await getRole(user.uid);
  if (!canWriteRole(role)) {
    location.href = "./heroes.html";
    return;
  }

  try {
    // 제목은 수정 불가
    titleInput.readOnly = true;
    titleInput.disabled = true;
    ensureTierFields();
    ensureFlagFields();

    await loadManifest();
    await loadTroops();

    initTalentUI();
    await loadEditDoc();
    renderTroopPick();
    watchUsedImages();

    if (!isEditMode) setPicked(""); // 초기 ?뚮뜑
  } catch (e) {
    console.error(e);
    msg.textContent = "초기 로딩 실패 (manifest/병종/권한 확인)";
  }
});

/* =========================
   SUBMIT (SAVE)
========================= */
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  msg.textContent = "";
  if (submitButton) submitButton.disabled = true;

  try {
    const user = auth.currentUser;
    if (!user) return;

    // 1) 이미지 선택 필수
    const file = normalize(selectedFile);
    if (!file) {
      msg.textContent = "이미지를 먼저 선택하세요.";
      return;
    }
    if (!isEditMode && usedSet.has(file)) {
      msg.textContent = "이미 사용중인 이미지입니다.";
      return;
    }

    // 2) 병종 1개 선택 필수
    if (!selectedTroopId) {
      msg.textContent = "병종을 1개 선택하세요.";
      troopHint.style.display = "block";
      return;
    }

    // 3) 재능 배열 생성. 비어 있어도 저장 가능해야 한다.
    const talentHighArr = readTalentList(talentHighList);
    const talentMidArr  = readTalentList(talentMidList);
    const talentLowArr  = readTalentList(talentLowList);

    const title = isEditMode && editDocData?.title
      ? normalize(editDocData.title)
      : baseName(file);
    const content = (contentInput.value || "").toString().trim();
    const usage = (usageInput?.value || "").toString().trim();
    const tier = normalizeTier(tierInput?.value);
    const finalTier = normalizeTier(finalTierInput?.value || tier);
    const isOp = opFlagInput?.checked === true;

    const payload = {
      title,
      tier,
      heroTier: tier,
      grade: tier,
      finalTier,
      op: isOp,
      isOp,
      content,
      usage,

      // 영문 필드로 통일
      imageFile: file,

      troopId: selectedTroopId,
      troopTitle: selectedTroopTitle,
      troopImageFile: normalize(selectedTroopImageFile),

      // 추천재능 여러 개 저장
      talents: {
        high: talentHighArr,
        mid: talentMidArr,
        low: talentLowArr,
      },
      talentHigh: talentHighArr,
      talentMid: talentMidArr,
      talentLow: talentLowArr,

      updatedAt: serverTimestamp(),
    };

    if (isEditMode) {
      await updateDoc(doc(db, HEROES_COL, editId), payload);
      await writeAuditLog(`영웅 수정: ${payload.title}`, { type: "update", collection: HEROES_COL, docId: editId });
      location.href = `./heroes_view.html?id=${encodeURIComponent(editId)}`;
      return;
    }

    const ref = await addDoc(collection(db, HEROES_COL), {
      ...payload,
      createdAt: serverTimestamp(),
      createdBy: user.uid,
    });
    await writeAuditLog(`영웅 저장: ${payload.title}`, { type: "create", collection: HEROES_COL, docId: ref.id });

    location.href = "./heroes.html";
  } catch (error) {
    console.error(error);
    msg.textContent = `저장 실패: ${error?.message || error}`;
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
});

