import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "../../audit.js";
import { IS_LOCAL_GUIDE_MODE, requestLocalGuideApi } from "./guides_local_store.js?v=20260808_per_image_width";

const API_URL = "./guides_api.php";
// Keep in sync with guides.js: temporary access is available on localhost only.
const TEMP_GUIDE_EDITOR_ACCESS = IS_LOCAL_GUIDE_MODE;
const TEMP_GUIDE_USER = Object.freeze({
  uid: "temporary-guide-editor-admin",
  displayName: "임시 관리자",
  email: "temporary-guide-editor@local",
});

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
const guideView = document.getElementById("guideView");

let currentUser = null;
let currentUserData = null;
let currentGuideId = "";
let currentGuideItem = null;
let guideComments = [];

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

function formatCommentDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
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

function guideAssetUrl(src) {
  const value = (src || "").toString().trim();
  if (!value) return "";
  if (/^(https?:)?\/\//i.test(value) || value.startsWith("data:")) return value;
  return value;
}

function profileImageCandidates(value) {
  const raw = (value || "").toString().trim();
  if (!raw) return [];
  if (/^https?:\/\//i.test(raw) || raw.startsWith("/")) return [raw];
  const normalized = raw.replace(/^img\/profile\//, "").replace(/^\/?profile\//, "");
  if (/\.(png|jpe?g|webp)$/i.test(normalized)) {
    return [`${location.origin}/img/profile/${encodeURIComponent(normalized)}`];
  }
  return [".png", ".jpg", ".jpeg", ".webp", ".PNG", ".JPG", ".JPEG", ".WEBP"]
    .map((ext) => `${location.origin}/img/profile/${encodeURIComponent(normalized + ext)}`);
}

function setAvatar(avatar, imageValue, name) {
  const candidates = profileImageCandidates(imageValue);
  let index = 0;

  function showFallback() {
    avatar.classList.remove("is-image");
    avatar.textContent = (name || "U").trim().slice(0, 1).toUpperCase() || "U";
  }

  if (!candidates.length) {
    showFallback();
    return;
  }

  const image = document.createElement("img");
  image.alt = "";
  image.addEventListener("error", () => {
    index += 1;
    if (index < candidates.length) {
      image.src = candidates[index];
    } else {
      showFallback();
    }
  });

  avatar.classList.add("is-image");
  avatar.replaceChildren(image);
  image.src = candidates[index];
}

async function getUserData(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? snap.data() : null;
}

async function hydrateAuthorAvatar(avatar, item, name) {
  if (item.authorProfileImage) {
    setAvatar(avatar, item.authorProfileImage, name);
    return;
  }

  if (!item.authorUid) return;

  try {
    const snap = await getDoc(doc(db, "users", item.authorUid));
    if (snap.exists()) {
      setAvatar(avatar, snap.data().profileImage || "", snap.data().nickname || name);
    }
  } catch (error) {
    console.warn("guide author profile load failed", error);
  }
}

async function readJsonResponse(res) {
  const body = await res.text();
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
    throw new Error(data?.error || "요청에 실패했습니다.");
  }
  return data;
}

function normalizeBlocks(item) {
  if (Array.isArray(item.blocks) && item.blocks.length) return item.blocks;
  const blocks = [];
  if (item.thumbnail) blocks.push({ type: "image", src: item.thumbnail });
  if (item.content) blocks.push({ type: "text", text: item.content });
  return blocks;
}

function currentDisplayName() {
  return currentUserData?.nickname || currentUser?.displayName || currentUser?.email || "유저";
}

function currentProfileImage() {
  return currentUserData?.profileImage || "";
}

function currentRole() {
  return (currentUserData?.role || "").toString().trim().toLowerCase();
}

function canManageComments() {
  return ["admin", "party_leader", "alliance_leader", "master"].includes(currentRole());
}

function canManageGuide() {
  return ["admin", "party_leader", "alliance_leader", "master"].includes(currentRole())
    || (TEMP_GUIDE_EDITOR_ACCESS && !!currentUser);
}

function syncGuideActions() {
  const actions = document.querySelector(".guide-view-actions");
  if (!actions) return;
  const visible = canManageGuide();
  actions.hidden = !visible;
  actions.style.display = visible ? "flex" : "none";
}

function createGuideActions() {
  const actions = document.createElement("div");
  actions.className = "guide-view-actions";
  actions.hidden = true;
  actions.style.display = "none";

  const edit = document.createElement("button");
  edit.className = "guide-edit";
  edit.type = "button";
  edit.textContent = "수정";
  edit.addEventListener("click", () => {
    location.href = `./guides.html?edit=${encodeURIComponent(currentGuideId)}`;
  });

  const remove = document.createElement("button");
  remove.className = "guide-delete";
  remove.type = "button";
  remove.textContent = "삭제";
  remove.addEventListener("click", async () => {
    if (!currentGuideId || !confirm("이 공략을 삭제할까요?")) return;
    edit.disabled = true;
    remove.disabled = true;
    try {
      const form = new FormData();
      form.append("action", "delete");
      form.append("id", currentGuideId);
      await apiRequest(API_URL, { method: "POST", body: form });
      await writeAuditLog(
        `공략 삭제: ${currentGuideItem?.title || currentGuideId}`,
        { type: "delete", collection: "guides_php", docId: currentGuideId },
      );
      location.href = "./guides.html";
    } catch (error) {
      console.error(error);
      alert(error.message || "삭제에 실패했습니다.");
      edit.disabled = false;
      remove.disabled = false;
    }
  });

  actions.append(edit, remove);
  return actions;
}

function canDeleteComment(comment) {
  return Boolean(currentUser && (comment.authorUid === currentUser.uid || canManageComments()));
}

function createAuthorMeta(item) {
  const name = item.authorName || "작성자 미상";
  const row = document.createElement("div");
  row.className = "guide-view-author";

  const avatar = document.createElement("span");
  avatar.className = "guide-author-avatar";
  setAvatar(avatar, item.authorProfileImage || "", name);
  hydrateAuthorAvatar(avatar, item, name);

  const text = document.createElement("div");
  text.className = "guide-author-text";

  const author = document.createElement("strong");
  author.textContent = name;

  const date = document.createElement("span");
  const createdAt = formatDate(item.createdAt) || "날짜 없음";
  const views = Math.max(0, Number(item.views) || 0).toLocaleString("ko-KR");
  date.textContent = `${createdAt} · 조회 ${views}`;

  text.append(author, date);
  row.append(avatar, text);
  return row;
}

function createCommentsSection() {
  const section = document.createElement("section");
  section.className = "guide-comments";
  section.innerHTML = `
    <div class="guide-comments-head">
      <h3>댓글</h3>
      <span id="guideCommentCount">0</span>
    </div>
    <div id="guideCommentFormMount"></div>
    <div id="guideCommentList" class="guide-comment-list"></div>
  `;
  return section;
}

function createCommentForm(parentId = "") {
  const form = document.createElement("form");
  form.className = parentId ? "guide-comment-form guide-reply-form" : "guide-comment-form";
  form.dataset.parentId = parentId;

  const textarea = document.createElement("textarea");
  textarea.rows = parentId ? 3 : 4;
  textarea.maxLength = 800;
  textarea.placeholder = currentUser ? "댓글을 입력하세요." : "로그인 후 댓글을 작성할 수 있습니다.";
  textarea.disabled = !currentUser;

  const actions = document.createElement("div");
  actions.className = "guide-comment-form-actions";

  const status = document.createElement("span");
  status.className = "guide-comment-status";

  const submit = document.createElement("button");
  submit.type = "submit";
  submit.textContent = parentId ? "답글 등록" : "댓글 등록";
  submit.disabled = !currentUser;

  actions.append(status, submit);
  form.append(textarea, actions);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!currentUser || !currentGuideId) return;

    const body = textarea.value.trim();
    if (!body) {
      textarea.focus();
      return;
    }

    submit.disabled = true;
    status.textContent = "저장 중...";

    try {
      const payload = new FormData();
      payload.append("action", "comment");
      payload.append("guideId", currentGuideId);
      payload.append("parentId", parentId);
      payload.append("body", body);
      payload.append("authorUid", currentUser.uid);
      payload.append("authorName", currentDisplayName());
      payload.append("authorProfileImage", currentProfileImage());

      await apiRequest(API_URL, { method: "POST", body: payload });
      textarea.value = "";
      status.textContent = "";
      await loadComments();
      renderComments();
      if (parentId) form.hidden = true;
    } catch (error) {
      console.error(error);
      status.textContent = "저장할 수 없습니다.";
    } finally {
      submit.disabled = !currentUser;
    }
  });

  return form;
}

function createCommentItem(comment, replies = []) {
  const item = document.createElement("article");
  item.className = comment.parentId ? "guide-comment guide-reply" : "guide-comment";

  const avatar = document.createElement("span");
  avatar.className = "guide-comment-avatar";
  setAvatar(avatar, comment.authorProfileImage || "", comment.authorName || "U");

  const body = document.createElement("div");
  body.className = "guide-comment-body";

  const meta = document.createElement("div");
  meta.className = "guide-comment-meta";

  const author = document.createElement("strong");
  author.textContent = comment.authorName || "유저";

  const date = document.createElement("span");
  date.textContent = formatCommentDate(comment.createdAt);

  meta.append(author, date);

  const text = document.createElement("p");
  text.className = "guide-comment-text";
  text.textContent = comment.body || "";

  const actions = document.createElement("div");
  actions.className = "guide-comment-actions";

  let replyForm = null;
  if (!comment.parentId) {
    const replyButton = document.createElement("button");
    replyButton.type = "button";
    replyButton.textContent = "답글";
    replyButton.disabled = !currentUser;

    replyForm = createCommentForm(comment.id || "");
    replyForm.hidden = true;

    replyButton.addEventListener("click", () => {
      replyForm.hidden = !replyForm.hidden;
      if (!replyForm.hidden) replyForm.querySelector("textarea")?.focus();
    });

    actions.append(replyButton);
  }

  if (canDeleteComment(comment)) {
    actions.append(createDeleteCommentButton(comment));
  }

  if (actions.children.length) meta.append(actions);
  body.append(meta, text);
  if (replyForm) body.append(replyForm);

  if (replies.length) {
    const replyList = document.createElement("div");
    replyList.className = "guide-reply-list";
    replies.forEach((reply) => replyList.append(createCommentItem(reply, [])));
    body.append(replyList);
  }

  item.append(avatar, body);
  return item;
}

function createDeleteCommentButton(comment) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "guide-comment-delete";
  button.textContent = "삭제";
  button.addEventListener("click", async () => {
    const message = comment.parentId
      ? "이 답글을 삭제할까요?"
      : "이 댓글을 삭제할까요? 대댓글도 함께 삭제됩니다.";
    if (!confirm(message)) return;

    button.disabled = true;
    try {
      const payload = new FormData();
      payload.append("action", "delete_comment");
      payload.append("guideId", currentGuideId);
      payload.append("commentId", comment.id || "");
      payload.append("requesterUid", currentUser?.uid || "");
      payload.append("requesterRole", currentRole());

      await apiRequest(API_URL, { method: "POST", body: payload });
      await loadComments();
      renderComments();
    } catch (error) {
      console.error(error);
      alert("댓글을 삭제할 수 없습니다.");
      button.disabled = false;
    }
  });
  return button;
}

function renderComments() {
  const formMount = document.getElementById("guideCommentFormMount");
  const list = document.getElementById("guideCommentList");
  const count = document.getElementById("guideCommentCount");
  if (!formMount || !list || !count) return;

  formMount.innerHTML = "";
  formMount.append(createCommentForm());

  list.innerHTML = "";
  count.textContent = `${guideComments.length}`;

  const topLevel = guideComments.filter((comment) => !comment.parentId);
  const repliesByParent = new Map();
  guideComments
    .filter((comment) => comment.parentId)
    .forEach((reply) => {
      const key = reply.parentId || "";
      repliesByParent.set(key, [...(repliesByParent.get(key) || []), reply]);
    });

  if (!topLevel.length) {
    const empty = document.createElement("p");
    empty.className = "guide-comment-empty";
    empty.textContent = "아직 댓글이 없습니다.";
    list.append(empty);
    return;
  }

  topLevel.forEach((comment) => {
    list.append(createCommentItem(comment, repliesByParent.get(comment.id) || []));
  });
}

async function loadComments() {
  if (!currentGuideId) {
    guideComments = [];
    return;
  }
  const data = await apiRequest(`${API_URL}?action=comments&guideId=${encodeURIComponent(currentGuideId)}&v=${Date.now()}`);
  guideComments = Array.isArray(data.comments) ? data.comments : [];
}

function renderGuide(item) {
  currentGuideItem = item;
  document.title = `${item.title || "공략"} - 에이커 위키`;
  guideView.innerHTML = "";

  const header = document.createElement("header");
  header.className = "guide-view-header";

  const title = document.createElement("h2");
  title.className = "guide-view-title";
  title.textContent = item.title || "공략";

  const label = renderGuideLabel(item);
  if (label) header.append(label);
  header.append(title);
  guideView.appendChild(header);

  const body = document.createElement("div");
  body.className = "guide-view-body";
  body.appendChild(createAuthorMeta(item));

  normalizeBlocks(item).forEach((block) => {
    if (block.type === "image" && block.src) {
      const frame = document.createElement("div");
      frame.className = "guide-view-image-frame";
      frame.dataset.align = ["left", "center", "right"].includes(block.align) ? block.align : "center";
      const images = Array.isArray(block.images) && block.images.length
        ? block.images.slice(0, 3)
        : [{ src: block.src }];
      const group = document.createElement("div");
      group.className = "guide-view-image-group";
      group.dataset.count = String(images.length);
      group.dataset.align = frame.dataset.align;
      group.style.width = "100%";
      group.style.setProperty("--guide-image-height", `${Math.min(480, Math.max(160, Number(block.height) || 260))}px`);
      images.forEach((entry, index) => {
        if (!entry?.src) return;
        const imageFrame = document.createElement("div");
        imageFrame.className = "guide-view-image-item";
        const imageWidth = Math.min(100, Math.max(20, Number(entry.width) || Math.floor(100 / images.length)));
        imageFrame.style.flexBasis = `${imageWidth}%`;
        imageFrame.style.maxWidth = `${imageWidth}%`;
        const image = document.createElement("img");
        image.className = "guide-view-image";
        image.src = guideAssetUrl(entry.src);
        image.alt = `${item.title || "공략 이미지"} ${index + 1}`;
        const rotationValue = Number(entry.rotation ?? block.rotation) || 0;
        const rotation = ((rotationValue + 180) % 360 + 360) % 360 - 180;
        const syncRotatedBounds = () => {
          const quarterTurn = Math.abs(rotation) === 90;
          const height = Math.min(480, Math.max(160, Number(block.height) || 260));
          image.style.width = quarterTurn ? `${height}px` : "100%";
          image.style.height = quarterTurn ? `${imageFrame.clientWidth}px` : `${height}px`;
          image.style.transform = `translate(-50%, -50%) rotate(${rotation}deg)`;
        };
        new ResizeObserver(syncRotatedBounds).observe(imageFrame);
        requestAnimationFrame(syncRotatedBounds);
        imageFrame.dataset.rotation = String(rotation);
        imageFrame.appendChild(image);
        group.appendChild(imageFrame);
      });
      frame.appendChild(group);
      body.appendChild(frame);
      return;
    }

    if (block.type === "text" && (block.html || block.text)) {
      const text = document.createElement("div");
      text.className = "guide-view-text";
      if (block.html) text.innerHTML = sanitizeRichHtml(block.html);
      else text.textContent = block.text;
      body.appendChild(text);
    }
  });

  guideView.appendChild(body);
  guideView.appendChild(createGuideActions());
  guideView.appendChild(createCommentsSection());
  syncGuideActions();
  renderComments();
}

async function init() {
  const id = new URLSearchParams(location.search).get("id");
  if (!id) {
    guideView.innerHTML = '<div class="guide-empty">공략을 찾을 수 없습니다.</div>';
    return;
  }

  currentGuideId = id;

  try {
    const [data] = await Promise.all([
      apiRequest(`${API_URL}?action=get&id=${encodeURIComponent(id)}&v=${Date.now()}`),
      loadComments(),
    ]);
    renderGuide(data.item);
  } catch (error) {
    console.error(error);
    guideView.innerHTML = `<div class="guide-empty">${error.message}</div>`;
  }
}

onAuthStateChanged(auth, async (user) => {
  currentUser = user || (TEMP_GUIDE_EDITOR_ACCESS ? TEMP_GUIDE_USER : null);
  currentUserData = null;

  if (user) {
    try {
      currentUserData = await getUserData(user.uid);
    } catch (error) {
      console.warn("comment user profile load failed", error);
    }
  } else if (currentUser) {
    currentUserData = { nickname: TEMP_GUIDE_USER.displayName };
    showTemporaryLoginUi();
  }

  if (currentGuideItem) {
    syncGuideActions();
    renderComments();
  }
});

init();
