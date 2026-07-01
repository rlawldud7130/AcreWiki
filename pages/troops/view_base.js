// /pages/troops/view_base.js
import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  doc,
  getDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  getDocs,
  limit,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

import {
  esc,
  renderTitle,
  renderTitleMeta,
  renderStats,
  renderGrowthBattle,
  resolveHeroImg,
} from "./view_utils.js?v=20260629_troop_difficulty";

import { initRwFeature } from "./rw_feature.js?v=20260602-rw-author-delete";
import { normalizeTroopImageFile } from "./troop_image_map.js?v=20260603_troop_image_alias";
import { writeAuditLog } from "../../audit.js";

const DIFFICULTY_OPTIONS = [
  ["easy", "쉬움"],
  ["mid", "보통"],
  ["hard", "어려움"],
  ["unused", "쓰지 마세요"],
];

function currentDifficulty(data) {
  return (data?.difficulty || data?.battleDifficulty || "").toString().trim();
}

function renderDifficultyPicker({ metaEl, collectionName, docId, data, canWrite }) {
  if (!metaEl) return;
  metaEl.querySelector(".troop-difficulty-picker")?.remove();
  if (!canWrite) return;

  const wrap = document.createElement("label");
  wrap.className = "troop-difficulty-picker";

  const label = document.createElement("span");
  label.textContent = "전투 난이도";

  const select = document.createElement("select");
  DIFFICULTY_OPTIONS.forEach(([value, text]) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    select.appendChild(option);
  });
  select.value = currentDifficulty(data) || "mid";

  select.addEventListener("change", async () => {
    const nextDifficulty = select.value;
    select.disabled = true;
    try {
      await updateDoc(doc(db, collectionName, docId), { difficulty: nextDifficulty });
      data.difficulty = nextDifficulty;
      renderTitleMeta(metaEl, data);
      renderDifficultyPicker({ metaEl, collectionName, docId, data, canWrite });
    } catch (error) {
      console.error(error);
      alert(`난이도 저장 실패: ${error?.message || error}`);
      select.value = currentDifficulty(data) || "mid";
    } finally {
      select.disabled = false;
    }
  });

  wrap.append(label, select);
  metaEl.appendChild(wrap);
}

// ===== 亦낅슦釉?=====
async function getRole(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? (snap.data().role || "") : "";
}

// ===== 해당 병종 영웅 =====
async function loadHeroesForTroop({ troopId, troopTitle }) {
  const heroesBox = document.getElementById("heroesBox");
  const heroesSection = document.getElementById("heroesSection");
  if (!heroesBox || !heroesSection) return;

  heroesBox.innerHTML = "";
  heroesSection.style.display = "none";

  let snap = null;

  if (troopId) {
    snap = await getDocs(
      query(collection(db, "heroes_pages"), where("troopId", "==", troopId), limit(20))
    );
  }

  if ((!snap || snap.empty) && troopTitle) {
    snap = await getDocs(
      query(collection(db, "heroes_pages"), where("troopName", "==", troopTitle), limit(20))
    );
  }

  if (!snap || snap.empty) {
    heroesSection.style.display = "none";
    return;
  }

  heroesSection.style.display = "";
  const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  heroesBox.innerHTML = rows
    .map((h) => {
      const name = (h.name || h.title || "(이름 없음)").toString();
      const rawImg = h.imageUrl || h.imgUrl || h.imageFile || h.img || h.image || "";
      const img = resolveHeroImg(rawImg);
      const heroHref = `../heroes/heroes_view.html?id=${encodeURIComponent(h.id)}`;

      return `
        <a class="hero-card" href="${heroHref}">
          <div class="hero-thumb">
            ${
              img
                ? `<img src="${esc(img)}" alt="${esc(name)}" loading="lazy" />`
                : `<div class="hero-thumb-ph">NO IMAGE</div>`
            }
          </div>
          <div class="hero-name">${esc(name)}</div>
        </a>
      `;
    })
    .join("");
}

function weaponImageSrc(file) {
  return `/img/weapons/${file.split("/").map((part) => encodeURIComponent(part)).join("/")}`;
}

async function loadExclusiveWeaponForTroop({ troopId }) {
  const imageEl = document.getElementById("imageBox");
  const row = imageEl?.closest(".icon-meta-row");
  if (!row || !troopId) return;

  row.querySelector(".troop-exclusive-weapon")?.remove();

  const snap = await getDocs(
    query(collection(db, "weapons_pages"), where("exclusiveTroopId", "==", troopId), limit(1))
  );
  if (snap.empty) return;

  const weaponDoc = snap.docs[0];
  const weapon = { id: weaponDoc.id, ...weaponDoc.data() };
  const file = (weapon.imageFile || "").toString().trim();
  if (!file) return;

  const link = document.createElement("a");
  link.className = "troop-exclusive-weapon";
  link.href = `../weapons/weapons_view.html?id=${encodeURIComponent(weapon.id)}`;
  link.title = weapon.title ? `전용무기: ${weapon.title}` : "전용무기";

  const img = document.createElement("img");
  img.alt = weapon.title || "전용무기";
  img.src = weaponImageSrc(file);
  img.loading = "lazy";

  link.appendChild(img);
  imageEl.closest(".troop-icon")?.after(link);
}

// ===== 문서 로딩 =====
export async function loadDocToView({ collectionName, titleElId, returnDoc = false }) {
  const deleteBtn = document.getElementById("deleteBtn");
  const editBtn = document.getElementById("editBtn");
  const params = new URLSearchParams(location.search);
  const id = params.get("id");

  const titleEl = document.getElementById(titleElId);
  const titleMeta = document.getElementById("titleMeta");

  const imageEl = document.getElementById("imageBox");
  const statsBox = document.getElementById("statsBox");
  const weaponBox = document.getElementById("weaponBox");

  const growthView = document.getElementById("growthView");
  const battleView = document.getElementById("battleView");

  const clearUI = (msg) => {
    if (titleEl) titleEl.textContent = msg || "";
    if (titleMeta) titleMeta.innerHTML = "";
    if (imageEl) imageEl.style.display = "none";
    if (statsBox) statsBox.innerHTML = "";
    if (weaponBox) weaponBox.innerHTML = "";
    if (growthView) growthView.textContent = "";
    if (battleView) battleView.textContent = "";
  };

  if (!id) {
    clearUI("문서를 찾을 수 없습니다.");
    return returnDoc ? { id: null, data: null } : undefined;
  }

  const snap = await getDoc(doc(db, collectionName, id));
  if (!snap.exists()) {
    clearUI("문서를 찾을 수 없습니다.");
    return returnDoc ? { id, data: null } : undefined;
  }

  const data = snap.data();

  // 기본 화면 렌더링
  renderTitle(titleEl, data);
  renderTitleMeta(titleMeta, data);
  const troopTitle =
    (data.title ?? "").toString().trim() || (titleEl?.textContent ?? "").toString().trim();

  if (imageEl) {
    const file = normalizeTroopImageFile((data.imageFile ?? "").toString().trim());
    if (file) {
      imageEl.src = `/img/troops/${encodeURIComponent(file)}`;
      imageEl.style.display = "block";
    } else {
      imageEl.style.display = "none";
    }
  }

  renderStats(statsBox, data);
  renderGrowthBattle(growthView, battleView, data);
  await loadHeroesForTroop({ troopId: id, troopTitle });
  await loadExclusiveWeaponForTroop({ troopId: id });

  // 추천무기 렌더링과 권한 바인딩
  const rw = initRwFeature({
    auth,
    db,
    getRole,
    collectionName,
    docId: id,
    weaponBox,
    data,
  });

  // 로그인 상태에 따라 추천무기와 수정/삭제 버튼 갱신
  onAuthStateChanged(auth, async (user) => {
    const role = user ? await getRole(user.uid) : "";
    const canWrite = role === "admin" || role === "party_leader" || role === "master";
    const canDelete = canWrite;

    // uid를 넘겨 본인 작성 여부를 확인한다.
    rw.refresh(canWrite, user?.uid || "");
    renderDifficultyPicker({ metaEl: titleMeta, collectionName, docId: id, data, canWrite });

    if (deleteBtn) {
      deleteBtn.style.display = canDelete ? "inline-block" : "none";
      if (canDelete) {
        deleteBtn.onclick = async () => {
          const ok = confirm("정말 삭제할까요? 이 작업은 되돌릴 수 없습니다.");
          if (!ok) return;
          await deleteDoc(doc(db, collectionName, id));
          await writeAuditLog(`병종 삭제: ${data.title || id}`, { type: "delete", collection: collectionName, docId: id });
          location.href = "./troops.html";
        };
      } else {
        deleteBtn.onclick = null;
      }
    }

    if (editBtn) {
      editBtn.style.display = canWrite ? "inline-flex" : "none";
      editBtn.onclick = canWrite
        ? () => {
            location.href = `./troops_add.html?id=${encodeURIComponent(id)}`;
          }
        : null;
    }
  });

  return returnDoc ? { id, data } : undefined;
}

(async () => {
  const titleEl = document.getElementById("titleBox");
  if (!titleEl) return;
  try {
    await loadDocToView({
      collectionName: "troops_pages",
      titleElId: "titleBox",
      returnDoc: false,
    });
  } catch (e) {
    console.error(e);
  }
})();

