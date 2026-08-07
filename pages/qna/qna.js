import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "../../audit.js";

const LIMITS = {
  title: 20,
  body: 500,
  reply: 500,
};

const ADMIN_ROLES = new Set(["admin", "party_leader", "alliance_leader", "master"]);
const BLOCKED_PATTERNS = [
  /<\s*\/?\s*(script|iframe|object|embed|style|link|meta|svg|math)\b/i,
  /\bon[a-z]+\s*=/i,
  /javascript\s*:/i,
  /data\s*:\s*text\/html/i,
  /srcdoc\s*=/i,
  /\b(eval|Function|setTimeout|setInterval|import)\s*\(/i,
  /<\s*[a-z][^>]*>/i,
];

const questionForm = document.getElementById("questionForm");
const questionTitle = document.getElementById("questionTitle");
const questionBody = document.getElementById("questionBody");
const questionList = document.getElementById("questionList");
const qnaStatus = document.getElementById("qnaStatus");
const emptyText = document.getElementById("emptyText");
const questionToggleBtn = document.getElementById("questionToggleBtn");
const questionCancelBtn = document.getElementById("questionCancelBtn");

let currentUser = null;
let currentUserData = null;
let unsubscribePosts = null;
let selectedPostId = "";
const unsubscribeReplyCounts = new Map();
let unsubscribeDetailReplies = null;

function setStatus(message = "") {
  if (qnaStatus) qnaStatus.textContent = message;
}

function setQuestionFormOpen(open) {
  if (!questionForm || !questionToggleBtn) return;
  questionForm.hidden = !open;
  questionToggleBtn.hidden = open || !currentUser;
  questionToggleBtn.textContent = "질문 등록";
  questionToggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
  if (open) questionTitle?.focus();
}

function getRole() {
  return (currentUserData?.role || "user").toString().trim().toLowerCase();
}

function isAdminRole() {
  return ADMIN_ROLES.has(getRole());
}

function displayName() {
  return currentUserData?.nickname || currentUser?.displayName || currentUser?.email || "유저";
}

const authorProfileCache = new Map();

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

function setAuthorAvatar(avatar, imageValue, name) {
  const candidates = profileImageCandidates(imageValue);
  let index = 0;

  function showFallback() {
    avatar.classList.remove("is-image");
    avatar.replaceChildren((name || "U").trim().slice(0, 1).toUpperCase() || "U");
  }

  if (!candidates.length) {
    showFallback();
    return;
  }

  const image = document.createElement("img");
  image.alt = "";
  image.className = "qna-avatar-img";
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

async function hydrateAuthorAvatar(avatar, uid, fallbackName) {
  if (!uid) return;
  if (!authorProfileCache.has(uid)) {
    try {
      const snap = await getDoc(doc(db, "users", uid));
      authorProfileCache.set(uid, snap.exists() ? snap.data() : null);
    } catch (error) {
      console.warn("author profile image load failed", error);
      authorProfileCache.set(uid, null);
    }
  }

  const profile = authorProfileCache.get(uid);
  if (profile?.profileImage) {
    setAuthorAvatar(avatar, profile.profileImage, profile.nickname || fallbackName);
  }
}

function createAuthorLine(item, timeText, mode = "post") {
  const name = item?.authorName || "유저";
  const line = document.createElement("div");
  line.className = `qna-author-line ${mode === "reply" ? "reply-author-line" : "post-author-line"}`;

  const avatar = document.createElement("span");
  avatar.className = "qna-avatar";
  setAuthorAvatar(avatar, item?.authorProfileImage || "", name);
  hydrateAuthorAvatar(avatar, item?.authorUid, name);

  const author = document.createElement("span");
  author.className = mode === "reply" ? "reply-author" : "qna-author-name";
  author.textContent = name;

  const time = document.createElement("span");
  time.className = mode === "reply" ? "reply-meta" : "qna-author-time";
  time.textContent = timeText;

  line.append(avatar, author, time);
  return line;
}

function prependAuthorAvatar(container, item) {
  const name = item?.authorName || "유저";
  const avatar = document.createElement("span");
  avatar.className = "qna-avatar";
  setAuthorAvatar(avatar, item?.authorProfileImage || "", name);
  hydrateAuthorAvatar(avatar, item?.authorUid, name);
  container.prepend(avatar);
}

function isOwner(item) {
  return Boolean(currentUser?.uid && item?.authorUid === currentUser.uid);
}

function canEditOwn(item) {
  return isOwner(item) && !isAdminRole();
}

function canDeleteItem(item) {
  return isAdminRole() || isOwner(item);
}

function normalizeInput(value) {
  return (value || "")
    .toString()
    .normalize("NFKC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
}

function textLength(value) {
  return Array.from(value || "").length;
}

function hasBlockedPattern(value) {
  return BLOCKED_PATTERNS.some((pattern) => pattern.test(value));
}

function validateText(value, limit, label) {
  const normalized = normalizeInput(value);
  if (!normalized) throw new Error(`${label}을 입력하세요.`);
  if (textLength(normalized) > limit) throw new Error(`${label}은 ${limit}자 이내로 입력하세요.`);
  if (hasBlockedPattern(normalized)) {
    throw new Error(`${label}에는 HTML, 스크립트, 이벤트 코드 형태의 내용은 사용할 수 없습니다.`);
  }
  return normalized;
}

function formatTime(value) {
  const date = value?.toDate?.() || (value ? new Date(value) : null);
  if (!date || Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatShortDate(value) {
  const date = value?.toDate?.() || (value ? new Date(value) : null);
  if (!date || Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("ko-KR", {
    month: "2-digit",
    day: "2-digit",
  });
}

function clearReplyCountSubscriptions(activePostIds) {
  const active = new Set(activePostIds);
  unsubscribeReplyCounts.forEach((unsubscribe, postId) => {
    if (active.has(postId)) return;
    unsubscribe();
    unsubscribeReplyCounts.delete(postId);
  });
}

function clearDetailReplySubscription() {
  unsubscribeDetailReplies?.();
  unsubscribeDetailReplies = null;
}

function createButton(label, className, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

function renderEditQuestion(card, post) {
  const form = document.createElement("form");
  form.className = "qna-edit-form";

  const title = document.createElement("input");
  title.className = "qna-edit-input";
  title.type = "text";
  title.maxLength = LIMITS.title;
  title.value = post.title || "";

  const body = document.createElement("textarea");
  body.className = "qna-edit-textarea";
  body.maxLength = LIMITS.body;
  body.rows = 5;
  body.value = post.body || "";

  const actions = document.createElement("div");
  actions.className = "qna-edit-actions";

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "취소";
  cancel.addEventListener("click", () => renderPostDetail(card, post));

  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "저장";

  actions.append(cancel, save);
  form.append(title, body, actions);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!canEditOwn(post)) return;

    try {
      await updateDoc(doc(db, "qna_posts", post.id), {
        title: validateText(title.value, LIMITS.title, "제목"),
        body: validateText(body.value, LIMITS.body, "본문"),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(`QnA 질문 수정: ${title.value}`, { type: "update", collection: "qna_posts", docId: post.id });
    } catch (error) {
      alert(error.message || "질문을 수정할 수 없습니다.");
    }
  });

  card.replaceChildren(form);
}

async function deleteQuestion(post) {
  if (!canDeleteItem(post)) return;
  if (!confirm("이 질문을 삭제할까요? 댓글도 함께 보이지 않게 됩니다.")) return;

  try {
    await deleteDoc(doc(db, "qna_posts", post.id));
    await writeAuditLog(`QnA 질문 삭제: ${post.title || post.id}`, { type: "delete", collection: "qna_posts", docId: post.id });
    if (selectedPostId === post.id) selectedPostId = "";
  } catch (error) {
    console.error(error);
    alert("질문을 삭제할 수 없습니다.");
  }
}

function renderPostDetail(card, post) {
  card.className = "qna-card qna-detail-card";
  card.replaceChildren();

  const head = document.createElement("div");
  head.className = "qna-card-head";

  const titleWrap = document.createElement("div");
  const title = document.createElement("h3");
  title.className = "qna-title";
  title.textContent = post.title || "질문";

  const meta = document.createElement("div");
  meta.className = "qna-meta";
  meta.textContent = `${post.authorName || "유저"} · ${formatTime(post.createdAt) || "방금"}`;
  if (post.updatedAt) meta.textContent += " · 수정됨";

  meta.classList.add("qna-author-line", "post-author-line");
  prependAuthorAvatar(meta, post);
  titleWrap.append(title, meta);

  const actions = document.createElement("div");
  actions.className = "qna-actions";
  if (canEditOwn(post)) {
    actions.append(createButton("수정", "qna-action", () => renderEditQuestion(card, post)));
    actions.append(createButton("삭제", "qna-action danger", () => deleteQuestion(post)));
  } else if (canDeleteItem(post)) {
    actions.append(createButton("삭제", "qna-action danger", () => deleteQuestion(post)));
  }

  head.append(titleWrap, actions);

  const body = document.createElement("p");
  body.className = "qna-body";
  body.textContent = post.body || "";

  const replies = document.createElement("section");
  replies.className = "qna-replies";

  const replyList = document.createElement("div");
  replyList.className = "reply-list";
  replies.appendChild(replyList);

  if (currentUser) {
    replies.appendChild(createReplyForm(post));
  }

  card.append(head, body, replies);
  watchDetailReplies(post, replyList);
}

function createPostRow(post, number) {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "qna-list-row";
  row.setAttribute("aria-expanded", selectedPostId === post.id ? "true" : "false");
  if (selectedPostId === post.id) row.classList.add("is-selected");

  const postNumber = document.createElement("span");
  postNumber.className = "qna-list-number";
  postNumber.textContent = String(number);

  const title = document.createElement("span");
  title.className = "qna-list-title";
  title.textContent = post.title || "질문";

  const count = document.createElement("span");
  count.className = "qna-list-comments";
  count.textContent = "댓글 0";

  row.append(postNumber, title, count);
  row.addEventListener("click", () => {
    selectedPostId = selectedPostId === post.id ? "" : post.id;
    renderPostsFromCache();
  });

  watchReplyCount(post.id, count);
  return row;
}

function renderReply(replyList, post, reply) {
  const card = document.createElement("article");
  card.className = "reply-card";

  const top = document.createElement("div");
  top.className = "reply-top";

  const meta = document.createElement("div");
  const author = document.createElement("div");
  author.className = "reply-author";
  author.textContent = reply.authorName || "유저";

  const time = document.createElement("div");
  time.className = "reply-meta";
  time.textContent = formatShortDate(reply.createdAt) || "방금";
  if (reply.updatedAt) time.textContent += " · 수정됨";
  meta.className = "qna-author-line reply-author-line";
  meta.append(author, time);
  prependAuthorAvatar(meta, reply);

  const actions = document.createElement("div");
  actions.className = "reply-actions";
  if (canEditOwn(reply)) {
    actions.append(createButton("수정", "qna-action", () => renderEditReply(card, post, reply)));
    actions.append(createButton("삭제", "qna-action danger", () => deleteReply(post, reply)));
  } else if (canDeleteItem(reply)) {
    actions.append(createButton("삭제", "qna-action danger", () => deleteReply(post, reply)));
  }

  top.append(meta, actions);

  const body = document.createElement("p");
  body.className = "reply-body";
  body.textContent = reply.body || "";

  card.append(top, body);
  replyList.appendChild(card);
}

function renderEditReply(card, post, reply) {
  const form = document.createElement("form");
  form.className = "qna-edit-form";

  const body = document.createElement("textarea");
  body.className = "qna-edit-textarea";
  body.maxLength = LIMITS.reply;
  body.rows = 3;
  body.value = reply.body || "";

  const actions = document.createElement("div");
  actions.className = "qna-edit-actions";

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "취소";
  cancel.addEventListener("click", () => {
    const list = card.parentElement;
    if (!list) return;
    card.remove();
    renderReply(list, post, reply);
  });

  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "저장";

  actions.append(cancel, save);
  form.append(body, actions);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!canEditOwn(reply)) return;

    try {
      await updateDoc(doc(db, "qna_posts", post.id, "replies", reply.id), {
        body: validateText(body.value, LIMITS.reply, "댓글"),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(`QnA 댓글 수정: ${post.title || post.id}`, { type: "update", collection: "qna_posts/replies", docId: reply.id });
    } catch (error) {
      alert(error.message || "댓글을 수정할 수 없습니다.");
    }
  });

  card.replaceChildren(form);
}

async function deleteReply(post, reply) {
  if (!canDeleteItem(reply)) return;
  if (!confirm("이 댓글을 삭제할까요?")) return;

  try {
    await deleteDoc(doc(db, "qna_posts", post.id, "replies", reply.id));
    await writeAuditLog(`QnA 댓글 삭제: ${post.title || post.id}`, { type: "delete", collection: "qna_posts/replies", docId: reply.id });
  } catch (error) {
    console.error(error);
    alert("댓글을 삭제할 수 없습니다.");
  }
}

function createReplyForm(post) {
  const form = document.createElement("form");
  form.className = "reply-form";

  const label = document.createElement("label");
  const labelText = document.createElement("span");
  labelText.textContent = "댓글";

  const textarea = document.createElement("textarea");
  textarea.maxLength = LIMITS.reply;
  textarea.rows = 3;
  textarea.placeholder = "500자 이내";
  textarea.required = true;

  label.append(labelText, textarea);

  const button = document.createElement("button");
  button.type = "submit";
  button.textContent = "댓글 등록";

  form.append(label, button);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!currentUser) {
      alert("로그인이 필요합니다.");
      return;
    }

    try {
      const body = validateText(textarea.value, LIMITS.reply, "댓글");
      const ref = await addDoc(collection(db, "qna_posts", post.id, "replies"), {
        body,
        authorUid: currentUser.uid,
        authorName: displayName(),
        createdAt: serverTimestamp(),
      });
      textarea.value = "";
      await writeAuditLog(`QnA 댓글 저장: ${post.title || post.id}`, { type: "create", collection: "qna_posts/replies", docId: ref.id });
    } catch (error) {
      alert(error.message || "댓글을 저장할 수 없습니다.");
    }
  });

  return form;
}

function watchReplyCount(postId, countElement) {
  unsubscribeReplyCounts.get(postId)?.();

  const repliesQuery = query(collection(db, "qna_posts", postId, "replies"), orderBy("createdAt", "asc"));
  const unsubscribe = onSnapshot(
    repliesQuery,
    (snap) => {
      countElement.textContent = `댓글 ${snap.size}`;
    },
    (error) => {
      console.error(error);
      countElement.textContent = "댓글 -";
    },
  );

  unsubscribeReplyCounts.set(postId, unsubscribe);
}

function watchDetailReplies(post, replyList) {
  clearDetailReplySubscription();

  const repliesQuery = query(collection(db, "qna_posts", post.id, "replies"), orderBy("createdAt", "asc"));
  unsubscribeDetailReplies = onSnapshot(
    repliesQuery,
    (snap) => {
      replyList.replaceChildren();
      snap.docs.forEach((item) => {
        renderReply(replyList, post, { id: item.id, ...item.data() });
      });
    },
    (error) => {
      console.error(error);
    },
  );
}

let cachedPosts = [];

function renderPostsFromCache() {
  renderPosts(cachedPosts);
}

function renderPosts(posts) {
  cachedPosts = posts;
  questionList.replaceChildren();
  emptyText.hidden = posts.length > 0;

  const activePostIds = posts.map((post) => post.id);
  clearReplyCountSubscriptions(activePostIds);

  if (!posts.some((post) => post.id === selectedPostId)) {
    selectedPostId = "";
    clearDetailReplySubscription();
  }

  const board = document.createElement("section");
  board.className = "qna-board";

  posts.forEach((post, index) => {
    board.appendChild(createPostRow(post, posts.length - index));
  });

  questionList.appendChild(board);

  const selectedPost = posts.find((post) => post.id === selectedPostId);
  if (selectedPost) {
    const detail = document.createElement("article");
    renderPostDetail(detail, selectedPost);
    questionList.appendChild(detail);
  } else {
    clearDetailReplySubscription();
  }
}

function startPostWatcher() {
  unsubscribePosts?.();
  const postsQuery = query(collection(db, "qna_posts"), orderBy("createdAt", "desc"));

  unsubscribePosts = onSnapshot(
    postsQuery,
    (snap) => {
      setStatus("");
      renderPosts(snap.docs.map((item) => ({ id: item.id, ...item.data() })));
    },
    (error) => {
      console.error(error);
      setStatus("QnA 목록을 불러올 수 없습니다.");
    },
  );
}

questionForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentUser) {
    alert("로그인하면 질문을 등록할 수 있습니다.");
    return;
  }

  try {
    const title = validateText(questionTitle.value, LIMITS.title, "제목");
    const body = validateText(questionBody.value, LIMITS.body, "본문");

    const ref = await addDoc(collection(db, "qna_posts"), {
      title,
      body,
      authorUid: currentUser.uid,
      authorName: displayName(),
      createdAt: serverTimestamp(),
    });

    questionForm.reset();
    await writeAuditLog(`QnA 질문 저장: ${title}`, { type: "create", collection: "qna_posts", docId: ref.id });
    setQuestionFormOpen(false);
  } catch (error) {
    alert(error.message || "질문을 저장할 수 없습니다.");
  }
});

questionToggleBtn?.addEventListener("click", () => {
  if (!currentUser) {
    alert("로그인하면 질문을 등록할 수 있습니다.");
    return;
  }
  setQuestionFormOpen(questionForm.hidden);
});

questionCancelBtn?.addEventListener("click", () => {
  setQuestionFormOpen(false);
});

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  currentUserData = null;

  if (user) {
    try {
      const snap = await getDoc(doc(db, "users", user.uid));
      currentUserData = snap.exists() ? snap.data() : null;
    } catch (error) {
      console.error(error);
    }
  }

  setQuestionFormOpen(false);
  if (!user) setStatus("로그인하면 질문과 답장을 작성할 수 있습니다.");
  startPostWatcher();
});


