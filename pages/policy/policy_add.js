import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  collection,
  addDoc,
  updateDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "../../audit.js";

const COL = "policy_pages";
const MANIFEST_URL = "../../img/policy/manifest.json";
const IMG_BASE = "../../img/policy/";
const params = new URLSearchParams(location.search);
const editId = params.get("id") || "";
const isEditMode = Boolean(editId);
let editDocData = null;

const titleInput = document.getElementById("titleInput");
const tierInput = document.getElementById("tierInput");
const contentInput = document.getElementById("contentInput");
const descriptionInput = document.getElementById("descriptionInput");
const imgGrid = document.getElementById("imgGrid");
const selectedThumb = document.getElementById("selectedThumb");
const pickHint = document.getElementById("pickHint");

const saveBtn = document.getElementById("saveBtn");
const cancelBtn = document.getElementById("cancelBtn");
const statusText = document.getElementById("statusText");
const pageTitle = document.querySelector(".admin-page-title");

let currentUser = null;
let currentRole = "";
let selectedFile = "";
let selectedTitle = "";
let manifestFiles = [];
let usedSet = new Set();

function canWriteRole(role) {
  return ["admin", "party_leader", "alliance_leader", "master"].includes(
    (role || "").toString().trim().toLowerCase(),
  );
}

function setStatus(msg){ statusText.textContent = msg || ""; }

async function getRole(uid) {
  const ref = doc(db, "users", uid);
  const snap = await getDoc(ref);
  return snap.exists() ? (snap.data().role || "") : "";
}

function fileToTitle(file){
  // "공성약지.PNG" -> "공성약지"
  return file.replace(/\.[^.]+$/, "");
}

function normalizeFile(v){
  return (v || "").toString().trim();
}

function fileNameFromPath(value) {
  const normalized = normalizeFile(value);
  if (!normalized) return "";
  const file = normalized.split(/[\\/]/).pop() || "";
  try {
    return decodeURIComponent(file);
  } catch {
    return file;
  }
}

function getPolicyImage(data){
  return normalizeFile(data?.image || data?.imageFile || data?.img || data?.["이미지"])
    || fileNameFromPath(data?.imagePath);
}

function getPolicyTier(data){
  return normalizeFile(data?.tier || data?.policyTier || data?.grade);
}

function setSelected(file, options = {}){
  selectedFile = file;
  if (!options.keepTitle) selectedTitle = fileToTitle(file);

  titleInput.value = selectedTitle;

  // 썸네일 갱신
  selectedThumb.innerHTML = "";
  const img = document.createElement("img");
  img.alt = file;
  img.src = IMG_BASE + encodeURIComponent(file);
  selectedThumb.appendChild(img);

  if (pickHint) pickHint.style.display = "none";
}

function renderImages(files){
  imgGrid.innerHTML = "";

  if (!files.length) {
    imgGrid.innerHTML = `<div class="muted">manifest.json에 등록된 파일이 없습니다.</div>`;
    return;
  }

  files.forEach((file) => {
    const currentImage = getPolicyImage(editDocData);
    const isCurrentImage = isEditMode && file === currentImage;
    const isUsed = usedSet.has(file) || (isEditMode && !isCurrentImage);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pa-item" + (isUsed ? " is-used" : "") + (isCurrentImage ? " selected" : "");
    btn.disabled = isUsed;

    const img = document.createElement("img");
    img.alt = file;
    img.loading = "lazy";
    img.src = IMG_BASE + encodeURIComponent(file);

    btn.appendChild(img);

    if (isUsed) {
      const badge = document.createElement("span");
      badge.className = "pa-used-badge";
      badge.textContent = "이미 선택됨";
      btn.appendChild(badge);
    } else {
      btn.addEventListener("click", () => {
        // 선택 ?쒖떆
        [...imgGrid.querySelectorAll(".pa-item")].forEach((b) => b.classList.remove("selected"));
        btn.classList.add("selected");

        setSelected(file);
      });
    }

    imgGrid.appendChild(btn);
  });
}

async function loadManifest(){
  setStatus("이미지 불러오는 중...");
  try{
    const res = await fetch(MANIFEST_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`manifest.json 로드 실패 (${res.status})`);
    const data = await res.json();
    const files = Array.isArray(data.files) ? data.files : [];
    manifestFiles = files;
    renderImages(manifestFiles);
    setStatus("");
  }catch(e){
    console.error(e);
    imgGrid.innerHTML = `<div class="muted">manifest.json을 불러오지 못했습니다. 경로: ${MANIFEST_URL}</div>`;
    setStatus("");
  }
}

function watchUsedPolicies(){
  onSnapshot(query(collection(db, COL)), (snap) => {
    const next = new Set();

    snap.docs.forEach((d) => {
      if (isEditMode && d.id === editId) return;
      const data = d.data() || {};
      const file = getPolicyImage(data);
      if (file) next.add(file);
    });

    usedSet = next;

    if (!isEditMode && selectedFile && usedSet.has(selectedFile)) {
      selectedFile = "";
      selectedTitle = "";
      titleInput.value = "";
      selectedThumb.innerHTML = "";
      if (pickHint) pickHint.style.display = "";
    }

    renderImages(manifestFiles);
  });
}

function fillEditForm(data){
  if (!data) return;

  const imageFile = getPolicyImage(data);
  selectedFile = imageFile;
  selectedTitle = normalizeFile(data.title) || fileToTitle(imageFile);

  if (pageTitle) pageTitle.textContent = "정책 수정";
  if (saveBtn) saveBtn.textContent = "수정 저장";
  if (titleInput) titleInput.value = selectedTitle;
  if (tierInput) tierInput.value = getPolicyTier(data) || "";
  if (contentInput) contentInput.value = normalizeFile(data.content);
  if (descriptionInput) descriptionInput.value = normalizeFile(data.description || data.desc || data.summary);

  if (imageFile) setSelected(imageFile, { keepTitle: true });
}

async function savePolicy(){
  if (!currentUser) return;

  const canWrite = canWriteRole(currentRole);
  if (!canWrite) {
    alert("권한이 없습니다.");
    location.href = "./policy.html";
    return;
  }

  const content = contentInput.value.trim();
  const description = (descriptionInput?.value || "").trim();
  const tier = tierInput.value.trim();

  if (!selectedFile) return alert("이미지를 선택하세요.");
  if (usedSet.has(selectedFile)) return alert("이미 선택된 정책입니다.");
  if (!tier) return alert("정책 등급을 선택하세요.");
  if (!content) return alert("내용을 입력하세요.");

  saveBtn.disabled = true;
  setStatus("저장 중...");

  try{
    const payload = {
      title: selectedTitle,
      tier,
      policyTier: tier,
      grade: tier,
      content,
      description,
      image: selectedFile,
      imagePath: `img/policy/${selectedFile}`,
      updatedAt: serverTimestamp(),
    };

    if (isEditMode) {
      await updateDoc(doc(db, COL, editId), payload);
      await writeAuditLog(`정책 수정: ${payload.title}`, { type: "update", collection: COL, docId: editId });
      location.href = `./policy_view.html?id=${encodeURIComponent(editId)}`;
      return;
    }

    const ref = await addDoc(collection(db, COL), {
      ...payload,
      createdAt: serverTimestamp(),
      createdBy: currentUser.uid,
    });
    await writeAuditLog(`정책 저장: ${payload.title}`, { type: "create", collection: COL, docId: ref.id });

    location.href = "./policy.html";
  }catch(e){
    console.error(e);
    alert(`저장 실패: ${e?.message || e}`);
  }finally{
    saveBtn.disabled = false;
    setStatus("");
  }
}

cancelBtn.addEventListener("click", () => {
  location.href = isEditMode
    ? `./policy_view.html?id=${encodeURIComponent(editId)}`
    : "./policy.html";
});
saveBtn.addEventListener("click", savePolicy);

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  if (!user) {
    alert("로그인이 필요합니다.");
    location.href = "./policy.html";
    return;
  }

  currentRole = await getRole(user.uid);
  const canWrite = canWriteRole(currentRole);
  if (!canWrite) {
    alert("권한이 없습니다.");
    location.href = "./policy.html";
    return;
  }

  // 제목은 사용자가 못 바꿈
  titleInput.readOnly = true;
  titleInput.value = "";

  if (isEditMode) {
    const editSnap = await getDoc(doc(db, COL, editId));
    if (!editSnap.exists()) {
      alert("수정할 정책을 찾을 수 없습니다.");
      location.href = "./policy.html";
      return;
    }
    editDocData = editSnap.data();
  }

  await loadManifest();
  if (isEditMode) fillEditForm(editDocData);
  watchUsedPolicies();
});

