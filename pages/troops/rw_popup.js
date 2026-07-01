import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  Timestamp,
  updateDoc,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { setupRwDnD } from "./rw_dnd.js?v=20260603-rw-tier3";
import { writeAuditLog } from "../../audit.js";

function queryParam(name) {
  return new URLSearchParams(location.search).get(name);
}

async function getRole(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? snap.data().role || "" : "";
}

async function getUserName(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  const data = snap.exists() ? snap.data() : {};
  return data.nickname || data.email || "";
}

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

async function loadRegisteredWeapons() {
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

function renderUi(root) {
  root.innerHTML = `
    <div class="rw-editor-layout">
      <section class="rw-field rw-source-panel">
        <div class="rw-label">등록된 무기 목록</div>
        <div id="rwWeaponPalette" class="weapon-palette"></div>
        <div id="rwWeaponPaletteHint" class="muted">무기를 오른쪽 기준 영역으로 옮겨 넣으세요.</div>
      </section>

      <section class="rw-target-panel">
        <div class="rw-drop-stack">
          <div class="rw-field rw-drop-card">
            <div class="rw-label">1. 코어</div>
            <div class="weapon-dropzone" data-tier="core">
              <div id="rwWeaponCoreList" class="weapon-list"></div>
              <div class="weapon-drop-hint">핵심 조합 무기를 여기로 드래그하세요.</div>
            </div>
          </div>

          <div class="rw-field rw-drop-card">
            <div class="rw-label">2. 좋음</div>
            <div class="weapon-dropzone" data-tier="good">
              <div id="rwWeaponGoodList" class="weapon-list"></div>
              <div class="weapon-drop-hint">추천도가 높은 무기를 여기로 드래그하세요.</div>
            </div>
          </div>

          <div class="rw-field rw-drop-card">
            <div class="rw-label">3. 쓸만함</div>
            <div class="weapon-dropzone" data-tier="usable">
              <div id="rwWeaponUsableList" class="weapon-list"></div>
              <div class="weapon-drop-hint">상황에 따라 쓸만한 무기를 여기로 드래그하세요.</div>
            </div>
          </div>
        </div>
      </section>
    </div>

    <div class="rw-field rw-desc-card">
      <div class="rw-label">설명</div>
      <textarea class="rw-textarea" id="rwDesc" placeholder="추천 이유와 사용 상황을 적어주세요."></textarea>
    </div>

    <div class="rw-actions">
      <button class="rw-btn" type="button" id="rwCancelBtn">닫기</button>
      <button class="rw-btn primary" type="button" id="rwSaveBtn">저장</button>
    </div>
  `;
}

(async () => {
  const collectionName = queryParam("collection");
  const docId = queryParam("id");
  const app = document.getElementById("app");

  if (!collectionName || !docId) {
    app.textContent = "잘못된 접근입니다.";
    return;
  }

  renderUi(app);

  const dnd = setupRwDnD({
    paletteEl: app.querySelector("#rwWeaponPalette"),
    coreEl: app.querySelector("#rwWeaponCoreList"),
    goodEl: app.querySelector("#rwWeaponGoodList"),
    usableEl: app.querySelector("#rwWeaponUsableList"),
    dropzones: Array.from(app.querySelectorAll(".weapon-dropzone")),
    hintEl: app.querySelector("#rwWeaponPaletteHint"),
  });

  dnd.renderPalette(await loadRegisteredWeapons());
  dnd.renderAll();

  app.querySelector("#rwCancelBtn").onclick = () => {
    location.href = `./troops_view.html?id=${encodeURIComponent(docId)}`;
  };

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      app.textContent = "로그인이 필요합니다.";
      return;
    }

    const role = await getRole(user.uid);
    if (!(role === "admin" || role === "party_leader" || role === "master")) {
      app.textContent = "권한이 없습니다.";
      return;
    }

    app.querySelector("#rwSaveBtn").onclick = async () => {
      const selected = dnd.selectedFiles();
      if (!selected.core.length && !selected.good.length && !selected.usable.length) {
        alert("코어, 좋음, 쓸만함 중 하나 이상 무기를 추가하세요.");
        return;
      }

      const payload = {
        rwId: makeRwId(),
        title: "추천 무기",
        tiers: {
          core: selected.core,
          good: selected.good,
          usable: selected.usable,
        },
        desc: (app.querySelector("#rwDesc").value || "").trim(),
        createdAt: Timestamp.now(),
        createdBy: user.uid,
        createdByName: await getUserName(user.uid),
      };

      try {
        await updateDoc(doc(db, collectionName, docId), {
          weaponRecs: arrayUnion(payload),
        });
        await writeAuditLog(`추천무기 저장: ${collectionName}/${docId}`, { type: "update", collection: collectionName, docId });

        window.opener?.postMessage({ type: "rwSaved", docId, payload }, location.origin);
        location.href = `./troops_view.html?id=${encodeURIComponent(docId)}`;
      } catch (error) {
        console.error(error);
        alert(`저장 실패: ${error?.message || error}`);
      }
    };
  });
})();

