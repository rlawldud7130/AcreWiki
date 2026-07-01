import {
  doc,
  getDoc,
  runTransaction,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { esc } from "./view_utils.js";

function normalizeRecommendationTiers(value) {
  const tiers = value || {};
  return {
    core: Array.isArray(tiers.core)
      ? tiers.core
      : Array.isArray(tiers.required)
        ? tiers.required
        : [],
    good: Array.isArray(tiers.good) ? tiers.good : [],
    usable: Array.isArray(tiers.usable) ? tiers.usable : [],
  };
}

function weaponIconsHtml(files) {
  const items = (files || [])
    .map((file) => {
      const safe = esc(file);
      return `<img class="equip-icon" alt="${safe}" src="/img/weapons/${encodeURIComponent(file)}">`;
    })
    .join("");

  return items || `<span class="muted">없음</span>`;
}

function toMillisSafe(value) {
  if (!value) return 0;
  if (typeof value === "number") return value;
  if (typeof value?.toMillis === "function") return value.toMillis();
  if (typeof value?.seconds === "number") return value.seconds * 1000;
  return 0;
}

async function deleteRecommendation({ db, collectionName, docId, rwId }) {
  const ref = doc(db, collectionName, docId);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("문서를 찾을 수 없습니다.");

    const current = snap.data() || {};
    const list = Array.isArray(current.weaponRecs) ? current.weaponRecs : [];
    tx.update(ref, {
      weaponRecs: list.filter((item) => item?.rwId !== rwId),
    });
  });
}

async function loadAuthorNames(db, list) {
  const entries = await Promise.all(
    [...new Set(list.map((item) => item?.createdBy).filter(Boolean))].map(async (uid) => {
      try {
        const snap = await getDoc(doc(db, "users", uid));
        const user = snap.exists() ? snap.data() : {};
        return [uid, user.nickname || user.email || uid];
      } catch {
        return [uid, uid];
      }
    })
  );

  return Object.fromEntries(entries);
}

export function renderWeaponRecommendations(weaponBox, data, canWrite, authorNames = {}) {
  if (!weaponBox) return;

  const list = Array.isArray(data.weaponRecs) ? data.weaponRecs : [];

  if (!list.length) {
    weaponBox.innerHTML = canWrite
      ? `
        <div class="section-title">
          <span class="section-dot"></span>
          추천무기
          <div class="section-actions">
            <button id="rwAddBtn" class="mini-add-btn" type="button" title="추천무기 추가">+</button>
          </div>
        </div>
      `
      : "";
    return;
  }

  const sorted = [...list].sort((a, b) => toMillisSafe(b?.createdAt) - toMillisSafe(a?.createdAt));
  const prevIdx = Number(weaponBox.dataset.rwIndex || "0");
  const startIdx = Math.min(Math.max(prevIdx, 0), sorted.length - 1);

  weaponBox.innerHTML = `
    <div class="section-title">
      <span class="section-dot"></span>
      추천무기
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

  track.innerHTML = sorted
    .map((item) => {
      const title = (item?.title || "추천 무기").toString();
      const tiers = normalizeRecommendationTiers(item?.tiers);
      const desc = (item?.desc || "").toString().trim();
      const author =
        item?.createdByName ||
        authorNames[item?.createdBy] ||
        (item?.createdBy ? "관리자" : "");

      return `
        <div class="rw-slide">
          <div class="rw-card2" data-rwid="${esc(item?.rwId || "")}">
            <div class="rw-card2-head">
              <div class="rw-card2-title">${esc(title)}</div>
              <div class="rw-head-right">
                <div class="rw-badges">
                  <span class="rw-badge core">코어 ${tiers.core.length}</span>
                  <span class="rw-badge good">좋음 ${tiers.good.length}</span>
                  <span class="rw-badge usable">쓸만함 ${tiers.usable.length}</span>
                </div>
                ${
                  canWrite && item?.rwId
                    ? `<button class="rw-del" type="button" data-rwid="${esc(item.rwId)}" title="추천무기 삭제">삭제</button>`
                    : ""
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

              ${desc ? `<div class="rw-desc">${esc(desc).replace(/\n/g, "<br>")}</div>` : ""}
              ${author ? `<div class="rw-author">추가한 관리자: ${esc(author)}</div>` : ""}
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
  };

  btnL.addEventListener("click", () => {
    idx = (idx - 1 + count) % count;
    sync();
  });

  btnR.addEventListener("click", () => {
    idx = (idx + 1) % count;
    sync();
  });

  carousel.tabIndex = 0;
  carousel.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") btnL.click();
    if (event.key === "ArrowRight") btnR.click();
  });

  sync();
}

export function initRwFeature({
  auth,
  db,
  getRole,
  collectionName,
  docId,
  weaponBox,
  data,
}) {
  let canWriteState = false;
  let authorNames = {};

  async function renderCurrent() {
    const list = Array.isArray(data.weaponRecs) ? data.weaponRecs : [];
    authorNames = await loadAuthorNames(db, list);
    renderWeaponRecommendations(weaponBox, data, canWriteState, authorNames);
    bindAddButton();
    bindDeleteButtons();
  }

  function bindAddButton() {
    const addBtn = weaponBox?.querySelector("#rwAddBtn");
    if (!addBtn || !canWriteState) return;

    const url =
      `./rw_popup.html?collection=${encodeURIComponent(collectionName)}` +
      `&id=${encodeURIComponent(docId)}`;
    const link = document.createElement("a");
    link.id = "rwAddBtn";
    link.className = addBtn.className;
    link.href = url;
    link.title = addBtn.title || "추천무기 추가";
    link.textContent = "+";
    addBtn.replaceWith(link);
  }

  function bindDeleteButtons() {
    weaponBox?.querySelectorAll(".rw-del").forEach((button) => {
      button.addEventListener("click", async () => {
        const rwId = button.dataset.rwid;
        if (!rwId || !canWriteState) return;
        if (!confirm("이 추천무기를 삭제할까요?")) return;

        try {
          await deleteRecommendation({ db, collectionName, docId, rwId });
          data.weaponRecs = (Array.isArray(data.weaponRecs) ? data.weaponRecs : []).filter(
            (item) => item?.rwId !== rwId
          );
          await renderCurrent();
        } catch (error) {
          console.error(error);
          alert(`삭제 실패: ${error?.message || error}`);
        }
      });
    });
  }

  const refresh = async (canWrite) => {
    canWriteState = !!canWrite;
    await renderCurrent();
  };

  return { refresh };
}
