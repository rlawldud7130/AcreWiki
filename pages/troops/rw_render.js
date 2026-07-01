// /pages/troops/rw_feature.js
import {
  doc,
  runTransaction,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { esc } from "./view_utils.js";

/* =========================
   helpers
   ========================= */
function normalizeTierObj(v) {
  const t = v || {};
  return {
    core: Array.isArray(t.core) ? t.core : [],
    good: Array.isArray(t.good) ? t.good : [],
    usable: Array.isArray(t.usable) ? t.usable : [],
  };
}

function weaponIconsHtml(arr) {
  const items = (arr || [])
    .map((file) => {
      const safe = esc(file);
      return `<img class="equip-icon" alt="${safe}" src="/img/weapons/${safe}">`;
    })
    .join("");
  return items || `<span class="muted">없음</span>`;
}

function toMillisSafe(v) {
  if (!v) return 0;
  if (typeof v === "number") return v;
  if (typeof v?.toMillis === "function") return v.toMillis();
  if (typeof v?.seconds === "number") return v.seconds * 1000;
  return 0;
}

/* =========================
   delete (transaction)
   ========================= */
async function deleteRwItemTx({ db, collectionName, docId, rwId }) {
  const ref = doc(db, collectionName, docId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("문서를 찾을 수 없습니다.");

    const data = snap.data() || {};
    const list = Array.isArray(data.weaponRecs) ? data.weaponRecs : [];
    const next = list.filter((x) => x?.rwId !== rwId);

    tx.update(ref, { weaponRecs: next });
  });
}

/* =========================
   render (carousel + delete button)
   - currentUid로 만든 사람 여부를 확인
   ========================= */
export function renderWeaponRecommendations(weaponBox, data, canWrite, currentUid) {
  if (!weaponBox) return;

  const list = Array.isArray(data.weaponRecs) ? data.weaponRecs : [];

  // 데이터가 없고 권한이 없으면 섹션을 숨기고, 권한이 있으면 헤더와 추가 버튼만 표시한다.
  if (!list.length) {
    if (!canWrite) {
      weaponBox.innerHTML = "";
      return;
    }
    weaponBox.innerHTML = `
      <div class="section-title">
        <span class="section-dot"></span>
        추천 무기
        <div class="section-actions">
          <button id="rwAddBtn" class="mini-add-btn" type="button" title="추천무기 추가">+</button>
        </div>
      </div>
    `;
    return;
  }

  // 최신순
  const sorted = [...list].sort((a, b) => toMillisSafe(b?.createdAt) - toMillisSafe(a?.createdAt));

  // 캐러셀 인덱스 유지
  const prevIdx = Number(weaponBox.dataset.rwIndex || "0");
  const startIdx = Math.min(Math.max(prevIdx, 0), sorted.length - 1);

  weaponBox.innerHTML = `
    <div class="section-title">
      <span class="section-dot"></span>
      추천 무기
      <div class="section-actions">
        <button id="rwAddBtn" class="mini-add-btn" type="button" ${canWrite ? "" : "disabled"} title="추천무기 추가">+</button>
      </div>
    </div>

    <div class="rw-carousel" data-count="${sorted.length}">
      <div class="rw-viewport">
        <div class="rw-track"></div>
      </div>

      <div class="rw-nav-row">
        <button class="rw-nav left" type="button" aria-label="이전">‹</button>
        <div class="rw-indicator">
          <span class="rw-cur"></span> / <span class="rw-total"></span>
        </div>
        <button class="rw-nav right" type="button" aria-label="다음">›</button>
      </div>
    </div>
  `;

  const track = weaponBox.querySelector(".rw-track");
  const carousel = weaponBox.querySelector(".rw-carousel");
  const btnL = weaponBox.querySelector(".rw-nav.left");
  const btnR = weaponBox.querySelector(".rw-nav.right");
  const curEl = weaponBox.querySelector(".rw-cur");
  const totalEl = weaponBox.querySelector(".rw-total");

  if (!track || !carousel || !btnL || !btnR || !curEl || !totalEl) return;

  const canDeleteItem = (it) => {
    // rwId가 없는 기존 데이터는 안전하게 삭제 버튼을 숨긴다.
    if (!it?.rwId) return false;
    if (canWrite) return true; // admin/master
    if (!currentUid) return false;
    return it?.createdBy && it.createdBy === currentUid; // 만든 사람
  };

  track.innerHTML = sorted
    .map((it) => {
      const title = (it?.title || "(제목 없음)").toString();
      const tiers = normalizeTierObj(it?.tiers);

      const desc = (it?.desc || "").toString().trim();

      return `
        <div class="rw-slide">
          <div class="rw-card2" data-rwid="${esc(it?.rwId || "")}">
            <div class="rw-card2-head">
              <div class="rw-card2-title">${esc(title)}</div>

              <div class="rw-head-right">
                <div class="rw-badges">
                  ${badge("core", "코어", tiers.core.length)}
                  ${badge("good", "좋음", tiers.good.length)}
                  ${badge("usable", "쓸만함", tiers.usable.length)}
                </div>

                ${
                  canDeleteItem(it)
                    ? `<button class="rw-del" type="button" data-rwid="${esc(it.rwId)}" title="삭제">삭제</button>`
                    : ``
                }
              </div>
            </div>

            <div class="rw-card2-body">
              <div class="equip-row rw-equip core">
                <div class="equip-label">코어</div>
                <div class="equip-icons">${weaponIconsHtml(tiers.core)}</div>
              </div>

              <div class="equip-row rw-equip good">
                <div class="equip-label">좋음</div>
                <div class="equip-icons">${weaponIconsHtml(tiers.good)}</div>
              </div>

              <div class="equip-row rw-equip usable">
                <div class="equip-label">쓸만함</div>
                <div class="equip-icons">${weaponIconsHtml(tiers.usable)}</div>
              </div>

              ${
                desc
                  ? `
                <div class="rw-desc">
                  <div class="d">${esc(desc)}</div>
                </div>
              `
                  : ""
              }
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  let idx = startIdx;
  const count = sorted.length;

  const sync = () => {
    weaponBox.dataset.rwIndex = String(idx);
    track.style.transform = `translateX(-${idx * 100}%)`;
    curEl.textContent = String(idx + 1);
    totalEl.textContent = String(count);

    const single = count <= 1;
    btnL.disabled = single;
    btnR.disabled = single;
    btnL.style.opacity = single ? ".45" : "";
    btnR.style.opacity = single ? ".45" : "";
  };

  // 캐러셀 이벤트 중복 방지
  if (!carousel.__rwNavBound) {
    carousel.__rwNavBound = true;

    btnL.addEventListener("click", () => {
      idx = (idx - 1 + count) % count;
      sync();
    });
    btnR.addEventListener("click", () => {
      idx = (idx + 1) % count;
      sync();
    });

    carousel.tabIndex = 0;
    carousel.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") btnL.click();
      if (e.key === "ArrowRight") btnR.click();
    });
  }

  sync();
}

/* =========================
   init (popup add + delete permission)
   - initRwFeature export 제공
   ========================= */
export function initRwFeature({ auth, db, getRole, collectionName, docId, weaponBox, data }) {
  const ctx = {
    canWrite: false,
    uid: "",
  };

  function openAddPopup() {
    // 로그인과 권한은 popup에서 최종 확인하지만 여기서도 1차 방어한다.
    if (!ctx.uid) return;

    const url =
      `./rw_popup.html?collection=${encodeURIComponent(collectionName)}&id=${encodeURIComponent(docId)}`;

    // 작은 팝업창으로 추천무기 등록 화면을 연다.
    const w = 980;
    const h = 820;
    const left = Math.max(0, (window.screenX || 0) + (window.outerWidth - w) / 2);
    const top = Math.max(0, (window.screenY || 0) + (window.outerHeight - h) / 2);

    window.open(
      url,
      "rwPopup",
      `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes`
    );
  }

  function bindAddBtnOnce() {
    const btn = weaponBox?.querySelector("#rwAddBtn");
    if (!btn || btn.__bound) return;
    btn.__bound = true;
    btn.addEventListener("click", async () => {
      const user = auth.currentUser;
      if (!user) return;

      const role = await getRole(user.uid);
      const ok = role === "admin" || role === "party_leader" || role === "master";
      if (!ok) return;

      openAddPopup();
    });
  }

  // 삭제 이벤트는 weaponBox에 한 번만 바인딩한다.
  if (!weaponBox.__rwDelBound) {
    weaponBox.__rwDelBound = true;

    weaponBox.addEventListener("click", async (e) => {
      const btn = e.target?.closest?.(".rw-del");
      if (!btn) return;

      const rwId = btn.dataset.rwid;
      if (!rwId) return;

      const user = auth.currentUser;
      if (!user) return;

      // 권한 확인
      const role = await getRole(user.uid);
      const isAdmin = role === "admin" || role === "party_leader" || role === "master";

      const item = (Array.isArray(data.weaponRecs) ? data.weaponRecs : []).find((x) => x?.rwId === rwId);
      const isOwner = item?.createdBy && item.createdBy === user.uid;

      if (!(isAdmin || isOwner)) {
        alert("삭제 권한이 없습니다.");
        return;
      }

      const ok = confirm("추천무기를 삭제할까요? 이 작업은 되돌릴 수 없습니다.");
      if (!ok) return;

      try {
        await deleteRwItemTx({ db, collectionName, docId, rwId });

        // 로컬 데이터 반영 후 재렌더링
        data.weaponRecs = (Array.isArray(data.weaponRecs) ? data.weaponRecs : []).filter((x) => x?.rwId !== rwId);
        renderWeaponRecommendations(weaponBox, data, ctx.canWrite, ctx.uid);
        bindAddBtnOnce();
      } catch (err) {
        console.error(err);
        alert("삭제 실패: " + (err?.message || err));
      }
    });
  }

  // popup 저장 메시지는 init에서 한 번만 처리한다.
  if (!window.__rwMsgBound) {
    window.__rwMsgBound = true;

    window.addEventListener("message", (e) => {
      if (e.origin !== location.origin) return;
      const msg = e.data || {};
      if (msg.type !== "rwSaved") return;
      if (msg.docId !== docId) return;

      data.weaponRecs = Array.isArray(data.weaponRecs) ? data.weaponRecs : [];
      data.weaponRecs.push(msg.payload);

      renderWeaponRecommendations(weaponBox, data, ctx.canWrite, ctx.uid);
      bindAddBtnOnce();
    });
  }

  const refresh = (canWrite, uid) => {
    ctx.canWrite = !!canWrite;
    ctx.uid = uid || "";

    renderWeaponRecommendations(weaponBox, data, ctx.canWrite, ctx.uid);
    bindAddBtnOnce();
  };

  return { refresh };
}

