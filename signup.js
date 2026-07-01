import { auth, db } from "./firebase.js?v=20260602-oauth-redirect";
import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  onAuthStateChanged,
  signOut,
  setPersistence,
  browserLocalPersistence,
  signInWithCredential,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";

import {
  doc,
  getDoc,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

// DOM
const loginBtn = document.getElementById("loginBtn");
const logoutBtn = document.getElementById("logoutBtn");
const userLabel = document.getElementById("userLabel");
const adminPanel = document.getElementById("adminPanel");
let profileCard = document.getElementById("profileCard");
let profileName = document.getElementById("profileName");
let profileRole = document.getElementById("profileRole");
const GOOGLE_CLIENT_ID =
  "243128264153-1f5idlu6htbtd5m2io7mnkfltbb4u3f1.apps.googleusercontent.com";
const GOOGLE_IDENTITY_PROMPT_TIMEOUT_MS = 3500;
const GOOGLE_OAUTH_STATE_KEY = "acre.googleOAuthState";
const GOOGLE_OAUTH_RETURN_KEY = "acre.googleOAuthReturnTo";

const authPersistenceReady = setPersistence(auth, browserLocalPersistence).catch((e) => {
  console.error("auth persistence error:", e);
});
let googleTokenClient = null;
let pendingTokenLogin = null;

const ROLE_LABELS = {
  master: "\uB9C8\uC2A4\uD130",
  party_leader: "\uD30C\uD2F0\uC7A5",
  admin: "\uC5B4\uB4DC\uBBFC",
  user: "\uC720\uC800",
};

function ensureProfileCard() {
  const header = document.querySelector("header");
  if (!header) return;

  if (!document.getElementById("siteProfileCardStyle")) {
    const style = document.createElement("style");
    style.id = "siteProfileCardStyle";
    style.textContent = `
      .site-profile-card{
        position:absolute; top:20px; left:20px; z-index:30;
        min-height:48px; max-width:220px; align-items:center; gap:9px;
        padding:7px 14px 7px 9px; border:1px solid rgba(93,78,61,.28) !important;
        border-radius:999px !important; background:rgba(248,246,241,.82) !important;
        box-shadow:0 10px 28px rgba(45,36,27,.12), inset 0 1px 0 rgba(255,255,255,.72) !important;
        color:#2F3134 !important; cursor:pointer;
      }
      .site-profile-card:hover{ background:rgba(248,246,241,.94) !important; transform:translateY(-1px); }
      .site-profile-avatar{ width:34px; height:34px; flex:0 0 auto; display:grid; place-items:center; border-radius:50%; background:#5F4A2D; color:#FFF8EA; font-weight:1000; box-shadow:inset 0 0 0 2px rgba(255,255,255,.28); }
      .site-profile-avatar.is-image{ background-color:#F3EDDC; color:transparent; overflow:hidden; }
      .site-profile-avatar-img{ width:100%; height:100%; object-fit:contain; image-rendering:pixelated; display:block; }
      .site-profile-text{ min-width:0; display:flex; flex-direction:column; align-items:flex-start; line-height:1.15; }
      .site-profile-text span{ max-width:145px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:14px; font-weight:1000; }
      .site-profile-text small{ margin-top:3px; color:#746958; font-size:11px; font-weight:800; }
      @media (max-width:480px){
        .site-profile-card{ top:12px; left:12px; min-height:42px; padding:6px 10px 6px 7px; }
        .site-profile-avatar{ width:30px; height:30px; }
        .site-profile-text span{ max-width:100px; font-size:13px; }
        .site-profile-text small{ font-size:10px; }
      }
    `;
    document.head.appendChild(style);
  }

  if (!profileCard) {
    profileCard = document.createElement("button");
    profileCard.id = "profileCard";
    profileCard.type = "button";
    profileCard.style.display = "none";
    profileCard.innerHTML = `
      <span class="home-profile-avatar site-profile-avatar">P</span>
      <span class="home-profile-text site-profile-text">
        <span id="profileName">\uD504\uB85C\uD544</span>
        <small id="profileRole">\uB0B4 \uC815\uBCF4</small>
      </span>
    `;
    header.prepend(profileCard);
    profileName = document.getElementById("profileName");
    profileRole = document.getElementById("profileRole");
  }

  profileCard.classList.add("home-profile-card", "site-profile-card");
  profileCard.addEventListener("click", () => {
    location.href = `${location.origin}/profile.html`;
  });
}

function displayRole(role) {
  return ROLE_LABELS[(role || "user").toString().trim().toLowerCase()] || role || "\uC720\uC800";
}

function resolveProfileImageSrc(value) {
  const raw = (value || "").toString().trim();
  if (!raw) return "";
  if (/^(https?:|data:|blob:)/i.test(raw)) return raw;
  if (raw.startsWith("/")) return `${location.origin}${raw}`;
  return `${location.origin}/${raw.replace(/^\.?\//, "")}`;
}

function profileImageCandidates(value) {
  const raw = (value || "").toString().trim();
  if (!raw) return [];
  if (/^(https?:|data:|blob:)/i.test(raw) || raw.includes(".")) {
    return [resolveProfileImageSrc(raw)];
  }
  if (raw.startsWith("/")) {
    return [".png", ".jpg", ".jpeg", ".webp", ".PNG", ".JPG", ".JPEG", ".WEBP"]
      .map((ext) => `${location.origin}${raw}${ext}`);
  }
  return [".png", ".jpg", ".jpeg", ".webp", ".PNG", ".JPG", ".JPEG", ".WEBP"]
    .map((ext) => `${location.origin}/img/profile/${encodeURIComponent(raw + ext)}`);
}

function applyImageFallback(img, value) {
  const candidates = profileImageCandidates(value);
  let index = 0;
  img.onerror = () => {
    index += 1;
    if (index < candidates.length) {
      img.src = candidates[index];
    } else {
      img.style.display = "none";
    }
  };
  img.style.display = "";
  img.src = candidates[0] || "";
}

function setProfileAvatar(avatar, imageValue, name) {
  if (!avatar) return;
  const raw = (imageValue || "").toString().trim();
  let image = avatar.querySelector(".site-profile-avatar-img");
  if (raw) {
    if (!image) {
      image = document.createElement("img");
      image.className = "site-profile-avatar-img";
      image.alt = "\uD504\uB85C\uD544 \uC774\uBBF8\uC9C0";
      avatar.append(image);
    }
    avatar.textContent = "";
    avatar.classList.add("is-image");
    avatar.append(image);
    applyImageFallback(image, raw);
  } else {
    image?.remove();
    avatar.classList.remove("is-image");
    avatar.textContent = (name || "P").trim().slice(0, 1).toUpperCase();
  }
}

ensureProfileCard();

function debugAuth(...args) {
  if (new URLSearchParams(location.search).has("authdebug")) {
    console.log("[auth]", ...args);
    document.body.dataset.authDebug = args
      .map((v) => (typeof v === "string" ? v : JSON.stringify(v)))
      .join(" ");
  }
}

// iPadOS ?¬í•¨??ëª¨ë°”??ê°ì?(?ì—… ì°¨ë‹¨ ?Œí”¼??
function createOAuthState() {
  const values = new Uint32Array(4);
  crypto.getRandomValues(values);
  return Array.from(values, (value) => value.toString(16)).join("");
}

function buildGoogleOAuthRedirectUrl() {
  const state = createOAuthState();
  sessionStorage.setItem(GOOGLE_OAUTH_STATE_KEY, state);
  sessionStorage.setItem(
    GOOGLE_OAUTH_RETURN_KEY,
    `${location.pathname}${location.search}${location.hash}`
  );

  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: `${location.origin}/index.html`,
    response_type: "token",
    scope: "profile email",
    prompt: "select_account",
    state,
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function completeGoogleOAuthRedirect() {
  if (!location.hash.includes("access_token=")) return null;

  const params = new URLSearchParams(location.hash.slice(1));
  const accessToken = params.get("access_token");
  const returnedState = params.get("state");
  const expectedState = sessionStorage.getItem(GOOGLE_OAUTH_STATE_KEY);
  sessionStorage.removeItem(GOOGLE_OAUTH_STATE_KEY);

  history.replaceState(null, "", `${location.pathname}${location.search}`);

  if (!accessToken) throw new Error("Google access token is empty");
  if (expectedState && returnedState !== expectedState) {
    throw new Error("Google OAuth state mismatch");
  }

  const credential = GoogleAuthProvider.credential(null, accessToken);
  return signInWithCredential(auth, credential);
}

function consumeOAuthReturnTo() {
  const value = sessionStorage.getItem(GOOGLE_OAUTH_RETURN_KEY);
  sessionStorage.removeItem(GOOGLE_OAUTH_RETURN_KEY);
  if (!value || value === `${location.pathname}${location.search}${location.hash}`) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

function isMobileDevice() {
  const ua = navigator.userAgent || "";
  const basic = /Android|iPhone|iPad|iPod/i.test(ua);
  const iPadOSLikeMac =
    /Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1;
  return basic || iPadOSLikeMac;
}

function shouldFallbackToRedirect(error) {
  const code = error?.code || "";
  return (
    code === "auth/popup-blocked" ||
    code === "auth/popup-closed-by-user" ||
    code === "auth/cancelled-popup-request" ||
    code === "auth/operation-not-supported-in-this-environment"
  );
}

function loadGoogleIdentityScript() {
  if (window.google?.accounts?.id) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-google-identity="true"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Google Identity script load failed")), { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.dataset.googleIdentity = "true";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Google Identity script load failed"));
    document.head.appendChild(script);
  });
}

async function signInWithGoogleIdentity() {
  await loadGoogleIdentityScript();

  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("Google Identity prompt timed out"));
    }, GOOGLE_IDENTITY_PROMPT_TIMEOUT_MS);

    window.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      auto_select: false,
      cancel_on_tap_outside: false,
      callback: async (response) => {
        try {
          if (!response?.credential) throw new Error("Google credential is empty");
          const credential = GoogleAuthProvider.credential(response.credential);
          const result = await signInWithCredential(auth, credential);
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve(result);
          }
        } catch (e) {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            reject(e);
          }
        }
      },
    });

    window.google.accounts.id.prompt((notification) => {
      if (settled) return;
      if (notification.isNotDisplayed() || notification.isSkippedMoment()) {
        settled = true;
        window.clearTimeout(timer);
        reject(new Error(notification.getNotDisplayedReason?.() || notification.getSkippedReason?.() || "Google Identity prompt unavailable"));
      }
    });
  });
}

async function signInWithGoogleAccessToken() {
  return new Promise((resolve, reject) => {
    if (!googleTokenClient) {
      reject(new Error("Google token client is not ready"));
      return;
    }

    pendingTokenLogin = { resolve, reject };
    googleTokenClient.requestAccessToken();
  });
}

loadGoogleIdentityScript()
  .then(() => {
    googleTokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: "profile email",
      prompt: "select_account",
      callback: async (response) => {
        const pending = pendingTokenLogin;
        pendingTokenLogin = null;
        if (!pending) return;

        try {
          if (response?.error) throw new Error(response.error);
          if (!response?.access_token) throw new Error("Google access token is empty");
          const credential = GoogleAuthProvider.credential(null, response.access_token);
          const result = await signInWithCredential(auth, credential);
          pending.resolve(result);
        } catch (e) {
          pending.reject(e);
        }
      },
      error_callback: (error) => {
        const pending = pendingTokenLogin;
        pendingTokenLogin = null;
        if (!pending) return;
        pending.reject(error instanceof Error ? error : new Error(JSON.stringify(error)));
      },
    });
    debugAuth("google token client ready");
  })
  .catch((e) => {
    console.error("google identity script preload error:", e);
    debugAuth("google token client preload error", e?.message || e);
  });

async function ensureMemberOrGoSignup(user) {
  const ref = doc(db, "users", user.uid);
  const snap = await getDoc(ref);

  // ì²?ë¡œê·¸???Œì› ë¬¸ì„œ ?†ìŒ) => signup.htmlë¡?? ë„
  if (!snap.exists()) {
    sessionStorage.setItem(
      "pendingUser",
      JSON.stringify({
        uid: user.uid,
        email: user.email ?? "",
        displayName: user.displayName ?? "",
        photoURL: user.photoURL ?? "",
      })
    );
    location.href = `${location.origin}/signup.html`;
    return null;
  }
  return snap.data();
}

function showSignedOutUi() {
  if (userLabel) userLabel.textContent = "";
  if (loginBtn) loginBtn.style.display = "";
  if (logoutBtn) logoutBtn.style.display = "none";
  if (profileCard) profileCard.style.display = "none";
  if (adminPanel) adminPanel.style.display = "none";
}

function showSignedInUi(user, userData = null) {
  const name =
    userData?.nickname ||
    userData?.email ||
    user.displayName ||
    user.email ||
    "";
  if (userLabel) userLabel.textContent = name;
  if (loginBtn) loginBtn.style.display = "none";
  if (logoutBtn) logoutBtn.style.display = "";

  if (profileCard) profileCard.style.display = "flex";
  if (profileName) profileName.textContent = name || "\uD504\uB85C\uD544";
  if (profileRole) profileRole.textContent = displayRole(userData?.role || "user");
  const avatar = profileCard?.querySelector(".home-profile-avatar, .site-profile-avatar");
  setProfileAvatar(avatar, userData?.profileImage || "", name);
}

// 1) redirect ê²°ê³¼ ì²˜ë¦¬ (ëª¨ë°”??redirect ë¡œê·¸????ë³µê??ˆì„ ??
(async () => {
  try {
    await authPersistenceReady;
    const googleOAuthResult = await completeGoogleOAuthRedirect();
    if (googleOAuthResult?.user) {
      debugAuth("google oauth redirect result", googleOAuthResult.user.email || null);
      showSignedInUi(googleOAuthResult.user);
      const userData = await ensureMemberOrGoSignup(googleOAuthResult.user);
      if (userData) showSignedInUi(googleOAuthResult.user, userData);
      const returnTo = consumeOAuthReturnTo();
      if (returnTo) location.replace(returnTo);
      return;
    }

    const result = await getRedirectResult(auth);
    debugAuth("redirect result", result?.user?.email || null);
    if (result?.user) {
      showSignedInUi(result.user);
      const userData = await ensureMemberOrGoSignup(result.user);
      if (userData) showSignedInUi(result.user, userData);
      const returnTo = consumeOAuthReturnTo();
      if (returnTo) location.replace(returnTo);
    }
  } catch (e) {
    console.error("redirect login error:", e);
  }
})();

// 2) ë¡œê·¸??ë²„íŠ¼
loginBtn?.addEventListener("click", async () => {
  debugAuth("login click");
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  debugAuth("login with google oauth redirect");
  location.assign(buildGoogleOAuthRedirectUrl());
  return;

  try {
    debugAuth("login with google access token");
    const result = await signInWithGoogleAccessToken();
    await ensureMemberOrGoSignup(result.user);
    return;
  } catch (error) {
    console.error("google access token login error:", error);
    debugAuth("google access token error", error?.code || error?.message || error);
    debugAuth("fallback to google oauth redirect");
    location.assign(buildGoogleOAuthRedirectUrl());
    return;
  }

  try {
    debugAuth("login with google identity");
    const result = await signInWithGoogleIdentity();
    await ensureMemberOrGoSignup(result.user);
    return;
  } catch (e) {
    console.error("google identity login error:", e);
    debugAuth("google identity error", e?.message || e);

    if (typeof window.open !== "function") {
      const message = e?.message || String(e);
      if (userLabel) userLabel.textContent = `ë¡œê·¸???¤íŒ¨: ${message}`;
      return;
    }
  }

  try {
    debugAuth("login with popup");
    const result = await signInWithPopup(auth, provider);
    await ensureMemberOrGoSignup(result.user);
  } catch (error) {
    if (!shouldFallbackToRedirect(error)) {
      console.error("popup login error:", error);
      throw error;
    }

    debugAuth("popup fallback to redirect", error?.code || error?.message || error);
    await signInWithRedirect(auth, provider);
  }
});

// 3) ë¡œê·¸?„ì›ƒ ë²„íŠ¼
logoutBtn?.addEventListener("click", async () => {
  await signOut(auth);
  // onAuthStateChangedê°€ UIë¥??•ë¦¬?˜ë?ë¡??¬ê¸°??ìµœì†Œë§?
});

// 4) ë¡œê·¸???íƒœ UI/ê¶Œí•œ/?´ë“œë¯?ì²˜ë¦¬
onAuthStateChanged(auth, async (user) => {
  // ???˜ì´ì§€??ë¡œê·¸??UIê°€ ?†ì„ ?˜ë„ ?ˆìœ¼?? ?†ë‹¤ë©?ì¡°ìš©??ì¢…ë£Œ
  debugAuth("state changed", user?.email || null);

  if (!user) {
    showSignedOutUi();
    return;
  }

  // Firestore ì¡°íšŒê°€ ??±°???¤íŒ¨?´ë„ ë¡œê·¸???íƒœ??ì¦‰ì‹œ ë³´ì—¬ì¤€??
  showSignedInUi(user);

  // ?Œì› ?¬ë? ?•ì¸(?†ìœ¼ë©?signup.htmlë¡?ë³´ëƒ„)
  let userData = null;
  try {
    userData = await ensureMemberOrGoSignup(user);
    if (!userData) return;
    showSignedInUi(user, userData);
  } catch (e) {
    console.error("user profile load error:", e);
    if (adminPanel) adminPanel.style.display = "none";
    return;
  }

  // ë§ˆìŠ¤?°ë§Œ ?´ë“œë¯??¸ì¶œ
  // ê´€ë¦¬ì ?œëŠ” main.js????•  ê´€ë¦?UIê°€ ?´ë‹¹?œë‹¤.
});
