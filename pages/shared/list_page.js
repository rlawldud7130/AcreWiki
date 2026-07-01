import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

const WRITE_ROLES = new Set(["admin", "party_leader", "master"]);

export function canWriteRole(role) {
  return WRITE_ROLES.has((role || "").toString().trim().toLowerCase());
}

export async function getUserRole(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? snap.data().role || "" : "";
}

export function watchOrderedCollection(collectionName, onItems, onError) {
  const q = query(collection(db, collectionName), orderBy("createdAt", "desc"));

  return onSnapshot(
    q,
    (snap) => {
      onItems(snap.docs.map((item) => ({ id: item.id, ...item.data() })));
    },
    (error) => {
      console.error(error);
      onError?.(error);
    }
  );
}

export function setupAddCard(addCard, addPageUrl, onWriteAccessChange) {
  let canWrite = false;
  const isLink = addCard?.tagName?.toLowerCase() === "a";

  function applyHiddenState() {
    if (!addCard) return;

    addCard.hidden = !canWrite;
    addCard.setAttribute("aria-hidden", canWrite ? "false" : "true");
    addCard.tabIndex = canWrite ? 0 : -1;

    if (canWrite) {
      addCard.style.removeProperty("display");
      if (isLink) addCard.href = addPageUrl;
    } else {
      addCard.style.display = "none";
      if (isLink) addCard.removeAttribute("href");
    }
  }

  function setVisible(nextCanWrite = canWrite) {
    canWrite = !!nextCanWrite;
    applyHiddenState();
    onWriteAccessChange?.(canWrite);
  }

  setVisible(false);

  addCard?.addEventListener("click", (event) => {
    if (!canWrite) {
      event.preventDefault();
      return;
    }
    location.href = addPageUrl;
  });

  const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
    if (!user) {
      setVisible(false);
      return;
    }

    try {
      setVisible(canWriteRole(await getUserRole(user.uid)));
    } catch (error) {
      console.error(error);
      setVisible(false);
    }
  });

  window.addEventListener("pageshow", () => setVisible());

  return {
    get canWrite() {
      return canWrite;
    },
    setVisible,
    unsubscribeAuth,
  };
}

