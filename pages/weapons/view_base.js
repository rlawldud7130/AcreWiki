import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  doc,
  getDoc,
  deleteDoc,
  collection,
  getDocs,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "../../audit.js";

const COL = "weapons_pages";
const TROOPS_COL = "troops_pages";

function must(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`필수 DOM 누락: #${id}`);
  return el;
}

const titleBox = must("titleBox");
const imageBox = must("imageBox");
const statLine = must("statLine");
const contentBox = must("contentBox");
const editBtn = document.getElementById("editBtn");
const deleteBtn = document.getElementById("deleteBtn");
const usedByWrap = document.getElementById("usedByWrap");
const usedByBox = document.getElementById("usedByBox");

function getIdFromQuery() {
  return new URLSearchParams(location.search).get("id") || "";
}

async function getRole(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? (snap.data().role || "") : "";
}

function statTypeLabel(type) {
  if (type === "atk") return "공격력";
  if (type === "hp") return "체력";
  return "";
}

function getStatTypes(data) {
  const types = Array.isArray(data.statTypes) ? data.statTypes : [];
  const normalized = types
    .map((type) => (type || "").toString().trim())
    .filter((type) => type === "atk" || type === "hp");

  if (normalized.length) return [...new Set(normalized)];

  const legacyType = (data.statType || "").toString().trim();
  return legacyType ? [legacyType] : [];
}

function getStatValue(data, type) {
  const value = data.statValues?.[type];
  const min = Number(value?.min);
  const max = Number(value?.max);
  if (Number.isFinite(min) && Number.isFinite(max)) return { min, max };

  if ((data.statType || "").toString().trim() === type) {
    const legacyMin = Number(data.statMin);
    const legacyMax = Number(data.statMax);
    if (Number.isFinite(legacyMin) && Number.isFinite(legacyMax)) {
      return { min: legacyMin, max: legacyMax };
    }
  }

  return null;
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeFile(value) {
  return safeDecode(value || "").toString().trim();
}

function weaponImageSrc(file) {
  return `/img/weapons/${file.split("/").map((part) => encodeURIComponent(part)).join("/")}`;
}

function troopImageSrc(file) {
  return `/img/troops/${encodeURIComponent(file)}`;
}

function renderWeapon(data) {
  const title = (data.title || "").trim() || "(제목 없음)";
  titleBox.textContent = title;

  const imgFile = normalizeFile(data.imageFile);
  if (imgFile) {
    imageBox.src = weaponImageSrc(imgFile);
    imageBox.alt = title;
    imageBox.style.display = "block";
  } else {
    imageBox.removeAttribute("src");
    imageBox.style.display = "none";
  }

  const lines = getStatTypes(data)
    .map((type) => {
      const value = getStatValue(data, type);
      const label = statTypeLabel(type);
      return value && label ? `${label} [${value.min}-${value.max}]` : "";
    })
    .filter(Boolean);

  if (lines.length) {
    statLine.textContent = lines.join(" / ");
    statLine.style.display = "block";
  } else {
    statLine.textContent = "";
    statLine.style.display = "none";
  }

  contentBox.textContent = (data.content || "").trim();
}

function tiersThatContainWeapon(weaponFile, weaponTiers) {
  const result = [];
  const core = [
    ...(Array.isArray(weaponTiers?.core) ? weaponTiers.core : []),
    ...(Array.isArray(weaponTiers?.required) ? weaponTiers.required : []),
  ].map(normalizeFile);
  const good = Array.isArray(weaponTiers?.good) ? weaponTiers.good.map(normalizeFile) : [];
  const usable = Array.isArray(weaponTiers?.usable) ? weaponTiers.usable.map(normalizeFile) : [];

  if (core.includes(weaponFile)) result.push("코어");
  if (good.includes(weaponFile)) result.push("좋음");
  if (usable.includes(weaponFile)) result.push("쓸만함");

  return result;
}

function tagsFromTroopRecommendations(weaponFile, troopData) {
  const tags = new Set(tiersThatContainWeapon(weaponFile, troopData.weaponTiers));
  const recs = Array.isArray(troopData.weaponRecs) ? troopData.weaponRecs : [];

  recs.forEach((rec) => {
    tiersThatContainWeapon(weaponFile, rec?.tiers).forEach((tag) => tags.add(tag));
  });

  return [...tags];
}

function renderUsedBy(items) {
  if (!usedByWrap || !usedByBox) return;

  usedByBox.innerHTML = "";

  if (!items.length) {
    usedByWrap.style.display = "none";
    return;
  }

  usedByWrap.style.display = "block";

  items.forEach((item) => {
    const link = document.createElement("a");
    link.className = "usedby-chip usedby-chip--img";
    link.href = `../troops/troops_view.html?id=${encodeURIComponent(item.id)}`;

    const img = document.createElement("img");
    img.className = "usedby-img";
    img.alt = item.title || "병종";
    img.loading = "lazy";

    if (item.imageFile) {
      img.src = troopImageSrc(item.imageFile);
    } else {
      img.style.display = "none";
    }

    const badgeRow = document.createElement("div");
    badgeRow.className = "usedby-badges";

    item.tags.forEach((tag) => {
      const badge = document.createElement("span");
      badge.className = `usedby-badge usedby-badge--${tag}`;
      badge.textContent = tag;
      badgeRow.appendChild(badge);
    });

    link.append(img, badgeRow);
    usedByBox.appendChild(link);
  });
}

async function loadUsedByTroops(weaponFile) {
  if (!weaponFile) {
    renderUsedBy([]);
    return;
  }

  const snap = await getDocs(collection(db, TROOPS_COL));
  const matched = [];
  const seen = new Set();

  snap.forEach((item) => {
    const data = item.data();
    const tags = tagsFromTroopRecommendations(weaponFile, data);
    if (!tags.length || seen.has(item.id)) return;
    seen.add(item.id);

    matched.push({
      id: item.id,
      title: (data.title || "").trim(),
      imageFile: normalizeFile(data.imageFile),
      tags,
    });
  });

  matched.sort((a, b) => {
    const aCore = a.tags.includes("코어") ? 0 : 1;
    const bCore = b.tags.includes("코어") ? 0 : 1;
    if (aCore !== bCore) return aCore - bCore;
    return (a.title || "").localeCompare((b.title || ""), "ko");
  });

  renderUsedBy(matched);
}

function renderExclusiveTroop(data) {
  const troop = data.exclusiveTroop;
  if (!troop?.id) {
    renderUsedBy([]);
    return;
  }

  renderUsedBy([{
    id: troop.id,
    title: (troop.title || "").trim(),
    imageFile: normalizeFile(troop.imageFile),
    tags: ["전용"],
  }]);
}

function initActions(id, ref) {
  if (editBtn) editBtn.style.display = "none";
  if (deleteBtn) deleteBtn.style.display = "none";
  if (!editBtn && !deleteBtn) return;

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      if (editBtn) editBtn.style.display = "none";
      if (deleteBtn) deleteBtn.style.display = "none";
      return;
    }

    const role = await getRole(user.uid);
    const canManage = ["admin", "party_leader", "alliance_leader", "master"].includes(role);
    if (editBtn) editBtn.style.display = canManage ? "inline-flex" : "none";
    if (deleteBtn) deleteBtn.style.display = canManage ? "inline-flex" : "none";
    if (!canManage) return;

    if (editBtn) {
      editBtn.onclick = () => {
        location.href = `./weapons_add.html?id=${encodeURIComponent(id)}`;
      };
    }

    if (deleteBtn) {
      deleteBtn.onclick = async () => {
        if (!confirm("정말 삭제할까요? 되돌릴 수 없습니다.")) return;
        await deleteDoc(ref);
        await writeAuditLog(`무기 삭제: ${data.title || id}`, { type: "delete", collection: COL, docId: id });
        location.href = "./weapons.html";
      };
    }
  });
}

async function init() {
  const id = getIdFromQuery();
  if (!id) {
    titleBox.textContent = "잘못된 접근";
    return;
  }

  const ref = doc(db, COL, id);
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    titleBox.textContent = "존재하지 않는 무기";
    return;
  }

  const data = snap.data();
  renderWeapon(data);

  const weaponFile = normalizeFile(data.imageFile);
  if (data.weaponType === "exclusive" || weaponFile.startsWith("exclusive/")) {
    renderExclusiveTroop(data);
  } else {
    await loadUsedByTroops(weaponFile);
  }

  initActions(id, ref);
}

init().catch((error) => {
  console.error(error);
  titleBox.textContent = "로딩 실패";
});
