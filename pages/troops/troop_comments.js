import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  addDoc, collection, deleteDoc, doc, getDoc, onSnapshot,
  orderBy, query, serverTimestamp, updateDoc,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "../../audit.js";

const LIMIT = 300;
const ADMIN_ROLES = new Set(["admin", "party_leader", "alliance_leader", "master"]);
const troopId = new URLSearchParams(location.search).get("id") || "";
const form = document.getElementById("troopCommentForm");
const textarea = document.getElementById("troopCommentBody");
const lengthText = document.getElementById("troopCommentLength");
const loginHint = document.getElementById("troopCommentLoginHint");
const status = document.getElementById("troopCommentStatus");
const list = document.getElementById("troopCommentList");
const count = document.getElementById("troopCommentCount");
let user = null;
let profile = null;
let unsubscribe = null;

function clean(value) {
  return (value || "").toString().normalize("NFKC").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}
function validate(value) {
  const body = clean(value);
  if (!body) throw new Error("댓글을 입력해 주세요.");
  if (Array.from(body).length > LIMIT) throw new Error(`댓글은 ${LIMIT}자 이내로 입력해 주세요.`);
  return body;
}
function authorName() {
  return Array.from(clean(profile?.nickname || profile?.displayName || user?.displayName || user?.email || "유저")).slice(0, 40).join("");
}
function role() { return clean(profile?.role || "user").toLowerCase(); }
function isOwner(comment) { return Boolean(user?.uid && comment.authorUid === user.uid); }
function canDelete(comment) { return isOwner(comment) || ADMIN_ROLES.has(role()); }
function currentProfileImage() {
  return clean(
    profile?.profileImage
    || user?.photoURL
    || document.querySelector(".site-profile-avatar-img")?.getAttribute("src")
    || ""
  );
}
function formatDate(value) {
  const date = value?.toDate?.() || (value ? new Date(value) : null);
  if (!date || Number.isNaN(date.getTime())) return "방금";
  return new Intl.DateTimeFormat("ko-KR", { year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit" }).format(date);
}
function profileImageCandidates(value) {
  const raw = (value || "").toString().trim();
  if (!raw) return [];
  if (/^https?:\/\//i.test(raw) || raw.startsWith("/")) return [raw];
  const normalized = raw.replace(/^img\/profile\//, "").replace(/^\/?profile\//, "");
  if (/\.(png|jpe?g|gif|webp)$/i.test(normalized)) return [`/img/profile/${encodeURIComponent(normalized)}`];
  return [".png", ".jpg", ".jpeg", ".webp", ".gif"]
    .map((ext) => `/img/profile/${encodeURIComponent(normalized + ext)}`);
}
function setAvatar(avatar, imageValue, name) {
  const candidates = profileImageCandidates(imageValue);
  let index = 0;
  const fallback = () => {
    avatar.classList.remove("is-image");
    avatar.replaceChildren(Array.from(name || "U")[0]?.toUpperCase() || "U");
  };
  if (!candidates.length) return fallback();
  const image = document.createElement("img");
  image.alt = "";
  image.addEventListener("error", () => {
    index += 1;
    if (index < candidates.length) image.src = candidates[index];
    else fallback();
  });
  avatar.classList.add("is-image");
  avatar.replaceChildren(image);
  image.src = candidates[index];
}
function actionButton(label, className, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.addEventListener("click", handler);
  return button;
}
function editComment(card, comment) {
  const editForm = document.createElement("form");
  editForm.className = "troop-comment-edit-form";
  const body = document.createElement("textarea");
  body.rows = 3; body.maxLength = LIMIT; body.required = true; body.value = comment.body || "";
  const actions = document.createElement("div");
  actions.className = "troop-comment-edit-actions";
  const save = document.createElement("button");
  save.type = "submit"; save.className = "troop-comment-action primary"; save.textContent = "저장";
  actions.append(actionButton("취소", "troop-comment-action", () => renderCard(card, comment)), save);
  editForm.append(body, actions);
  editForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!isOwner(comment)) return;
    save.disabled = true;
    try {
      await updateDoc(doc(db, "troops_pages", troopId, "comments", comment.id), {
        body: validate(body.value), updatedAt: serverTimestamp(),
      });
      await writeAuditLog(`병종 댓글 수정: ${troopId}`, { type:"update", collection:"troops_pages/comments", docId:comment.id });
    } catch (error) { alert(error.message || "댓글을 수정할 수 없습니다."); save.disabled = false; }
  });
  card.replaceChildren(editForm);
  body.focus();
}
async function removeComment(comment) {
  if (!canDelete(comment) || !confirm("이 댓글을 삭제할까요?")) return;
  try {
    await deleteDoc(doc(db, "troops_pages", troopId, "comments", comment.id));
    await writeAuditLog(`병종 댓글 삭제: ${troopId}`, { type:"delete", collection:"troops_pages/comments", docId:comment.id });
  } catch (error) { alert(error.message || "댓글을 삭제할 수 없습니다."); }
}
function renderCard(card, comment) {
  card.className = "troop-comment-card";
  card.classList.toggle("is-own-comment", isOwner(comment));
  const avatar = document.createElement("span");
  avatar.className = "troop-comment-avatar";
  const avatarImage = comment.authorProfileImage || (isOwner(comment) ? currentProfileImage() : "");
  setAvatar(avatar, avatarImage, comment.authorName || "U");
  const content = document.createElement("div");
  content.className = "troop-comment-content";
  const meta = document.createElement("div");
  meta.className = "troop-comment-meta";
  const author = document.createElement("strong"); author.textContent = comment.authorName || "유저";
  const time = document.createElement("span"); time.textContent = `${formatDate(comment.createdAt)}${comment.updatedAt ? " · 수정됨" : ""}`;
  const body = document.createElement("p"); body.className = "troop-comment-body"; body.textContent = comment.body || "";
  meta.append(author, time); content.append(meta, body);
  const actions = document.createElement("div"); actions.className = "troop-comment-actions";
  if (isOwner(comment)) actions.append(actionButton("수정", "troop-comment-action", () => editComment(card, comment)));
  if (canDelete(comment)) actions.append(actionButton("삭제", "troop-comment-action danger", () => removeComment(comment)));
  card.replaceChildren(avatar, content, actions);

  if (isOwner(comment)) {
    [300, 1000, 2000].forEach((delay) => {
      window.setTimeout(() => {
        const image = currentProfileImage();
        if (card.isConnected && image && !avatar.querySelector("img")) {
          setAvatar(avatar, image, comment.authorName || "U");
        }
      }, delay);
    });
  }
}
function refreshOwnCommentAvatars() {
  const headerImage = document.querySelector(".site-profile-avatar-img");
  const image = currentProfileImage();
  if (!headerImage && !image) return;
  list.querySelectorAll(".troop-comment-card.is-own-comment .troop-comment-avatar").forEach((avatar) => {
    if (headerImage) {
      const clone = headerImage.cloneNode(true);
      clone.className = "";
      clone.alt = "";
      avatar.classList.add("is-image");
      avatar.replaceChildren(clone);
    } else {
      setAvatar(avatar, image, avatar.textContent || "U");
    }
  });
}
function render(snapshot) {
  count.textContent = String(snapshot.size);
  list.replaceChildren();
  if (snapshot.empty) {
    const empty = document.createElement("p"); empty.className = "troop-comment-empty";
    empty.textContent = "아직 댓글이 없습니다. 첫 댓글을 남겨보세요."; list.append(empty); return;
  }
  snapshot.docs.forEach((item) => {
    const card = document.createElement("article");
    renderCard(card, { id:item.id, ...item.data() });
    list.append(card);
  });
  [0, 400, 1200, 2200].forEach((delay) => window.setTimeout(refreshOwnCommentAvatars, delay));
}
function watchComments() {
  unsubscribe?.();
  if (!troopId) return;
  status.textContent = "댓글을 불러오는 중입니다.";
  unsubscribe = onSnapshot(
    query(collection(db, "troops_pages", troopId, "comments"), orderBy("createdAt", "asc")),
    (snapshot) => { status.textContent = ""; render(snapshot); },
    (error) => { console.error(error); status.textContent = "댓글을 불러올 수 없습니다."; },
  );
}
textarea?.addEventListener("input", () => { lengthText.textContent = `${Array.from(textarea.value).length} / ${LIMIT}`; });
form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!user) return alert("로그인이 필요합니다.");
  const submit = form.querySelector('button[type="submit"]'); submit.disabled = true;
  try {
    const ref = await addDoc(collection(db, "troops_pages", troopId, "comments"), {
      body: validate(textarea.value),
      authorUid:user.uid,
      authorName:authorName(),
      authorProfileImage:currentProfileImage().slice(0, 400),
      createdAt:serverTimestamp(),
    });
    textarea.value = ""; lengthText.textContent = `0 / ${LIMIT}`;
    await writeAuditLog(`병종 댓글 저장: ${troopId}`, { type:"create", collection:"troops_pages/comments", docId:ref.id });
  } catch (error) { alert(error.message || "댓글을 저장할 수 없습니다."); } finally { submit.disabled = false; }
});
onAuthStateChanged(auth, async (nextUser) => {
  user = nextUser; profile = null;
  if (user) {
    try { const snap = await getDoc(doc(db, "users", user.uid)); profile = snap.exists() ? snap.data() : null; } catch (error) { console.warn(error); }
  }
  form.hidden = !user; loginHint.hidden = Boolean(user);
  watchComments();
});
watchComments();
window.addEventListener("pagehide", () => unsubscribe?.(), { once:true });
