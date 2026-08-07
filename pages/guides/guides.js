import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "../../audit.js";
import { IS_LOCAL_GUIDE_MODE, requestLocalGuideApi } from "./guides_local_store.js?v=20260808_per_image_width";

const API_URL = "./guides_api.php";
const FALLBACK_THUMB = "../../img/main.png";
// Localhost uses an isolated browser DB and test user; deployed hosts always use real auth/server data.
const TEMP_GUIDE_EDITOR_ACCESS = IS_LOCAL_GUIDE_MODE;
const TEMP_GUIDE_USER = Object.freeze({
  uid: "temporary-guide-editor-admin",
  displayName: "임시 관리자",
  email: "temporary-guide-editor@local",
});

const addToggleBtn = document.getElementById("addToggleBtn");
const guideForm = document.getElementById("guideForm");
const titleInput = document.getElementById("titleInput");
const labelTextInput = document.getElementById("labelTextInput");
const labelColorInput = document.getElementById("labelColorInput");
const labelPreview = document.getElementById("labelPreview");
const addTextBlockBtn = document.getElementById("addTextBlockBtn");
const addImageBlockBtn = document.getElementById("addImageBlockBtn");
const polishGuideBtn = document.getElementById("polishGuideBtn");
const richTextToolbarMount = document.getElementById("richTextToolbarMount");
const formatToolbarHint = document.getElementById("formatToolbarHint");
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
let refreshFollowingFormatToolbar = () => {};

async function getUserData(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? snap.data() : null;
}

function isWriteRole(role) {
  return ["admin", "party_leader", "alliance_leader", "master"].includes(
    (role || "").toString().trim().toLowerCase(),
  );
}

function canWriteGuides(role) {
  return isWriteRole(role) || (TEMP_GUIDE_EDITOR_ACCESS && !!currentUser);
}

function showTemporaryLoginUi() {
  const apply = () => {
    const userLabel = document.getElementById("userLabel");
    const loginBtn = document.getElementById("loginBtn");
    const logoutBtn = document.getElementById("logoutBtn");
    if (userLabel) userLabel.textContent = "임시 관리자 (테스트)";
    if (loginBtn) loginBtn.style.display = "none";
    if (logoutBtn) logoutBtn.style.display = "none";
  };
  apply();
  setTimeout(apply, 100);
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
  if (IS_LOCAL_GUIDE_MODE) return requestLocalGuideApi(url, options);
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
  requestAnimationFrame(refreshFollowingFormatToolbar);
}

function setGuideWritingMode(active) {
  isWritingGuide = !!active && canManageGuides;
  syncGuideWritingUi();
}

const RICH_TEXT_TAGS = new Set([
  "P", "DIV", "BR", "STRONG", "B", "EM", "I", "U", "S", "STRIKE",
  "UL", "OL", "LI", "BLOCKQUOTE", "H2", "H3", "A", "SPAN", "FONT", "HR",
  "SUB", "SUP", "TABLE", "TBODY", "TR", "TH", "TD",
]);

function safeRichColor(value) {
  const color = String(value || "").trim();
  return /^(#[0-9a-f]{3,8}|rgba?\([\d.,\s%]+\))$/i.test(color) ? color : "";
}

function richFontSize(node) {
  const value = String(node.style?.fontSize || "").trim().toLowerCase();
  if (/^(0\.75|0\.875|1|1\.25|1\.5|2|2\.5)rem$/.test(value)) return value;
  const legacy = Number(node.getAttribute?.("size") || 0);
  return ({ 1: "0.75rem", 2: "0.875rem", 3: "1rem", 4: "1.25rem", 5: "1.5rem", 6: "2rem", 7: "2.5rem" })[legacy] || "";
}

function sanitizeRichHtml(value) {
  const doc = new DOMParser().parseFromString(`<div>${value || ""}</div>`, "text/html");
  const root = doc.body.firstElementChild;
  const clean = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent || "");
    if (node.nodeType !== Node.ELEMENT_NODE) return document.createDocumentFragment();
    if (!RICH_TEXT_TAGS.has(node.tagName)) {
      const fragment = document.createDocumentFragment();
      [...node.childNodes].forEach((child) => fragment.appendChild(clean(child)));
      return fragment;
    }
    const element = document.createElement(node.tagName.toLowerCase());
    const align = (node.style?.textAlign || node.getAttribute("align") || "").toLowerCase();
    if (["left", "center", "right", "justify"].includes(align)) element.style.textAlign = align;
    const color = safeRichColor(node.style?.color || node.getAttribute("color"));
    const background = safeRichColor(node.style?.backgroundColor);
    const fontSize = richFontSize(node);
    if (color) element.style.color = color;
    if (background) element.style.backgroundColor = background;
    if (fontSize) element.style.fontSize = fontSize;
    if (node.tagName === "A") {
      const href = node.getAttribute("href") || "";
      if (/^(https?:\/\/|mailto:)/i.test(href)) {
        element.href = href;
        element.target = "_blank";
        element.rel = "noopener noreferrer";
      }
    }
    [...node.childNodes].forEach((child) => element.appendChild(clean(child)));
    return element;
  };
  const output = document.createElement("div");
  [...root.childNodes].forEach((child) => output.appendChild(clean(child)));
  return output.innerHTML;
}

function textToRichHtml(value) {
  const container = document.createElement("div");
  String(value || "").split(/\n{2,}/).forEach((paragraph) => {
    const p = document.createElement("p");
    paragraph.split("\n").forEach((line, index) => {
      if (index) p.appendChild(document.createElement("br"));
      p.appendChild(document.createTextNode(line));
    });
    container.appendChild(p);
  });
  return container.innerHTML;
}

let activateRichTextEditor = () => {};
let deactivateRichTextEditor = () => {};

function markActiveGuideBlock(block) {
  editorBlocks.querySelectorAll(".guide-editor-block.is-active").forEach((item) => item.classList.remove("is-active"));
  block?.classList.add("is-active");
}

function createRichTextToolbar() {
  const toolbar = document.createElement("div");
  toolbar.className = "guide-rich-toolbar";
  toolbar.setAttribute("role", "toolbar");
  toolbar.setAttribute("aria-label", "글 서식");
  let activeEditor = null;
  let savedRange = null;
  const setActiveEditor = (editor) => {
    if (!editor?.isConnected) return;
    activeEditor = editor;
    markActiveGuideBlock(editor.closest(".guide-editor-block"));
    toolbar.classList.remove("is-idle");
    if (formatToolbarHint) formatToolbarHint.textContent = "선택한 글자에는 글자 서식이, 현재 문단에는 정렬이 적용됩니다.";
  };
  activateRichTextEditor = setActiveEditor;
  deactivateRichTextEditor = () => {
    activeEditor = null;
    savedRange = null;
    toolbar.classList.add("is-idle");
    if (formatToolbarHint) formatToolbarHint.textContent = "글 영역을 클릭한 뒤 서식을 적용할 글자를 선택하세요.";
  };
  const captureSelection = () => {
    const selection = window.getSelection();
    if (!selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    const node = range.commonAncestorContainer;
    const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    const selectedEditor = element?.closest?.(".guide-rich-editor");
    if (!selectedEditor) return;
    setActiveEditor(selectedEditor);
    savedRange = range.cloneRange();
  };
  const restoreSelection = () => {
    if (!activeEditor) return false;
    activeEditor.focus();
    if (!savedRange) return true;
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(savedRange);
    return true;
  };

  const actions = [
    ["undo", "↶", "실행 취소"], ["redo", "↷", "다시 실행"],
    ["bold", "B", "굵게"], ["italic", "I", "기울임"], ["underline", "U", "밑줄"],
    ["strikeThrough", "S", "취소선"], ["subscript", "X₂", "아래 첨자"], ["superscript", "X²", "위 첨자"],
    ["justifyLeft", "왼쪽", "왼쪽 정렬"],
    ["justifyCenter", "가운데", "가운데 정렬"], ["justifyRight", "오른쪽", "오른쪽 정렬"],
    ["justifyFull", "양쪽", "양쪽 정렬"],
    ["insertUnorderedList", "목록", "글머리 기호"], ["insertOrderedList", "번호", "번호 목록"],
    ["insertHorizontalRule", "구분선", "구분선 삽입"], ["removeFormat", "서식 제거", "선택 영역 서식 제거"],
  ];
  actions.forEach(([command, label, title]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `guide-format-button guide-format-${command}`;
    button.textContent = label;
    button.title = title;
    button.setAttribute("aria-label", title);
    button.addEventListener("mousedown", (event) => {
      captureSelection();
      event.preventDefault();
    });
    button.addEventListener("click", () => {
      if (!restoreSelection()) return;
      document.execCommand(command, false);
      captureSelection();
    });
    toolbar.appendChild(button);
  });

  const format = document.createElement("select");
  format.className = "guide-format-select";
  format.title = "문단 스타일";
  [["p", "본문"], ["h2", "큰 제목"], ["h3", "작은 제목"], ["blockquote", "인용문"]]
    .forEach(([value, label]) => format.appendChild(new Option(label, value)));
  format.addEventListener("mousedown", captureSelection);
  format.addEventListener("change", () => {
    if (!restoreSelection()) return;
    document.execCommand("formatBlock", false, format.value);
    captureSelection();
    format.value = "p";
  });
  toolbar.prepend(format);

  const size = document.createElement("select");
  size.className = "guide-format-select guide-font-size-select";
  size.title = "글자 크기";
  [["", "글자 크기"], ["2", "작게"], ["3", "보통"], ["4", "크게"], ["5", "더 크게"], ["6", "매우 크게"]]
    .forEach(([value, label]) => size.appendChild(new Option(label, value)));
  size.addEventListener("mousedown", captureSelection);
  size.addEventListener("change", () => {
    if (!size.value) return;
    if (!restoreSelection()) return;
    document.execCommand("fontSize", false, size.value);
    captureSelection();
    size.value = "";
  });
  format.after(size);

  [["foreColor", "글자색", "#2c2c2c"], ["hiliteColor", "배경색", "#fff0a8"]]
    .forEach(([command, title, initial]) => {
      const label = document.createElement("label");
      label.className = "guide-color-control";
      label.title = title;
      label.append(document.createTextNode(title));
      const input = document.createElement("input");
      input.type = "color";
      input.value = initial;
      input.setAttribute("aria-label", title);
      input.addEventListener("mousedown", captureSelection);
      input.addEventListener("change", () => {
        if (!restoreSelection()) return;
        document.execCommand(command, false, input.value);
        captureSelection();
      });
      label.appendChild(input);
      size.after(label);
    });

  const link = document.createElement("button");
  link.type = "button";
  link.className = "guide-format-button";
  link.textContent = "링크";
  link.title = "링크 삽입";
  link.addEventListener("mousedown", (event) => {
    captureSelection();
    event.preventDefault();
  });
  link.addEventListener("click", () => {
    if (!restoreSelection()) return;
    const url = prompt("연결할 주소를 입력하세요. (https://)", "https://");
    restoreSelection();
    if (url && /^https?:\/\//i.test(url.trim())) {
      document.execCommand("createLink", false, url.trim());
      captureSelection();
    }
  });
  toolbar.appendChild(link);

  const table = document.createElement("button");
  table.type = "button";
  table.className = "guide-format-button";
  table.textContent = "표";
  table.title = "표 삽입";
  table.addEventListener("mousedown", (event) => {
    captureSelection();
    event.preventDefault();
  });
  table.addEventListener("click", () => {
    if (!restoreSelection()) return;
    const rowInput = prompt("행 개수 (1~10)", "2");
    if (rowInput === null) return;
    const rows = Math.min(10, Math.max(1, Number.parseInt(rowInput, 10) || 1));
    const columnInput = prompt("열 개수 (1~10)", "2");
    if (columnInput === null) return;
    const columns = Math.min(10, Math.max(1, Number.parseInt(columnInput, 10) || 1));
    const cells = Array.from({ length: rows }, () => (
      `<tr>${Array.from({ length: columns }, () => "<td><br></td>").join("")}</tr>`
    )).join("");
    restoreSelection();
    document.execCommand("insertHTML", false, `<table><tbody>${cells}</tbody></table><p><br></p>`);
    captureSelection();
  });
  toolbar.appendChild(table);
  toolbar.classList.add("is-idle");
  return toolbar;
}

richTextToolbarMount?.appendChild(createRichTextToolbar());

function setupFollowingFormatToolbar() {
  const workspace = document.querySelector(".guide-editor-workspace");
  const rail = document.querySelector(".guide-format-panel-rail");
  const panel = document.querySelector(".guide-shared-format-panel");
  if (!workspace || !rail || !panel) return;

  let frame = 0;
  const resetPosition = () => {
    panel.classList.remove("is-following", "is-at-workspace-end");
    panel.style.removeProperty("left");
    panel.style.removeProperty("width");
  };
  const updatePosition = () => {
    frame = 0;
    if (!window.matchMedia("(min-width: 981px)").matches || guideForm.hidden) {
      resetPosition();
      return;
    }

    const offset = 16;
    const workspaceRect = workspace.getBoundingClientRect();
    const railRect = rail.getBoundingClientRect();
    const panelHeight = panel.offsetHeight;
    if (workspaceRect.top >= offset) {
      resetPosition();
      return;
    }

    if (workspaceRect.bottom <= panelHeight + offset) {
      panel.classList.remove("is-following");
      panel.classList.add("is-at-workspace-end");
      panel.style.removeProperty("left");
      panel.style.removeProperty("width");
      return;
    }

    panel.classList.remove("is-at-workspace-end");
    panel.classList.add("is-following");
    panel.style.left = `${Math.round(railRect.left)}px`;
    panel.style.width = `${Math.round(railRect.width)}px`;
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(updatePosition);
  };
  refreshFollowingFormatToolbar = schedule;

  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  new ResizeObserver(schedule).observe(workspace);
  schedule();
}

setupFollowingFormatToolbar();

let draggedEditorBlock = null;

function enableBlockDragging(block, handle) {
  handle.draggable = true;
  handle.addEventListener("dragstart", (event) => {
    draggedEditorBlock = block;
    block.classList.add("is-dragging");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", block.dataset.key || "guide-block");
  });
  handle.addEventListener("dragend", () => {
    block.classList.remove("is-dragging");
    draggedEditorBlock = null;
  });
}

editorBlocks.addEventListener("dragover", (event) => {
  if (!draggedEditorBlock) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  const target = event.target instanceof Element ? event.target.closest(".guide-editor-block") : null;
  if (!target || target === draggedEditorBlock) {
    if (!target) editorBlocks.appendChild(draggedEditorBlock);
    return;
  }
  const rect = target.getBoundingClientRect();
  const insertAfter = event.clientY > rect.top + rect.height / 2;
  editorBlocks.insertBefore(draggedEditorBlock, insertAfter ? target.nextSibling : target);
});

editorBlocks.addEventListener("drop", (event) => {
  if (draggedEditorBlock) event.preventDefault();
});

function normalizeImageAlign(value) {
  return ["left", "center", "right"].includes(value) ? value : "center";
}

function normalizeImageWidth(value) {
  return Math.min(100, Math.max(20, Number(value) || 100));
}

function normalizeImageRotation(value) {
  const rotation = Number(value) || 0;
  return ((rotation + 180) % 360 + 360) % 360 - 180;
}

function normalizeImageHeight(value) {
  return Math.min(480, Math.max(160, Number(value) || 260));
}

function applyImageLayout(block, stage, previewGroup) {
  const align = normalizeImageAlign(block.dataset.align);
  stage.dataset.align = align;
  previewGroup.dataset.align = align;
  previewGroup.style.width = "100%";
  previewGroup.style.setProperty("--guide-image-height", `${normalizeImageHeight(block.dataset.height)}px`);
}

function createBlock(type, data = {}) {
  const block = document.createElement("section");
  block.className = `guide-editor-block guide-${type}-block`;
  block.dataset.type = type;
  block.dataset.key = `block_${blockSeq++}`;
  if (data.src) block.dataset.src = data.src;
  if (type === "image") {
    block.dataset.align = normalizeImageAlign(data.align);
    block.dataset.width = String(normalizeImageWidth(data.width));
    block.dataset.rotation = String(normalizeImageRotation(data.rotation));
    block.dataset.height = String(normalizeImageHeight(data.height));
    block.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.closest(".guide-editor-block-head button")) return;
      deactivateRichTextEditor();
      markActiveGuideBlock(block);
      if (formatToolbarHint) formatToolbarHint.textContent = "이미지 정렬·크기·회전은 선택한 이미지 블록의 도구에서 조절하세요.";
    });
  }

  const head = document.createElement("div");
  head.className = "guide-editor-block-head";

  const titleGroup = document.createElement("div");
  titleGroup.className = "guide-editor-block-title";

  const dragHandle = document.createElement("span");
  dragHandle.className = "guide-block-drag-handle";
  dragHandle.textContent = "⠿ 드래그";
  dragHandle.title = "드래그하여 블록 순서 변경";
  dragHandle.setAttribute("aria-label", "드래그하여 블록 순서 변경");
  enableBlockDragging(block, dragHandle);

  const label = document.createElement("strong");
  label.textContent = type === "text" ? "글" : "이미지";

  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "삭제";
  remove.addEventListener("click", () => {
    if (block.classList.contains("is-active")) deactivateRichTextEditor();
    block.remove();
  });

  titleGroup.append(dragHandle, label);
  head.append(titleGroup, remove);
  block.appendChild(head);

  if (type === "text") {
    const editor = document.createElement("div");
    editor.className = "guide-rich-editor";
    editor.contentEditable = "true";
    editor.dataset.placeholder = "내용을 입력하세요.";
    editor.setAttribute("role", "textbox");
    editor.setAttribute("aria-multiline", "true");
    editor.innerHTML = sanitizeRichHtml(data.html || textToRichHtml(data.text || ""));
    ["focus", "click", "keyup"].forEach((eventName) => {
      editor.addEventListener(eventName, () => activateRichTextEditor(editor));
    });
    block.appendChild(editor);
  } else {
    const sourceImages = Array.isArray(data.images) && data.images.length
      ? data.images.slice(0, 3)
      : data.src ? [{ src: data.src }] : [];
    const imageItems = sourceImages
      .map((image) => ({
        src: String(image?.src || ""),
        rotation: normalizeImageRotation(image?.rotation ?? data.rotation),
        width: image?.width == null ? null : normalizeImageWidth(image.width),
      }))
      .filter((image) => image.src);
    block.guideImages = imageItems;

    if (imageItems.length) {
      const keepLabel = document.createElement("div");
      keepLabel.className = "guide-existing-image-label";
      keepLabel.textContent = `기존 이미지 ${imageItems.length}장`;
      block.appendChild(keepLabel);
    }

    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/jpeg,image/png,image/gif,image/webp";
    input.multiple = true;
    input.className = "guide-image-file-input";

    const controls = document.createElement("div");
    controls.className = "guide-image-controls";

    const picker = document.createElement("button");
    picker.type = "button";
    picker.className = "guide-image-picker";
    picker.addEventListener("click", () => input.click());

    const alignLabel = document.createElement("label");
    alignLabel.append(document.createTextNode("정렬"));
    const alignSelect = document.createElement("select");
    [["left", "왼쪽"], ["center", "가운데"], ["right", "오른쪽"]]
      .forEach(([value, text]) => alignSelect.appendChild(new Option(text, value)));
    alignSelect.value = block.dataset.align;
    alignLabel.appendChild(alignSelect);

    const heightLabel = document.createElement("label");
    heightLabel.className = "guide-image-height-control";
    heightLabel.append(document.createTextNode("높이"));
    const heightInput = document.createElement("input");
    heightInput.type = "range";
    heightInput.min = "160";
    heightInput.max = "480";
    heightInput.step = "20";
    heightInput.value = block.dataset.height;
    const heightOutput = document.createElement("output");
    heightOutput.textContent = `${block.dataset.height}px`;
    heightLabel.append(heightInput, heightOutput);

    controls.append(picker, alignLabel, heightLabel);

    const stage = document.createElement("div");
    stage.className = "guide-image-stage";
    stage.tabIndex = 0;

    const emptyState = document.createElement("div");
    emptyState.className = "guide-image-empty-state";
    emptyState.innerHTML = `
      <span class="guide-image-empty-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm0 2v10.2l3.7-3.7a1 1 0 0 1 1.4 0l2.4 2.4 1.4-1.4a1 1 0 0 1 1.4 0L19 16.2V5H5Zm3 4.5A1.5 1.5 0 1 0 8 6a1.5 1.5 0 0 0 0 3.5Z"/></svg>
      </span>
      <strong>최대 3장의 이미지를 선택하세요</strong>
      <small>같은 높이의 갤러리로 표시됩니다 · 이미지별 최대 10MB</small>
    `;

    const previewGroup = document.createElement("div");
    previewGroup.className = "guide-image-preview-group";
    let imageResizeObservers = [];

    const syncImageLayout = () => applyImageLayout(block, stage, previewGroup);
    const renderImages = () => {
      imageResizeObservers.forEach((observer) => observer.disconnect());
      imageResizeObservers = [];
      previewGroup.innerHTML = "";
      imageItems.forEach((item, index) => {
        const frame = document.createElement("div");
        frame.className = "guide-image-preview-item";
        const effectiveWidth = normalizeImageWidth(item.width ?? Math.floor(100 / imageItems.length));
        frame.style.flexBasis = `${effectiveWidth}%`;
        frame.style.maxWidth = `${effectiveWidth}%`;
        const viewport = document.createElement("div");
        viewport.className = "guide-image-preview-viewport";
        const preview = document.createElement("img");
        preview.className = "guide-image-preview";
        preview.alt = `이미지 ${index + 1} 미리보기`;
        preview.src = item.previewUrl || guideAssetUrl(item.src);
        const imageRotation = normalizeImageRotation(item.rotation);
        const syncRotatedBounds = () => {
          const quarterTurn = Math.abs(imageRotation) === 90;
          const height = normalizeImageHeight(block.dataset.height);
          preview.style.width = quarterTurn ? `${height}px` : "100%";
          preview.style.height = quarterTurn ? `${viewport.clientWidth}px` : `${height}px`;
          preview.style.transform = `translate(-50%, -50%) rotate(${imageRotation}deg)`;
        };
        const imageObserver = new ResizeObserver(syncRotatedBounds);
        imageObserver.observe(viewport);
        imageResizeObservers.push(imageObserver);
        requestAnimationFrame(syncRotatedBounds);
        frame.dataset.rotation = String(imageRotation);
        const itemActions = document.createElement("div");
        itemActions.className = "guide-image-item-actions";
        const rotateImageLeft = document.createElement("button");
        rotateImageLeft.type = "button";
        rotateImageLeft.textContent = "↶";
        rotateImageLeft.title = `이미지 ${index + 1} 왼쪽 회전`;
        rotateImageLeft.addEventListener("click", (event) => {
          event.stopPropagation();
          item.rotation = normalizeImageRotation(Number(item.rotation) - 90);
          renderImages();
        });
        const rotateImageRight = document.createElement("button");
        rotateImageRight.type = "button";
        rotateImageRight.textContent = "↷";
        rotateImageRight.title = `이미지 ${index + 1} 오른쪽 회전`;
        rotateImageRight.addEventListener("click", (event) => {
          event.stopPropagation();
          item.rotation = normalizeImageRotation(Number(item.rotation) + 90);
          renderImages();
        });
        const removeImage = document.createElement("button");
        removeImage.type = "button";
        removeImage.className = "guide-image-item-remove";
        removeImage.textContent = "×";
        removeImage.title = `이미지 ${index + 1} 삭제`;
        removeImage.addEventListener("click", (event) => {
          event.stopPropagation();
          if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
          imageItems.splice(index, 1);
          renderImages();
        });
        const itemSettings = document.createElement("label");
        itemSettings.className = "guide-image-item-width";
        itemSettings.append(document.createTextNode(`이미지 ${index + 1} 너비`));
        const itemWidthInput = document.createElement("input");
        itemWidthInput.type = "range";
        itemWidthInput.min = "20";
        itemWidthInput.max = "100";
        itemWidthInput.step = "5";
        itemWidthInput.value = String(effectiveWidth);
        const itemWidthOutput = document.createElement("output");
        itemWidthOutput.textContent = `${effectiveWidth}%`;
        itemWidthInput.addEventListener("input", (event) => {
          event.stopPropagation();
          item.width = normalizeImageWidth(itemWidthInput.value);
          frame.style.flexBasis = `${item.width}%`;
          frame.style.maxWidth = `${item.width}%`;
          itemWidthOutput.textContent = `${item.width}%`;
        });
        itemSettings.addEventListener("click", (event) => event.stopPropagation());
        itemSettings.append(itemWidthInput, itemWidthOutput);
        itemActions.append(rotateImageLeft, rotateImageRight, removeImage);
        viewport.append(preview, itemActions);
        frame.append(viewport, itemSettings);
        previewGroup.appendChild(frame);
      });
      const hasImage = imageItems.length > 0;
      block.guideImages = imageItems;
      block.classList.toggle("has-selected-image", hasImage);
      stage.classList.toggle("has-image", hasImage);
      emptyState.hidden = hasImage;
      previewGroup.hidden = !hasImage;
      previewGroup.dataset.count = String(imageItems.length);
      picker.disabled = imageItems.length >= 3;
      picker.textContent = imageItems.length >= 3 ? "최대 3장" : `이미지 추가 (${imageItems.length}/3)`;
      syncImageLayout();
    };

    const useImageFile = (file) => {
      if (!file || imageItems.length >= 3) return false;
      if (!["image/jpeg", "image/png", "image/gif", "image/webp"].includes(file.type)) {
        alert("JPG, PNG, GIF, WEBP 이미지만 업로드할 수 있습니다.");
        return false;
      }
      if (file.size > 10 * 1024 * 1024) {
        alert("이미지는 장당 10MB 이하만 업로드할 수 있습니다.");
        return false;
      }
      imageItems.push({ file, previewUrl: URL.createObjectURL(file), src: "", rotation: 0, width: null });
      renderImages();
      return true;
    };

    const useImageFiles = (files) => {
      const overflow = [];
      Array.from(files || []).filter(Boolean).forEach((file) => {
        if (imageItems.length < 3) useImageFile(file);
        else overflow.push(file);
      });
      input.value = "";
      if (overflow.length) {
        let anchor = block;
        for (let index = 0; index < overflow.length; index += 3) {
          const nextBlock = createBlock("image", { files: overflow.slice(index, index + 3) });
          editorBlocks.insertBefore(nextBlock, anchor.nextSibling);
          anchor = nextBlock;
        }
      }
    };

    alignSelect.addEventListener("change", () => {
      block.dataset.align = normalizeImageAlign(alignSelect.value);
      syncImageLayout();
    });
    heightInput.addEventListener("input", () => {
      block.dataset.height = String(normalizeImageHeight(heightInput.value));
      heightOutput.textContent = `${block.dataset.height}px`;
      syncImageLayout();
    });
    input.addEventListener("change", () => useImageFiles(input.files));

    ["dragenter", "dragover"].forEach((eventName) => {
      stage.addEventListener(eventName, (event) => {
        if (!Array.from(event.dataTransfer?.types || []).includes("Files")) return;
        event.preventDefault();
        event.stopPropagation();
        stage.classList.add("is-file-dragging");
      });
    });
    ["dragleave", "drop"].forEach((eventName) => {
      stage.addEventListener(eventName, (event) => {
        if (eventName === "drop" && !event.dataTransfer?.files?.length) return;
        event.preventDefault();
        event.stopPropagation();
        stage.classList.remove("is-file-dragging");
      });
    });
    stage.addEventListener("drop", (event) => useImageFiles(event.dataTransfer?.files));
    stage.addEventListener("click", (event) => {
      if (!imageItems.length && event.target instanceof Element) input.click();
    });
    stage.addEventListener("keydown", (event) => {
      if (!imageItems.length && ["Enter", " "].includes(event.key)) {
        event.preventDefault();
        input.click();
      }
    });

    stage.append(emptyState, previewGroup);
    block.append(input, stage, controls);
    renderImages();
    if (data.file) useImageFile(data.file);
    if (data.files) useImageFiles(data.files);
  }

  editorBlocks.appendChild(block);
  return block;
}

function ensureInitialBlock() {
  if (!editorBlocks.children.length) createBlock("text");
}

function resetEditor() {
  deactivateRichTextEditor();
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
      text: block.querySelector(".guide-rich-editor")?.innerText.trim() || "",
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

  const firstEditor = textBlocks[0].element.querySelector(".guide-rich-editor");
  if (firstEditor) firstEditor.innerHTML = textToRichHtml(mergedText);
  textBlocks.slice(1).forEach((entry) => entry.element.remove());
}

function loadGuideIntoEditor(item) {
  deactivateRichTextEditor();
  editingGuideId = item.id || "";
  titleInput.value = item.title || "";
  if (labelTextInput) labelTextInput.value = normalizeLabelText(item.labelText || "");
  if (labelColorInput) labelColorInput.value = normalizeLabelColor(item.labelColor || "");
  syncLabelPreview();
  editorBlocks.innerHTML = "";

  const blocks = normalizeBlocks(item);
  blocks.forEach((block) => {
    if (block.type === "text") createBlock("text", { text: block.text || "", html: block.html || "" });
    if (block.type === "image") createBlock("image", {
      src: block.src || "",
      images: block.images,
      align: block.align,
      width: block.width,
      rotation: block.rotation,
      height: block.height,
    });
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
      const editor = block.querySelector(".guide-rich-editor");
      const text = editor?.innerText.trim() || "";
      const html = sanitizeRichHtml(editor?.innerHTML || "");
      if (text) blocks.push({ type: "text", text, html });
      continue;
    }

    if (type === "image") {
      const imageLayout = {
        align: normalizeImageAlign(block.dataset.align),
        height: normalizeImageHeight(block.dataset.height),
      };
      const images = [];
      const blockImages = Array.from(block.guideImages || []);
      for (const [index, image] of blockImages.entries()) {
        const width = normalizeImageWidth(image.width ?? Math.floor(100 / blockImages.length));
        if (image.file) {
          const fileKey = `${key}_${index}`;
          form.append(fileKey, image.file);
          images.push({ fileKey, rotation: normalizeImageRotation(image.rotation), width });
        } else if (image.src) {
          images.push({ src: image.src, rotation: normalizeImageRotation(image.rotation), width });
        }
      }
      if (images.length) blocks.push({ type: "image", images, ...imageLayout });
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
  currentUser = user || (TEMP_GUIDE_EDITOR_ACCESS ? TEMP_GUIDE_USER : null);
  currentUserData = null;

  if (!currentUser) {
    setAdminUi(false);
    renderGuides(guideItems);
    return;
  }

  if (!user) {
    currentUserData = { nickname: TEMP_GUIDE_USER.displayName };
    setAdminUi(true);
    showTemporaryLoginUi();
    renderGuides(guideItems);
    openRequestedGuideEditor();
    return;
  }

  try {
    currentUserData = await getUserData(user.uid);
    setAdminUi(canWriteGuides(currentUserData?.role));
  } catch (error) {
    console.error(error);
    setAdminUi(canWriteGuides(""));
  }
  renderGuides(guideItems);
  openRequestedGuideEditor();
});

resetEditor();
loadGuides();
