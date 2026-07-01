import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  updateDoc,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "../../audit.js";

const COL = "policy_pages";
const IMG_BASE = "../../img/policy/";

const titleBox = document.getElementById("titleBox");
const contentBox = document.getElementById("contentBox");
const descriptionBox = document.getElementById("descriptionBox");
const imageBox = document.getElementById("imageBox");
const titleMeta = document.getElementById("titleMeta");
const deleteBtn = document.getElementById("deleteBtn");
const editBtn = document.getElementById("editBtn");
const saveEditBtn = document.getElementById("saveEditBtn");
const cancelEditBtn = document.getElementById("cancelEditBtn");
const editBox = document.getElementById("editBox");
const editTierBox = document.getElementById("editTierBox");
const editTier = document.getElementById("editTier");
const editContent = document.getElementById("editContent");

let policyId = "";
let currentData = null;
let canWritePolicy = false;

function getIdFromUrl() {
  return new URLSearchParams(location.search).get("id") || "";
}

function text(value, fallback = "") {
  const normalized = (value ?? "").toString().trim();
  return normalized || fallback;
}

function setTitle(name) {
  titleBox.innerHTML = "";

  const nameEl = document.createElement("span");
  nameEl.className = "t-name";
  nameEl.textContent = name;
  titleBox.appendChild(nameEl);
}

function metaItem(label, value, extraClass = "") {
  const item = document.createElement("div");
  item.className = `meta-dot ${extraClass}`.trim();
  item.innerHTML = `
    <div class="t">
      <div class="k">${label}</div>
      <div class="v">${value || "-"}</div>
    </div>
  `;
  return item;
}

function getTier(data) {
  return text(data?.tier || data?.policyTier || data?.grade, "미정");
}

function tierClass(tier) {
  const key = text(tier).toLowerCase();
  if (key === "e" || key === "-") return "pill-none";
  return ["s", "a", "b", "c", "d", "e"].includes(key) ? `pill-${key}` : "pill-none";
}

function setMeta(data) {
  titleMeta.innerHTML = "";
  const tier = getTier(data);
  titleMeta.appendChild(metaItem("등급", tier, `policy-tier-dot ${tierClass(tier)}`));
}

function policyImageSrc(data) {
  const file = text(data.image);
  if (data.imagePath) return `../../${data.imagePath}`.replace(/^\.\.\/\.\.\//, "../../");
  return file ? `${IMG_BASE}${encodeURIComponent(file)}` : "";
}

function setImage(data) {
  const src = policyImageSrc(data);
  if (!src) {
    imageBox.removeAttribute("src");
    imageBox.style.display = "none";
    return;
  }

  imageBox.src = src;
  imageBox.alt = text(data.title, text(data.image, "정책 이미지"));
  imageBox.style.display = "";
}

async function getRole(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? (snap.data().role || "") : "";
}

function setDescription(data) {
  if (!descriptionBox) return;
  const description = text(data.description || data.desc || data.summary);
  descriptionBox.style.display = description ? "" : "none";

  const descriptionBody = descriptionBox.querySelector(".policy-description") || descriptionBox;
  descriptionBody.textContent = description;
}

async function loadPolicy() {
  policyId = getIdFromUrl();

  if (!policyId) {
    setTitle("잘못된 접근");
    contentBox.textContent = "id 파라미터가 없습니다.";
    return;
  }

  const snap = await getDoc(doc(db, COL, policyId));

  if (!snap.exists()) {
    setTitle("존재하지 않는 정책");
    contentBox.textContent = "";
    return;
  }

  const data = snap.data();
  currentData = data;

  setTitle(text(data.title, "(제목 없음)"));
  setMeta(data);
  setImage(data);
  contentBox.textContent = text(data.content, "(내용 없음)");
  setDescription(data);
}

function bindDelete(canDelete) {
  if (!deleteBtn) return;

  deleteBtn.style.display = canDelete ? "inline-block" : "none";
  deleteBtn.onclick = canDelete
    ? async () => {
        if (!confirm("이 정책 페이지를 삭제할까요? 되돌릴 수 없습니다.")) return;
        await deleteDoc(doc(db, COL, policyId));
        await writeAuditLog(`정책 삭제: ${currentData?.title || policyId}`, { type: "delete", collection: COL, docId: policyId });
        location.href = "./policy.html";
      }
    : null;
}

function setEditMode(enabled) {
  if (!currentData) return;

  contentBox.style.display = enabled ? "none" : "";
  editBox.style.display = enabled ? "" : "none";
  titleMeta.style.display = enabled ? "none" : "";
  editTierBox.style.display = enabled ? "" : "none";

  editBtn.style.display = canWritePolicy && !enabled ? "inline-block" : "none";
  saveEditBtn.style.display = canWritePolicy && enabled ? "inline-block" : "none";
  cancelEditBtn.style.display = canWritePolicy && enabled ? "inline-block" : "none";
  deleteBtn.style.display = canWritePolicy && !enabled ? "inline-block" : "none";

  if (enabled) {
    const tier = getTier(currentData);
    editTier.value = tier === "미정" ? "C" : tier;
    editContent.value = text(currentData.content);
  }
}

async function saveEdit() {
  const tier = editTier.value.trim();
  const content = editContent.value.trim();

  if (!tier) {
    alert("정책 등급을 선택하세요.");
    return;
  }
  if (!content) {
    alert("내용을 입력하세요.");
    return;
  }

  saveEditBtn.disabled = true;

  try {
    await updateDoc(doc(db, COL, policyId), {
      tier,
      policyTier: tier,
      grade: tier,
      content,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(`정책 수정: ${currentData?.title || policyId}`, { type: "update", collection: COL, docId: policyId });
    await loadPolicy();
    setEditMode(false);
  } finally {
    saveEditBtn.disabled = false;
  }
}

editBtn?.addEventListener("click", () => {
  location.href = `./policy_add.html?id=${encodeURIComponent(policyId)}`;
});
cancelEditBtn?.addEventListener("click", () => setEditMode(false));
saveEditBtn?.addEventListener("click", saveEdit);

await loadPolicy();

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    canWritePolicy = false;
    setEditMode(false);
    bindDelete(false);
    return;
  }

  const role = await getRole(user.uid);
  canWritePolicy = ["admin", "party_leader", "alliance_leader", "master"].includes(
    (role || "").toString().trim().toLowerCase(),
  );
  bindDelete(canWritePolicy);
  setEditMode(false);
});
