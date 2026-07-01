import {
  arrayUnion,
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  Timestamp,
  updateDoc,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { setupRwDnD } from "./rw_dnd.js";
import { writeAuditLog } from "../../audit.js";

function makeRwId() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  return `${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function weaponFileOf(data) {
  return (data?.imageFile || data?.img || data?.image || "").toString().trim();
}

function isExclusiveWeapon(data) {
  const file = weaponFileOf(data);
  return data?.weaponType === "exclusive" || file.startsWith("exclusive/");
}

async function loadRegisteredWeapons(db) {
  const snap = await getDocs(query(collection(db, "weapons_pages"), orderBy("createdAt", "desc")));
  return snap.docs
    .map((item) => {
      const data = item.data();
      if (isExclusiveWeapon(data)) return null;
      return {
        id: item.id,
        title: (data.title || "").toString().trim(),
        file: weaponFileOf(data),
      };
    })
    .filter(Boolean)
    .filter((weapon) => weapon.file);
}

function createRwModal() {
  const wrap = document.createElement("div");
  wrap.className = "rw-modal-backdrop";
  wrap.id = "rwModalBackdrop";
  wrap.innerHTML = `
    <div class="rw-modal" role="dialog" aria-modal="true" aria-labelledby="rwModalTitle">
      <div class="rw-modal-head">
        <div class="rw-modal-title" id="rwModalTitle">추천 무기 추가</div>
        <button class="rw-modal-close" type="button" id="rwModalClose" aria-label="?リ린">횞</button>
      </div>

      <div class="rw-modal-body">
        <div class="rw-field">
          <div class="rw-label">1. 필수 무기</div>
          <div class="weapon-dropzone" data-tier="required">
            <div id="rwWeaponRequiredList" class="weapon-list"></div>
            <div class="weapon-drop-hint">필수 무기를 여기로 드래그하세요.</div>
          </div>
        </div>

        <div class="rw-field">
          <div class="rw-label">2. 있으면 좋은 무기</div>
          <div class="weapon-dropzone" data-tier="good">
            <div id="rwWeaponGoodList" class="weapon-list"></div>
            <div class="weapon-drop-hint">있으면 좋은 무기를 여기로 드래그하세요.</div>
          </div>
        </div>

        <div class="rw-field">
          <div class="rw-label">등록된 무기 목록</div>
          <div id="rwWeaponPalette" class="weapon-palette"></div>
          <div id="rwWeaponPaletteHint" class="muted">무기를 드래그해서 원하는 영역에 넣으세요.</div>
        </div>

        <div class="rw-field">
          <div class="rw-label">3. 설명</div>
          <textarea class="rw-textarea" id="rwDesc" placeholder="추천 이유와 사용 상황을 적어주세요."></textarea>
        </div>

        <div class="rw-actions">
          <button class="rw-btn" type="button" id="rwCancelBtn">취소</button>
          <button class="rw-btn primary" type="button" id="rwSaveBtn">저장</button>
        </div>
      </div>
    </div>
  `;

  return wrap;
}

function ensureModalOnBody() {
  let modal = document.getElementById("rwModalBackdrop");
  if (!modal) {
    modal = createRwModal();
    document.body.appendChild(modal);
  }
  return modal;
}

export function bindModalOnce({
  auth,
  db,
  getRole,
  collectionName,
  docId,
  data,
  onSaved,
}) {
  let initialized = false;
  let dnd = null;

  const modal = ensureModalOnBody();
  const closeModal = () => modal.classList.remove("show");

  modal.querySelector("#rwModalClose")?.addEventListener("click", closeModal);
  modal.querySelector("#rwCancelBtn")?.addEventListener("click", closeModal);
  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeModal();
  });

  async function initializeModal() {
    if (initialized) return;
    initialized = true;

    const paletteEl = modal.querySelector("#rwWeaponPalette");
    const hintEl = modal.querySelector("#rwWeaponPaletteHint");
    const requiredEl = modal.querySelector("#rwWeaponRequiredList");
    const goodEl = modal.querySelector("#rwWeaponGoodList");
    const dropzones = Array.from(modal.querySelectorAll(".weapon-dropzone"));

    dnd = setupRwDnD({ paletteEl, requiredEl, goodEl, dropzones, hintEl });
    dnd.renderPalette(await loadRegisteredWeapons(db));
    dnd.renderAll();
  }

  const openModal = async () => {
    await initializeModal();
    modal.querySelector("#rwDesc").value = "";
    dnd.state.required = [];
    dnd.state.good = [];
    dnd.renderAll();
    modal.classList.add("show");
  };

  modal.querySelector("#rwSaveBtn")?.addEventListener("click", async () => {
    const user = auth.currentUser;
    if (!user || !dnd) return;

    const role = await getRole(user.uid);
    if (!(role === "admin" || role === "party_leader" || role === "master")) {
      alert("권한이 없습니다.");
      return;
    }

    const selected = dnd.selectedFiles();
    if (!selected.required.length && !selected.good.length) {
      alert("필수 무기 또는 있으면 좋은 무기를 하나 이상 추가하세요.");
      return;
    }

    const payload = {
      rwId: makeRwId(),
      title: "추천 무기",
      tiers: {
        required: selected.required,
        good: selected.good,
      },
      desc: (modal.querySelector("#rwDesc").value || "").trim(),
      createdAt: Timestamp.now(),
      createdBy: user.uid,
    };

    try {
      await updateDoc(doc(db, collectionName, docId), {
        weaponRecs: arrayUnion(payload),
      });
      await writeAuditLog(`추천무기 저장: ${collectionName}/${docId}`, { type: "update", collection: collectionName, docId });

      data.weaponRecs = Array.isArray(data.weaponRecs) ? data.weaponRecs : [];
      data.weaponRecs.push(payload);
      onSaved?.();
      closeModal();
    } catch (error) {
      console.error(error);
      alert(`저장 실패: ${error?.message || error}`);
    }
  });

  return { openModal, closeModal };
}

