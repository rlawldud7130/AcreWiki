import { auth, db } from "./firebase.js";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

const LOG_COLLECTION = "audit_logs";

async function getCurrentUserProfile() {
  const user = auth.currentUser;
  if (!user) return null;

  let profile = {};
  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    profile = snap.exists() ? snap.data() : {};
  } catch (error) {
    console.warn("audit profile lookup failed", error);
  }

  return {
    uid: user.uid,
    email: user.email || profile.email || "",
    nickname: profile.nickname || profile.displayName || user.displayName || user.email || "알 수 없음",
  };
}

export async function writeAuditLog(content, details = {}) {
  try {
    const actor = await getCurrentUserProfile();
    if (!actor) return;

    await addDoc(collection(db, LOG_COLLECTION), {
      nickname: actor.nickname,
      email: actor.email,
      uid: actor.uid,
      content: String(content || "").slice(0, 500),
      details,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn("audit log failed", error);
  }
}
