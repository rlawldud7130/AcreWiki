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
import { normalizeTroopImageFile, normalizeTroopTitle } from "./troop_image_map.js?v=20260608_troop_image_map_restore";

const COL = "troops_pages";
const params = new URLSearchParams(location.search);
const editId = params.get("id") || "";
const isEditMode = Boolean(editId);
const initialImage = normalizeTroopImageFile((params.get("image") || "").trim());

const addWrap = document.getElementById("addWrap");
const noAccess = document.getElementById("noAccess");
const addForm = document.getElementById("addForm");
const pageTitleEl = document.querySelector(".admin-page-title");
const submitButton = addForm?.querySelector('button[type="submit"]');
const cancelLink = addForm?.querySelector(".admin-secondary");

const growthInput = document.getElementById("growthInput");
const battleInput = document.getElementById("battleInput");
const opFlagInput = document.getElementById("opFlag");
const newbieFlagInput = document.getElementById("newbieFlag");
const tierInput = document.getElementById("tier");
const talentTierInput = document.getElementById("talentTier");
const gridEl = document.getElementById("troopImgGrid");
const imageFileInput = document.getElementById("imageFileInput");
const imgPickHint = document.getElementById("imgPickHint");

const weaponTiers = { core: [], good: [], usable: [] };
let autoTitle = "";
let canSubmit = false;
let editDocData = null;

function normalizeTierValue(value) {
  const tier = (value || "").toString().trim().toUpperCase();
  return tier === "E" ? "EX" : tier;
}

function normalizeStoredTier(value, fallback = "") {
  return normalizeTierValue(value) || fallback;
}

if (tierInput) {
  const label = tierInput.closest(".tier-group")?.querySelector(".difficulty-label");
  if (label) label.textContent = "\uc7ac\ub2a5X \ud2f0\uc5b4";
}

async function getRole(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? (snap.data().role || "") : "";
}

function canWriteRole(role) {
  return ["admin", "party_leader", "alliance_leader", "master"].includes(
    (role || "").toString().trim().toLowerCase(),
  );
}

function setAccess(canWrite) {
  if (addWrap) addWrap.style.display = canWrite ? "block" : "none";
  if (noAccess) noAccess.style.display = canWrite ? "none" : "block";
}

async function fetchUsedTroopImages() {
  const used = new Set();
  const snap = await getDocs(collection(db, COL));
  snap.forEach((item) => {
    if (isEditMode && item.id === editId) return;
    const raw = normalizeTroopImageFile((item.data().imageFile ?? "").toString().trim());
    const file = raw ? decodeURIComponent(raw) : "";
    if (file) used.add(file);
  });
  return used;
}

async function migrateTroopImageAliases() {
  const snap = await getDocs(collection(db, COL));
  const tasks = [];

  snap.forEach((item) => {
    const data = item.data() || {};
    const currentImage = (data.imageFile ?? "").toString().trim();
    const currentTitle = (data.title ?? "").toString().trim();
    const nextImage = normalizeTroopImageFile(currentImage);
    const nextTitle = normalizeTroopTitle(currentTitle);
    const updates = {};

    if (currentImage && nextImage !== currentImage) updates.imageFile = nextImage;
    if (currentTitle && nextTitle !== currentTitle) updates.title = nextTitle;
    if (Object.keys(updates).length) tasks.push(updateDoc(doc(db, COL, item.id), updates));
  });

  await Promise.all(tasks);
}

async function tryListFromDirectory() {
  const res = await fetch("/img/troops/", { cache: "no-store" });
  if (!res.ok) return [];

  const contentType = res.headers.get("content-type") || "";
  const html = await res.text();
  if (!contentType.includes("text/html") && !html.includes("<a")) return [];

  const docEl = new DOMParser().parseFromString(html, "text/html");
  const links = Array.from(docEl.querySelectorAll("a"))
    .map((link) => (link.getAttribute("href") || "").trim())
    .filter((href) => href && !href.startsWith("?") && !href.startsWith("#"));

  return Array.from(new Set(
    links
      .map((href) => href.split("?")[0])
      .filter((href) => href.toLowerCase().endsWith(".png"))
      .map((href) => href.split("/").pop())
      .filter(Boolean),
  ));
}

async function tryListFromManifest() {
  const res = await fetch("/img/troops/manifest.json", { cache: "no-store" });
  if (!res.ok) return [];
  const json = await res.json();

  const files = Array.isArray(json.files) ? json.files : [];
  return files
    .filter((file) => typeof file === "string")
    .filter((file) => file.toLowerCase().endsWith(".png"));
}

function setImageHint(text) {
  if (imgPickHint) imgPickHint.textContent = text;
}

function selectImage(file, fromInitial = false) {
  if (!gridEl || !imageFileInput) return;
  const normalized = normalizeTroopImageFile(file);
  const item = gridEl.querySelector(`.img-item[data-file="${CSS.escape(normalized)}"]`);
  if (!item || item.classList.contains("used")) return;

  gridEl.querySelectorAll(".img-item").forEach((el) => el.classList.remove("selected"));
  item.classList.add("selected");
  imageFileInput.value = normalized;
  autoTitle = normalizeTroopTitle(normalized.replace(/\.png$/i, ""));

  if (!fromInitial) setImageHint(`선택됨: ${normalized} (제목: ${autoTitle})`);
}

function renderImageGrid(files, usedSet) {
  if (!gridEl) return;
  gridEl.innerHTML = "";

  if (!files.length) {
    setImageHint("이미지 목록을 불러올 수 없습니다. (/img/troops/manifest.json 확인)");
    return;
  }

  setImageHint("이미지를 선택해 주세요.");

  files.forEach((file) => {
    const decoded = normalizeTroopImageFile(decodeURIComponent(file));
    const item = document.createElement("div");
    item.className = "img-item";
    item.dataset.file = decoded;

    const isCurrentEditImage =
      isEditMode &&
      normalizeTroopImageFile((editDocData?.imageFile || "").toString()) === decoded;
    const isUsed = usedSet && usedSet.has(decoded);

    if (isEditMode && !isCurrentEditImage) {
      item.classList.add("used");
      item.title = "수정 중에는 병종 이미지를 바꿀 수 없습니다.";
    } else if (isUsed) {
      item.classList.add("used");
      item.title = "이미 다른 병종에서 사용 중인 이미지입니다.";
    }

    const img = document.createElement("img");
    img.alt = decoded;
    img.src = `/img/troops/${encodeURIComponent(decoded)}`;
    item.appendChild(img);

    item.addEventListener("click", () => {
      if (isEditMode || item.classList.contains("used")) return;
      selectImage(decoded);
    });

    gridEl.appendChild(item);
  });

  if (!isEditMode && initialImage) {
    selectImage(initialImage, true);
    if (imageFileInput?.value) setImageHint(`선택됨: ${imageFileInput.value} (제목: ${autoTitle})`);
  }

  if (isEditMode && editDocData?.imageFile) {
    const currentFile = normalizeTroopImageFile(editDocData.imageFile);
    const currentItem = gridEl.querySelector(`.img-item[data-file="${CSS.escape(currentFile)}"]`);
    if (currentItem) {
      currentItem.classList.remove("used");
      currentItem.classList.add("selected");
      if (imageFileInput) imageFileInput.value = currentFile;
      autoTitle = normalizeTroopTitle((editDocData.title || currentFile.replace(/\.png$/i, "")).toString());
      setImageHint(`현재 병종: ${currentFile} (수정 중에는 이미지 변경 불가)`);
    }
  }
}

async function loadTroopImages() {
  try {
    if (!gridEl || !imgPickHint) return;

    setImageHint("이미지 목록 불러오는 중...");
    const usedSet = await fetchUsedTroopImages();
    let files = await tryListFromDirectory();
    if (!files.length) files = await tryListFromManifest();

    renderImageGrid(files, usedSet);
  } catch (error) {
    console.error(error);
    setImageHint("이미지 로드 실패: " + (error?.message || error));
  }
}

function difficultyLabel(value) {
  if (value === "easy") return "쉬움";
  if (value === "mid") return "보통";
  if (value === "hard") return "어려움";
  if (value === "unused") return "쓰지 마세요";
  return "";
}

function initDifficultyButtons() {
  document.querySelectorAll(".difficulty-buttons").forEach((group) => {
    const targetId = group.dataset.target;
    const hiddenInput = document.getElementById(targetId);
    const statusEl = document.getElementById(targetId + "Status");

    group.querySelectorAll(".diff-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        group.querySelectorAll(".diff-btn").forEach((button) => button.classList.remove("selected"));
        btn.classList.add("selected");
        const value = btn.dataset.value;
        if (hiddenInput) hiddenInput.value = value;
        if (statusEl) statusEl.textContent = difficultyLabel(value);
      });
    });
  });
}

function setDifficultyValue(targetId, value) {
  const group = document.querySelector(`.difficulty-buttons[data-target="${targetId}"]`);
  const hiddenInput = document.getElementById(targetId);
  const statusEl = document.getElementById(targetId + "Status");
  const normalized = (value || "").toString().trim();

  if (hiddenInput) hiddenInput.value = normalized;
  if (group) {
    group.querySelectorAll(".diff-btn").forEach((btn) => {
      btn.classList.toggle("selected", btn.dataset.value === normalized);
    });
  }
  if (statusEl) statusEl.textContent = difficultyLabel(normalized);
}

function setInputValue(id, value) {
  const el = document.getElementById(id);
  if (!el) return;
  el.value = value ?? "";
}

function fillEditForm(data) {
  if (!data) return;

  const fixed = data.stats?.fixed || {};
  const levels = data.stats?.levels || {};
  const rage = fixed.rage || {};

  setInputValue("rageInit", rage.init);
  setInputValue("rageMax", rage.max);
  setInputValue("moveRange", fixed.moveRange);
  setInputValue("attackRange", fixed.attackRange);
  setInputValue("foodCost", fixed.foodCost);

  for (let level = 1; level <= 6; level += 1) {
    const row = levels[String(level)] || {};
    setInputValue(`hp${level}`, row.hp);
    setInputValue(`atk${level}`, row.atk);
  }

  setInputValue("tier", normalizeStoredTier(data.tier));
  setInputValue("talentTier", normalizeStoredTier(data.talentTier, normalizeStoredTier(data.tier)));
  setDifficultyValue("farmDifficulty", data.farmDifficulty || "");
  setDifficultyValue("difficulty", data.difficulty || data.battleDifficulty || "");
  if (opFlagInput) opFlagInput.checked = data.op === true || data.isOp === true;
  if (newbieFlagInput) newbieFlagInput.checked = data.newbieRecommended === true || data.newbie === true;
  if (growthInput) growthInput.value = (data.growth || data.content || "").toString();
  if (battleInput) battleInput.value = (data.battle || "").toString();
}

async function loadEditDoc() {
  if (!isEditMode) return null;

  const snap = await getDoc(doc(db, COL, editId));
  if (!snap.exists()) throw new Error("수정할 병종을 찾을 수 없습니다.");

  editDocData = snap.data() || {};
  autoTitle = normalizeTroopTitle((editDocData.title || "").toString());
  if (imageFileInput) imageFileInput.value = normalizeTroopImageFile((editDocData.imageFile || "").toString());

  if (pageTitleEl) pageTitleEl.textContent = "병종 수정";
  if (submitButton) submitButton.textContent = "수정 저장";
  if (cancelLink) cancelLink.href = `./troops_view.html?id=${encodeURIComponent(editId)}`;

  fillEditForm(editDocData);
  return editDocData;
}

function numVal(id) {
  const raw = (document.getElementById(id)?.value || "").trim();
  if (raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function statTextVal(id) {
  const value = (document.getElementById(id)?.value || "").trim();
  return value === "" ? null : value;
}

function buildStats() {
  const rageInit = numVal("rageInit");
  const rageMax = numVal("rageMax");

  const fixed = {
    rage: (rageInit != null || rageMax != null)
      ? { init: rageInit ?? 0, max: rageMax ?? 0 }
      : null,
    moveRange: numVal("moveRange"),
    attackRange: numVal("attackRange"),
    foodCost: numVal("foodCost"),
  };

  const levels = {};
  for (let level = 1; level <= 6; level += 1) {
    levels[String(level)] = {
      hp: statTextVal(`hp${level}`),
      atk: statTextVal(`atk${level}`),
    };
  }

  return { fixed, levels };
}

function textVal(id) {
  return (document.getElementById(id)?.value || "").trim();
}

function buildPayload(user) {
  const imageFile = normalizeTroopImageFile((imageFileInput?.value || "").trim());
  const title = normalizeTroopTitle(autoTitle || imageFile.replace(/\.png$/i, ""));

  const payload = {
    title,
    imageFile,
    tier: normalizeTierValue(textVal("tier")),
    talentTier: normalizeTierValue(textVal("talentTier")),
    farmDifficulty: textVal("farmDifficulty"),
    difficulty: textVal("difficulty"),
    op: opFlagInput?.checked === true,
    newbieRecommended: newbieFlagInput?.checked === true,
    growth: (growthInput?.value || "").trim(),
    battle: (battleInput?.value || "").trim(),
    content: (growthInput?.value || "").trim(),
    stats: buildStats(),
    weaponTiers,
    updatedAt: serverTimestamp(),
  };

  if (!isEditMode) {
    payload.createdAt = serverTimestamp();
    payload.createdBy = user?.uid || "";
  }

  return payload;
}

function validatePayload(payload) {
  if (!payload.imageFile) return "병종 이미지를 선택해 주세요.";
  if (!payload.title) return "병종 제목을 만들 수 없습니다. 이미지를 다시 선택해 주세요.";
  if (!payload.tier) return "티어를 선택해 주세요.";
  if (!payload.farmDifficulty) return "파밍 난이도를 선택해 주세요.";
  if (!payload.difficulty) return "난이도를 선택해 주세요.";
  return "";
}

function initSubmit(user) {
  if (!addForm || addForm.dataset.ready === "true") return;
  addForm.dataset.ready = "true";

  addForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!canSubmit) return;

    const submitBtn = addForm.querySelector('button[type="submit"]');
    const payload = buildPayload(user);
    const error = validatePayload(payload);
    if (error) {
      alert(error);
      return;
    }
    if (!payload.talentTier) {
      alert("\uc7ac\ub2a5O \ud2f0\uc5b4\ub97c \uc120\ud0dd\ud574 \uc8fc\uc138\uc694.");
      return;
    }

    try {
      canSubmit = false;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "저장 중...";
      }

      if (isEditMode) {
        await updateDoc(doc(db, COL, editId), payload);
        await writeAuditLog(`병종 수정: ${payload.title}`, { type: "update", collection: COL, docId: editId });
        location.href = `./troops_view.html?id=${encodeURIComponent(editId)}`;
      } else {
        const ref = await addDoc(collection(db, COL), payload);
        await writeAuditLog(`병종 저장: ${payload.title}`, { type: "create", collection: COL, docId: ref.id });
        location.href = `./troops_view.html?id=${encodeURIComponent(ref.id)}`;
      }
    } catch (error) {
      console.error(error);
      alert(`저장 실패: ${error?.message || error}`);
      canSubmit = true;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = isEditMode ? "수정 저장" : "병종 등록";
      }
    }
  });
}

onAuthStateChanged(auth, async (user) => {
  try {
    if (!user) {
      setAccess(false);
      return;
    }

    const role = await getRole(user.uid);
    const canWrite = canWriteRole(role);
    setAccess(canWrite);
    if (!canWrite) return;

    canSubmit = true;
    await migrateTroopImageAliases();
    initDifficultyButtons();
    await loadEditDoc();
    await loadTroopImages();
    initSubmit(user);
  } catch (error) {
    console.error(error);
    setImageHint("초기화 실패: " + (error?.message || error));
  }
});
