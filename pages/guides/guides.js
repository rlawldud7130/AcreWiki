import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "../../audit.js";

const API_URL = "./guides_api.php";
const FALLBACK_THUMB = "../../img/main.png";

const addToggleBtn = document.getElementById("addToggleBtn");
const guideForm = document.getElementById("guideForm");
const titleInput = document.getElementById("titleInput");
const labelTextInput = document.getElementById("labelTextInput");
const labelColorInput = document.getElementById("labelColorInput");
const labelPreview = document.getElementById("labelPreview");
const addTextBlockBtn = document.getElementById("addTextBlockBtn");
const addImageBlockBtn = document.getElementById("addImageBlockBtn");
const polishGuideBtn = document.getElementById("polishGuideBtn");
const editorBlocks = document.getElementById("editorBlocks");
const cancelBtn = document.getElementById("cancelBtn");
const saveBtn = document.getElementById("saveBtn");
const statusText = document.getElementById("statusText");
const guideList = document.getElementById("guideList");
const emptyText = document.getElementById("emptyText");

let blockSeq = 0;
let canManageGuides = false;
let guideItems = [];
let isWritingGuide = false;
let editingGuideId = "";
let currentUser = null;
let currentUserData = null;
const requestedEditId = new URLSearchParams(location.search).get("edit") || "";
let requestedEditHandled = false;

async function getUserData(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? snap.data() : null;
}

function isWriteRole(role) {
  return ["admin", "party_leader", "alliance_leader", "master"].includes(
    (role || "").toString().trim().toLowerCase(),
  );
}

function displayName() {
  return currentUserData?.nickname || currentUser?.displayName || currentUser?.email || "관리자";
}

function setStatus(text = "") {
  if (statusText) statusText.textContent = text;
}

function guideAssetUrl(src) {
  const value = (src || "").toString().trim();
  if (!value) return "";
  if (/^(https?:)?\/\//i.test(value) || value.startsWith("data:")) return value;
  if (value.startsWith("./") || value.startsWith("../")) return value;
  return value;
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function normalizeLabelText(value) {
  return Array.from((value || "").toString().trim()).slice(0, 5).join("");
}

function normalizeLabelColor(value) {
  const color = (value || "").toString().trim();
  return /^#[0-9a-f]{6}$/i.test(color) ? color : "#8B6B42";
}

function contrastTextColor(hex) {
  const color = normalizeLabelColor(hex).slice(1);
  const r = parseInt(color.slice(0, 2), 16);
  const g = parseInt(color.slice(2, 4), 16);
  const b = parseInt(color.slice(4, 6), 16);
  return ((r * 299 + g * 587 + b * 114) / 1000) >= 150 ? "#2C2C2C" : "#FFF8EA";
}

function applyGuideLabel(el, text, color) {
  const label = normalizeLabelText(text);
  if (!el || !label) return false;
  const bg = normalizeLabelColor(color);
  el.textContent = label;
  el.style.backgroundColor = bg;
  el.style.color = contrastTextColor(bg);
  return true;
}

function renderGuideLabel(item) {
  const label = document.createElement("span");
  label.className = "guide-label-badge";
  return applyGuideLabel(label, item.labelText, item.labelColor) ? label : null;
}

function syncLabelPreview() {
  if (!labelPreview) return;
  const label = normalizeLabelText(labelTextInput?.value || "");
  if (!label) {
    labelPreview.hidden = true;
    labelPreview.textContent = "";
    return;
  }
  applyGuideLabel(labelPreview, label, labelColorInput?.value || "");
  labelPreview.hidden = false;
}

async function readJsonResponse(res) {
  const body = (await res.text()).replace(/^\uFEFF+/, "");
  try {
    return JSON.parse(body);
  } catch {
    return {
      ok: false,
      error: body.trim()
        ? `서버가 JSON이 아닌 응답을 보냈습니다.\n${body.trim().slice(0, 700)}`
        : "서버 응답이 비어 있습니다.",
    };
  }
}

async function apiRequest(url, options = {}) {
  const res = await fetch(url, { cache: "no-store", ...options });
  const data = await readJsonResponse(res);
  if (!res.ok || data?.ok === false) {
    const detail = data?.debug ? `\n\n${JSON.stringify(data.debug, null, 2)}` : "";
    throw new Error(`${data?.error || "요청에 실패했습니다."}${detail}`);
  }
  return data;
}

function setAdminUi(canWrite) {
  canManageGuides = canWrite;
  if (!canWrite) {
    isWritingGuide = false;
    editingGuideId = "";
  }

  [addTextBlockBtn, addImageBlockBtn, polishGuideBtn, cancelBtn, saveBtn].forEach((btn) => {
    if (btn) btn.disabled = !canWrite;
  });

  syncGuideWritingUi();
}

function syncGuideWritingUi() {
  if (guideForm) {
    guideForm.hidden = !isWritingGuide;
    guideForm.style.display = isWritingGuide ? "grid" : "none";
  }

  if (guideList) guideList.style.display = isWritingGuide ? "none" : "";
  if (emptyText) emptyText.style.display = isWritingGuide || guideItems.length ? "none" : "block";

  if (addToggleBtn) {
    const showButton = canManageGuides && !isWritingGuide;
    addToggleBtn.hidden = !showButton;
    addToggleBtn.setAttribute("aria-hidden", showButton ? "false" : "true");
    addToggleBtn.tabIndex = showButton ? 0 : -1;
    addToggleBtn.style.display = showButton ? "flex" : "none";
  }

  if (saveBtn) saveBtn.textContent = editingGuideId ? "수정 저장" : "저장";
}

function setGuideWritingMode(active) {
  isWritingGuide = !!active && canManageGuides;
  syncGuideWritingUi();
}

function createBlock(type, data = {}) {
  const block = document.createElement("section");
  block.className = `guide-editor-block guide-${type}-block`;
  block.dataset.type = type;
  block.dataset.key = `block_${blockSeq++}`;
  if (data.src) block.dataset.src = data.src;

  const head = document.createElement("div");
  head.className = "guide-editor-block-head";

  const label = document.createElement("strong");
  label.textContent = type === "text" ? "글" : "이미지";

  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "삭제";
  remove.addEventListener("click", () => block.remove());

  head.append(label, remove);
  block.appendChild(head);

  if (type === "text") {
    const textarea = document.createElement("textarea");
    textarea.rows = 7;
    textarea.placeholder = "내용을 입력하세요.";
    textarea.value = data.text || "";
    block.appendChild(textarea);
  } else {
    if (data.src) {
      const keepLabel = document.createElement("div");
      keepLabel.className = "guide-existing-image-label";
      keepLabel.textContent = "기존 이미지";
      block.appendChild(keepLabel);
    }

    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";

    const preview = document.createElement("img");
    preview.className = "guide-image-preview";
    preview.alt = "이미지 미리보기";
    preview.hidden = !data.src;
    if (data.src) preview.src = guideAssetUrl(data.src);

    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) {
        if (data.src) {
          preview.src = guideAssetUrl(data.src);
          preview.hidden = false;
        } else {
          preview.hidden = true;
          preview.removeAttribute("src");
        }
        return;
      }
      preview.src = URL.createObjectURL(file);
      preview.hidden = false;
    });

    block.append(input, preview);
  }

  editorBlocks.appendChild(block);
  return block;
}

function ensureInitialBlock() {
  if (!editorBlocks.children.length) createBlock("text");
}

function resetEditor() {
  editingGuideId = "";
  titleInput.value = "";
  if (labelTextInput) labelTextInput.value = "";
  if (labelColorInput) labelColorInput.value = "#8B6B42";
  syncLabelPreview();
  editorBlocks.innerHTML = "";
  createBlock("text");
  syncGuideWritingUi();
}

function collectTextBlocks() {
  return Array.from(editorBlocks.querySelectorAll(".guide-editor-block"))
    .filter((block) => block.dataset.type === "text")
    .map((block) => ({
      element: block,
      text: block.querySelector("textarea")?.value.trim() || "",
    }));
}

function applyPolishedGuide(data) {
  if (data?.title) titleInput.value = data.title;

  const polishedBlocks = Array.isArray(data?.blocks)
    ? data.blocks.filter((block) => block?.type === "text" && String(block.text || "").trim())
    : [];
  const mergedText = polishedBlocks.length
    ? polishedBlocks.map((block) => String(block.text || "").trim()).join("\n\n")
    : String(data?.content || "").trim();
  if (!mergedText) return;

  const textBlocks = collectTextBlocks();
  if (!textBlocks.length) {
    createBlock("text", { text: mergedText });
    return;
  }

  const firstTextarea = textBlocks[0].element.querySelector("textarea");
  if (firstTextarea) firstTextarea.value = mergedText;
  textBlocks.slice(1).forEach((entry) => entry.element.remove());
}

function loadGuideIntoEditor(item) {
  editingGuideId = item.id || "";
  titleInput.value = item.title || "";
  if (labelTextInput) labelTextInput.value = normalizeLabelText(item.labelText || "");
  if (labelColorInput) labelColorInput.value = normalizeLabelColor(item.labelColor || "");
  syncLabelPreview();
  editorBlocks.innerHTML = "";

  const blocks = normalizeBlocks(item);
  blocks.forEach((block) => {
    if (block.type === "text") createBlock("text", { text: block.text || "" });
    if (block.type === "image") createBlock("image", { src: block.src || "" });
  });

  ensureInitialBlock();
  setGuideWritingMode(true);
  guideForm?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function openRequestedGuideEditor() {
  if (requestedEditHandled || !requestedEditId || !canManageGuides || !guideItems.length) return;
  const item = guideItems.find((guide) => String(guide.id || "") === requestedEditId);
  if (!item) return;
  requestedEditHandled = true;
  history.replaceState(null, "", location.pathname);
  loadGuideIntoEditor(item);
}

function normalizeBlocks(item) {
  if (Array.isArray(item.blocks) && item.blocks.length) return item.blocks;
  const blocks = [];
  if (item.thumbnail) blocks.push({ type: "image", src: item.thumbnail });
  if (item.content) blocks.push({ type: "text", text: item.content });
  return blocks;
}

function getSummary(item) {
  if (item.content) return item.content;
  const textBlock = normalizeBlocks(item).find((block) => block.type === "text" && block.text);
  return textBlock?.text || "";
}

function sortGuides(items) {
  return [...items].sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
}

function authorText(item) {
  return item.authorName ? `작성자 ${item.authorName}` : "작성자 미상";
}

function renderGuides(items) {
  guideList.innerHTML = "";
  emptyText.textContent = "등록된 공략이 없습니다.";

  items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "guide-card";

    const link = document.createElement("a");
    link.className = "guide-card-link";
    link.href = `./guides_view.html?id=${encodeURIComponent(item.id)}`;

    const thumb = document.createElement("img");
    thumb.className = "guide-thumb";
    thumb.alt = item.title || "공략 이미지";
    thumb.src = guideAssetUrl(item.thumbnail) || FALLBACK_THUMB;

    const body = document.createElement("div");
    body.className = "guide-card-body";

    const meta = document.createElement("div");
    meta.className = "guide-source";
    meta.textContent = [
      formatDate(item.createdAt),
      authorText(item),
      `조회 ${Math.max(0, Number(item.views) || 0).toLocaleString("ko-KR")}`,
    ].filter(Boolean).join(" · ");

    const title = document.createElement("h3");
    title.className = "guide-title";
    title.textContent = item.title || "공략";

    const content = document.createElement("p");
    content.className = "guide-content";
    content.textContent = getSummary(item);

    const label = renderGuideLabel(item);
    const titleWrap = document.createElement("div");
    titleWrap.className = "guide-title-wrap";
    if (label) titleWrap.append(label);
    titleWrap.append(title);
    body.append(meta, titleWrap, content);
    link.append(thumb, body);
    card.append(link);
    guideList.appendChild(card);
  });

  syncGuideWritingUi();
}

async function loadGuides() {
  try {
    const data = await apiRequest(`${API_URL}?action=list&v=${Date.now()}`);
    guideItems = sortGuides(Array.isArray(data.items) ? data.items : []);
    renderGuides(guideItems);
    openRequestedGuideEditor();
  } catch (error) {
    console.error(error);
    guideItems = [];
    guideList.innerHTML = "";
    emptyText.textContent = "공략을 불러올 수 없습니다.";
    syncGuideWritingUi();
  }
}

addToggleBtn?.addEventListener("click", () => {
  if (!canManageGuides || !guideForm) return;
  resetEditor();
  setGuideWritingMode(true);
});

addTextBlockBtn?.addEventListener("click", () => createBlock("text"));
addImageBlockBtn?.addEventListener("click", () => createBlock("image"));
polishGuideBtn?.addEventListener("click", async () => {
  if (!canManageGuides) return;

  const title = titleInput.value.trim();
  const blocks = collectTextBlocks()
    .map((entry) => ({ type: "text", text: entry.text }))
    .filter((block) => block.text);

  if (!title && !blocks.length) {
    alert("AI로 다듬을 제목이나 본문을 먼저 입력하세요.");
    return;
  }

  const form = new FormData();
  form.append("action", "polish");
  form.append("title", title);
  form.append("blocks", JSON.stringify(blocks));

  polishGuideBtn.disabled = true;
  saveBtn.disabled = true;
  setStatus("AI가 공략을 다듬는 중...");

  try {
    const data = await apiRequest(API_URL, { method: "POST", body: form });
    applyPolishedGuide(data.guide || data);
    setStatus("AI 다듬기가 적용되었습니다.");
  } catch (error) {
    console.error(error);
    alert(error.message || "AI 다듬기에 실패했습니다.");
    setStatus("");
  } finally {
    polishGuideBtn.disabled = !canManageGuides;
    saveBtn.disabled = !canManageGuides;
  }
});
cancelBtn?.addEventListener("click", () => {
  resetEditor();
  setGuideWritingMode(false);
});

labelTextInput?.addEventListener("input", () => {
  labelTextInput.value = normalizeLabelText(labelTextInput.value);
  syncLabelPreview();
});
labelColorInput?.addEventListener("input", syncLabelPreview);

guideForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!canManageGuides) return;

  const title = titleInput.value.trim();
  if (!title) {
    alert("제목을 입력하세요.");
    return;
  }

  const blocks = [];
  const form = new FormData();
  form.append("action", editingGuideId ? "update" : "create");
  if (editingGuideId) form.append("id", editingGuideId);
  form.append("title", title);
  form.append("labelText", normalizeLabelText(labelTextInput?.value || ""));
  form.append("labelColor", normalizeLabelColor(labelColorInput?.value || ""));
  form.append("authorUid", currentUser?.uid || "");
  form.append("authorName", displayName());
  form.append("authorEmail", currentUser?.email || "");

  for (const block of editorBlocks.querySelectorAll(".guide-editor-block")) {
    const type = block.dataset.type;
    const key = block.dataset.key;

    if (type === "text") {
      const text = block.querySelector("textarea")?.value.trim() || "";
      if (text) blocks.push({ type: "text", text });
      continue;
    }

    if (type === "image") {
      const file = block.querySelector("input[type='file']")?.files?.[0];
      if (file) {
        if (!file.type.startsWith("image/")) {
          alert("이미지 파일만 업로드할 수 있습니다.");
          return;
        }
        form.append(key, file);
        blocks.push({ type: "image", fileKey: key });
        continue;
      }

      const src = block.dataset.src || "";
      if (src) blocks.push({ type: "image", src });
    }
  }

  if (!blocks.length) {
    alert("글 또는 이미지를 하나 이상 추가하세요.");
    return;
  }

  form.append("blocks", JSON.stringify(blocks));

  saveBtn.disabled = true;
  setStatus(editingGuideId ? "수정 중..." : "저장 중...");

  try {
    const data = await apiRequest(API_URL, { method: "POST", body: form });
    const savedId = data?.item?.id || editingGuideId || "";
    await writeAuditLog(
      `${editingGuideId ? "공략 수정" : "공략 저장"}: ${title}`,
      { type: editingGuideId ? "update" : "create", collection: "guides_php", docId: savedId },
    );
    resetEditor();
    setGuideWritingMode(false);
    await loadGuides();
  } catch (error) {
    console.error(error);
    alert(error.message || "저장에 실패했습니다.");
  } finally {
    saveBtn.disabled = false;
    setStatus("");
  }
});

setAdminUi(false);
onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  currentUserData = null;

  if (!user) {
    setAdminUi(false);
    renderGuides(guideItems);
    return;
  }

  try {
    currentUserData = await getUserData(user.uid);
    setAdminUi(isWriteRole(currentUserData?.role));
  } catch (error) {
    console.error(error);
    setAdminUi(false);
  }
  renderGuides(guideItems);
  openRequestedGuideEditor();
});

resetEditor();
loadGuides();
