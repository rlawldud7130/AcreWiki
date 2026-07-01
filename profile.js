import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "./audit.js";

const ROLE_LABEL = {
  user: "\uC77C\uBC18",
  admin: "\uAD00\uB9AC\uC790",
  party_leader: "\uD30C\uD2F0\uC7A5",
  alliance_leader: "\uD30C\uD2F0\uC7A5",
  master: "\uB9C8\uC2A4\uD130",
};

const ACTIVE_LABEL = {
  full: "\uD480\uCC38",
  absent_2_3: "2~3\uC77C \uBBF8\uCC38",
  absent_half: "\uBC18\uC774\uC0C1 \uBBF8\uCC38",
};

const SUB_REQUEST_OPTIONS = [
  { value: "if_space", label: "\uC790\uB9AC \uB0A8\uC73C\uBA74 \uB123\uC5B4\uC8FC\uC138\uC694" },
  { value: "must_include", label: "\uAF2D \uB123\uC5B4\uC8FC\uC138\uC694" },
];

const loadingText = document.getElementById("loadingText");
const form = document.getElementById("profileForm");
const avatar = document.getElementById("profileAvatar");
const profileImageGrid = document.getElementById("profileImageGrid");
const profileImageStatus = document.getElementById("profileImageStatus");
const toggleProfileImagesBtn = document.getElementById("toggleProfileImagesBtn");
const profileCustomImageRow = document.getElementById("profileCustomImageRow");
const profileImageFileInput = document.getElementById("profileImageFileInput");
const chooseProfileImageFileBtn = document.getElementById("chooseProfileImageFileBtn");
const nicknameInput = document.getElementById("nicknameInput");
const roleText = document.getElementById("roleText");
const uidText = document.getElementById("uidText");
const troopGrid = document.getElementById("preferredTroopGrid");
const troopCountText = document.getElementById("troopCountText");
const activeLevelInput = document.getElementById("activeLevelInput");
const preferredGroupInput = document.getElementById("preferredGroupInput");
const preferredPartnerInput = document.getElementById("preferredPartnerInput");
const mainAccountNicknameInput = document.getElementById("mainAccountNicknameInput");
const mainAccountUidInput = document.getElementById("mainAccountUidInput");
const addSubAccountBtn = document.getElementById("addSubAccountBtn");
const subAccountList = document.getElementById("subAccountList");
const statusText = document.getElementById("statusText");
const adminPanel = document.getElementById("profileAdminPanel");
const userTable = document.getElementById("profileUserTable");
const auditLogToggle = document.getElementById("profileAuditLogToggle");
const auditLogSection = document.getElementById("profileAuditLogSection");
const auditLogBody = document.getElementById("profileAuditLogBody");

let currentUser = null;
let currentData = null;
let troops = [];
let selectedTroopIds = new Set();
let subAccounts = [];
let profileImages = [];
let selectedProfileImage = "";
let profileImagePickerOpen = false;
let pendingProfileImageFile = null;
let pendingProfileImagePreview = "";

function displayRole(role) {
  if (role === "alliance_leader") return ROLE_LABEL.party_leader;
  return ROLE_LABEL[role] || role || "-";
}

function canChangeRole(myRole, targetRole, nextRole) {
  if (myRole !== "master") return false;
  if (targetRole === "master") return false;
  if (nextRole === "master") return false;
  if (nextRole === "alliance_leader") return false;
  return true;
}

function setStatus(message) {
  if (statusText) statusText.textContent = message || "";
}

async function uploadProfileImage(file) {
  const payload = new FormData();
  payload.append("action", "profile_image_upload");
  payload.append("authorUid", currentUser?.uid || "");
  payload.append("profileImage", file);

  const response = await fetch("./pages/guides/guides_api.php", {
    method: "POST",
    body: payload,
  });
  const raw = (await response.text()).replace(/^\uFEFF+/, "");
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("이미지 업로드 서버의 응답을 확인할 수 없습니다.");
  }
  if (!response.ok || !data?.ok || !data?.src) {
    throw new Error(data?.error || "이미지를 업로드할 수 없습니다.");
  }
  return data.src.toString();
}

function clearPendingProfileImage() {
  pendingProfileImageFile = null;
  if (pendingProfileImagePreview) URL.revokeObjectURL(pendingProfileImagePreview);
  pendingProfileImagePreview = "";
  if (profileImageFileInput) profileImageFileInput.value = "";
}

function resolveProfileImageSrc(value) {
  const raw = (value || "").toString().trim();
  if (!raw) return "";
  if (/^(https?:|data:|blob:)/i.test(raw)) return raw;
  if (raw.startsWith("/")) return raw;
  if (raw.includes("/")) return `/${raw.replace(/^\.?\//, "")}`;
  return `/img/profile/${encodeURIComponent(raw)}`;
}

function profileImageCandidates(value) {
  const raw = (value || "").toString().trim();
  if (!raw) return [];
  if (/^(https?:|data:|blob:)/i.test(raw) || raw.includes(".")) {
    return [resolveProfileImageSrc(raw)];
  }
  if (raw.startsWith("/")) {
    return [".png", ".jpg", ".jpeg", ".webp", ".PNG", ".JPG", ".JPEG", ".WEBP"]
      .map((ext) => `${raw}${ext}`);
  }
  return [".png", ".jpg", ".jpeg", ".webp", ".PNG", ".JPG", ".JPEG", ".WEBP"]
    .map((ext) => `/img/profile/${encodeURIComponent(raw + ext)}`);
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

function setAvatarImage(src, nickname = "") {
  const raw = (src || "").toString().trim();
  let image = avatar.querySelector(".profile-avatar-img");
  if (raw) {
    if (!image) {
      image = document.createElement("img");
      image.className = "profile-avatar-img";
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
    avatar.textContent = nickname.trim().slice(0, 1).toUpperCase() || "P";
  }
}

async function loadProfileImages() {
  try {
    const response = await fetch(`./img/profile/manifest.json?v=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) throw new Error("manifest not found");
    const list = await response.json();
    profileImages = Array.isArray(list)
      ? list
          .map((item) => (typeof item === "string" ? item : item?.file || item?.src || ""))
          .map((item) => item.toString().trim())
          .filter(Boolean)
      : [];
  } catch (error) {
    profileImages = [];
  }
}

function renderProfileImages() {
  if (!profileImageGrid) return;
  profileImageGrid.innerHTML = "";
  profileImageGrid.hidden = !profileImagePickerOpen;
  if (profileCustomImageRow) profileCustomImageRow.hidden = !profileImagePickerOpen;

  const defaultButton = document.createElement("button");
  defaultButton.type = "button";
  defaultButton.className = "profile-image-option";
  defaultButton.classList.toggle("is-selected", !selectedProfileImage);
  defaultButton.dataset.src = "";
  defaultButton.textContent = "\uAE30\uBCF8";
  profileImageGrid.append(defaultButton);

  profileImages.forEach((src) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "profile-image-option";
    button.classList.toggle("is-selected", selectedProfileImage === src);
    button.dataset.src = src;

    const image = document.createElement("img");
    image.alt = "\uD504\uB85C\uD544 \uC774\uBBF8\uC9C0";
    image.loading = "lazy";
    applyImageFallback(image, src);
    button.append(image);
    profileImageGrid.append(button);
  });

  if (profileImageStatus) {
    profileImageStatus.textContent = pendingProfileImageFile
      ? `${pendingProfileImageFile.name} 선택됨`
      : selectedProfileImage ? "선택됨" : "기본";
  }
  if (toggleProfileImagesBtn) {
    toggleProfileImagesBtn.textContent = profileImagePickerOpen
      ? "\uB2EB\uAE30"
      : "\uD504\uB85C\uD544 \uBC14\uAFB8\uAE30";
    toggleProfileImagesBtn.setAttribute("aria-expanded", profileImagePickerOpen ? "true" : "false");
  }
}

function selectProfileImage(src) {
  clearPendingProfileImage();
  selectedProfileImage = (src || "").toString().trim();
  setAvatarImage(selectedProfileImage, nicknameInput.value);
  profileImagePickerOpen = false;
  renderProfileImages();
}

function updateTroopCount() {
  troopCountText.textContent = `${selectedTroopIds.size} / 5`;
}

function troopImageSrc(file) {
  return file ? `./img/troops/${encodeURIComponent(file)}` : "";
}

function normalizePreferredTroops(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return item;
      return item?.id || "";
    })
    .filter(Boolean);
}

function renderTroops() {
  troopGrid.innerHTML = "";

  if (troops.length === 0) {
    const empty = document.createElement("p");
    empty.className = "profile-help";
    empty.textContent = "\uBD88\uB7EC\uC62C \uBCD1\uC885\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.";
    troopGrid.append(empty);
    updateTroopCount();
    return;
  }

  troops.forEach((troop) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "preferred-troop-card";
    button.classList.toggle("is-selected", selectedTroopIds.has(troop.id));
    button.dataset.id = troop.id;
    button.setAttribute("aria-pressed", selectedTroopIds.has(troop.id) ? "true" : "false");

    const image = document.createElement("img");
    image.alt = troop.title;
    image.loading = "lazy";
    image.src = troopImageSrc(troop.imageFile);

    const title = document.createElement("span");
    title.textContent = troop.title;

    button.append(image, title);
    troopGrid.append(button);
  });

  updateTroopCount();
}

function toggleTroop(id) {
  if (selectedTroopIds.has(id)) {
    selectedTroopIds.delete(id);
  } else if (selectedTroopIds.size < 5) {
    selectedTroopIds.add(id);
  } else {
    setStatus("\uC120\uD638\uBCD1\uC885\uC740 \uCD5C\uB300 5\uAC1C\uAE4C\uC9C0 \uC120\uD0DD\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4.");
    return;
  }

  troopGrid.querySelectorAll(".preferred-troop-card").forEach((card) => {
    const selected = selectedTroopIds.has(card.dataset.id);
    card.classList.toggle("is-selected", selected);
    card.setAttribute("aria-pressed", selected ? "true" : "false");
  });
  updateTroopCount();
}

function normalizeSubAccounts(data = {}) {
  if (Array.isArray(data.subAccounts)) {
    return data.subAccounts
      .map((item) => ({
        nickname: (item?.nickname || "").toString().trim(),
        uid: (item?.uid || "").toString().trim(),
        request: item?.request === "must_include" ? "must_include" : "if_space",
      }))
      .filter((item) => item.nickname || item.uid);
  }

  if (Array.isArray(data.subAccountNicknames)) {
    const uids = Array.isArray(data.subAccountUids) ? data.subAccountUids : [];
    return data.subAccountNicknames
      .map((value, index) => ({
        nickname: String(value || "").trim(),
        uid: String(uids[index] || "").trim(),
        request: "if_space",
      }))
      .filter((item) => item.nickname || item.uid);
  }

  const legacy = (data.subAccountNickname || "").toString().trim();
  return legacy
    ? [{
        nickname: legacy,
        uid: (data.subAccountUid || "").toString().trim(),
        request: "if_space",
      }]
    : [];
}

function createSelect(options, value, onChange) {
  const select = document.createElement("select");
  options.forEach((option) => {
    const item = document.createElement("option");
    item.value = option.value;
    item.textContent = option.label;
    select.append(item);
  });
  select.value = value;
  select.addEventListener("change", () => onChange(select.value));
  return select;
}

function renderSubAccounts() {
  subAccountList.innerHTML = "";

  if (subAccounts.length === 0) {
    const empty = document.createElement("p");
    empty.className = "profile-help";
    empty.textContent = "\uBD80\uACC4\uB97C \uC0AC\uC6A9\uD558\uBA74 +\uB97C \uB20C\uB7EC \uCD94\uAC00\uD558\uC138\uC694.";
    subAccountList.append(empty);
    return;
  }

  subAccounts.forEach((value, index) => {
    const row = document.createElement("div");
    row.className = "sub-account-row";

    const nickname = document.createElement("input");
    nickname.type = "text";
    nickname.maxLength = 24;
    nickname.value = value.nickname || "";
    nickname.placeholder = "\uBD80\uACC4 \uB2C9\uB124\uC784";
    nickname.addEventListener("input", () => {
      subAccounts[index].nickname = nickname.value;
    });

    const uid = document.createElement("input");
    uid.type = "text";
    uid.maxLength = 32;
    uid.inputMode = "numeric";
    uid.value = value.uid || "";
    uid.placeholder = "\uBD80\uACC4 UID";
    uid.addEventListener("input", () => {
      subAccounts[index].uid = uid.value;
    });

    const request = createSelect(
      SUB_REQUEST_OPTIONS,
      value.request || "if_space",
      (nextValue) => {
        subAccounts[index].request = nextValue;
      }
    );

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "\uC0AD\uC81C";
    remove.addEventListener("click", () => {
      subAccounts.splice(index, 1);
      renderSubAccounts();
    });

    row.append(nickname, uid, request, remove);
    subAccountList.append(row);
  });
}

async function loadTroops() {
  const snap = await getDocs(collection(db, "troops_pages"));
  troops = snap.docs
    .map((troopDoc) => {
      const data = troopDoc.data();
      return {
        id: troopDoc.id,
        title: (data.title || "\uC81C\uBAA9 \uC5C6\uC74C").toString(),
        imageFile: (data.imageFile || "").toString(),
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title, "ko"));
}

async function renderAdminPanel(role) {
  if (!adminPanel || !userTable) return;

  if (role !== "master") {
    adminPanel.hidden = true;
    userTable.innerHTML = "";
    return;
  }

  adminPanel.hidden = false;
  userTable.innerHTML = `<tr><td colspan="4">불러오는 중...</td></tr>`;

  try {
    const usersSnap = await getDocs(collection(db, "users"));
    userTable.innerHTML = "";

    if (usersSnap.empty) {
      userTable.innerHTML = `<tr><td colspan="4">등록된 사용자가 없습니다.</td></tr>`;
      return;
    }

    usersSnap.forEach((userDoc) => {
      const user = userDoc.data();
      const uid = userDoc.id;
      const targetRole = user.role || "user";

      const tr = document.createElement("tr");

      const nicknameTd = document.createElement("td");
      nicknameTd.textContent = user.nickname || user.displayName || "-";

      const emailTd = document.createElement("td");
      emailTd.textContent = user.email || "-";

      const roleTd = document.createElement("td");
      roleTd.textContent = displayRole(targetRole);

      const actionTd = document.createElement("td");
      const actionWrap = document.createElement("div");
      actionWrap.className = "profile-admin-action";

      const select = document.createElement("select");
      ["user", "admin", "party_leader"].forEach((nextRole) => {
        const option = document.createElement("option");
        option.value = nextRole;
        option.textContent = displayRole(nextRole);
        option.selected = nextRole === targetRole || (targetRole === "alliance_leader" && nextRole === "party_leader");
        select.append(option);
      });

      const button = document.createElement("button");
      button.type = "button";
      button.className = "profile-mini-btn";
      button.textContent = "변경";

      button.addEventListener("click", async () => {
        const nextRole = select.value;

        if (targetRole === nextRole) {
          alert("이미 같은 권한입니다.");
          return;
        }

        if (!canChangeRole(role, targetRole, nextRole)) {
          alert("이 권한은 변경할 수 없습니다.");
          return;
        }

        if (!confirm(`${user.nickname || user.email || "해당 유저"} 권한을 ${displayRole(nextRole)}(으)로 변경할까요?`)) {
          return;
        }

        await updateDoc(doc(db, "users", uid), { role: nextRole });
        await writeAuditLog(`권한 수정: ${user.nickname || user.email || uid} -> ${displayRole(nextRole)}`, {
          type: "update",
          collection: "users",
          docId: uid,
        });

        await renderAdminPanel(role);
      });

      actionWrap.append(select, button);
      actionTd.append(actionWrap);
      tr.append(nicknameTd, emailTd, roleTd, actionTd);
      userTable.append(tr);
    });
  } catch (error) {
    console.error(error);
    userTable.innerHTML = `<tr><td colspan="4">관리자 정보를 불러올 수 없습니다.</td></tr>`;
  }
}

async function loadAuditLogs() {
  if (!auditLogBody) return;

  auditLogBody.innerHTML = `<tr><td colspan="4">로그를 불러오는 중...</td></tr>`;

  try {
    const snap = await getDocs(query(collection(db, "audit_logs"), orderBy("createdAt", "desc"), limit(100)));
    auditLogBody.innerHTML = "";

    if (snap.empty) {
      auditLogBody.innerHTML = `<tr><td colspan="4">기록된 로그가 없습니다.</td></tr>`;
      return;
    }

    snap.forEach((logDoc) => {
      const log = logDoc.data();
      const tr = document.createElement("tr");
      const date = log.createdAt?.toDate ? log.createdAt.toDate().toLocaleString("ko-KR") : "-";
      [date, log.nickname || "-", log.email || "-", log.content || "-"].forEach((value) => {
        const td = document.createElement("td");
        td.textContent = value;
        tr.append(td);
      });
      auditLogBody.append(tr);
    });
  } catch (error) {
    console.error(error);
    auditLogBody.innerHTML = `<tr><td colspan="4">로그를 불러올 수 없습니다.</td></tr>`;
  }
}

function renderProfile(user, data = {}) {
  const nickname = data.nickname || user.displayName || user.email || "";
  const role = data.role || "user";
  selectedProfileImage = resolveProfileImageSrc(data.profileImage || "");

  nicknameInput.value = nickname;
  roleText.textContent = displayRole(role);
  uidText.textContent = user.uid;
  setAvatarImage(selectedProfileImage, nickname);
  activeLevelInput.value = data.activeLevel && ACTIVE_LABEL[data.activeLevel] ? data.activeLevel : "full";
  preferredGroupInput.value = data.preferredGroup === "second" || data.subAccounts?.[0]?.group === "second" ? "second" : "first";
  preferredPartnerInput.value = data.preferredPartner || "";
  mainAccountNicknameInput.value = data.mainAccountNickname || "";
  mainAccountUidInput.value = data.mainAccountUid || "";
  subAccounts = normalizeSubAccounts(data);
  selectedTroopIds = new Set(normalizePreferredTroops(data.preferredTroops));

  renderTroops();
  renderSubAccounts();
  renderProfileImages();
  renderAdminPanel(role);
  loadingText.style.display = "none";
  form.style.display = "grid";
}

function selectedTroopPayload() {
  return [...selectedTroopIds].map((id) => {
    const troop = troops.find((item) => item.id === id);
    return {
      id,
      title: troop?.title || "",
      imageFile: troop?.imageFile || "",
    };
  });
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    location.href = "./index.html";
    return;
  }

  currentUser = user;

  try {
    await loadProfileImages();
    await loadTroops();
    const snap = await getDoc(doc(db, "users", user.uid));
    currentData = snap.exists() ? snap.data() : {};
    renderProfile(user, currentData);
  } catch (error) {
    console.error(error);
    loadingText.textContent = "\uD504\uB85C\uD544\uC744 \uBD88\uB7EC\uC62C \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.";
  }
});

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentUser) return;

  const nickname = nicknameInput.value.trim();
  const preferredPartner = preferredPartnerInput.value.trim();
  const mainAccountNickname = mainAccountNicknameInput.value.trim();
  const mainAccountUid = mainAccountUidInput.value.trim();
  const normalizedSubAccounts = subAccounts
    .map((item) => ({
      nickname: (item.nickname || "").trim(),
      uid: (item.uid || "").trim(),
      request: item.request === "must_include" ? "must_include" : "if_space",
    }))
    .filter((item) => item.nickname || item.uid);
  const subAccountNicknames = normalizedSubAccounts.map((item) => item.nickname).filter(Boolean);
  const subAccountUids = normalizedSubAccounts.map((item) => item.uid).filter(Boolean);

  if (!nickname) {
    setStatus("\uB2C9\uB124\uC784\uC744 \uC785\uB825\uD574\uC8FC\uC138\uC694.");
    return;
  }

  if (selectedTroopIds.size < 2 || selectedTroopIds.size > 5) {
    setStatus("\uC120\uD638\uBCD1\uC885\uC740 \uCD5C\uC18C 2\uAC1C, \uCD5C\uB300 5\uAC1C\uB97C \uC120\uD0DD\uD574\uC57C \uD569\uB2C8\uB2E4.");
    return;
  }

  if (!mainAccountNickname) {
    setStatus("\uBCF8\uACC4 \uB2C9\uB124\uC784\uC744 \uC785\uB825\uD574\uC8FC\uC138\uC694.");
    return;
  }

  if (!mainAccountUid) {
    setStatus("\uBCF8\uACC4 UID\uB97C \uC785\uB825\uD574\uC8FC\uC138\uC694.");
    return;
  }

  setStatus("\uC800\uC7A5 \uC911...");
  const saveButton = form.querySelector('button[type="submit"]');
  if (saveButton) saveButton.disabled = true;

  try {
    if (pendingProfileImageFile) {
      setStatus("프로필 이미지 업로드 중...");
      selectedProfileImage = await uploadProfileImage(pendingProfileImageFile);
      clearPendingProfileImage();
      setAvatarImage(selectedProfileImage, nickname);
      renderProfileImages();
    }

    const payload = {
      nickname,
      profileImage: selectedProfileImage,
      preferredTroops: selectedTroopPayload(),
      activeLevel: activeLevelInput.value,
      preferredGroup: preferredGroupInput.value === "second" ? "second" : "first",
      preferredPartner,
      mainAccountNickname,
      mainAccountUid,
      subAccounts: normalizedSubAccounts,
      subAccountNicknames,
      subAccountUids,
      subAccountNickname: subAccountNicknames[0] || "",
      subAccountUid: subAccountUids[0] || "",
      updatedAt: serverTimestamp(),
    };

    await updateDoc(doc(db, "users", currentUser.uid), payload);
    await writeAuditLog(`프로필 수정: ${payload.nickname || currentUser.email || currentUser.uid}`, { type: "update", collection: "users", docId: currentUser.uid });

    currentData = { ...currentData, ...payload };
    setAvatarImage(selectedProfileImage, nickname);
    setStatus("\uC800\uC7A5\uB418\uC5C8\uC2B5\uB2C8\uB2E4.");
  } catch (error) {
    console.error(error);
    setStatus(error.message || "\uC800\uC7A5\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4. \uAD8C\uD55C\uC744 \uD655\uC778\uD574\uC8FC\uC138\uC694.");
  } finally {
    if (saveButton) saveButton.disabled = false;
  }
});

profileImageGrid?.addEventListener("click", (event) => {
  const option = event.target.closest(".profile-image-option");
  if (!option) return;
  selectProfileImage(option.dataset.src || "");
});

toggleProfileImagesBtn?.addEventListener("click", () => {
  profileImagePickerOpen = !profileImagePickerOpen;
  renderProfileImages();
});

troopGrid?.addEventListener("click", (event) => {
  const card = event.target.closest(".preferred-troop-card");
  if (!card) return;
  toggleTroop(card.dataset.id);
});

addSubAccountBtn?.addEventListener("click", () => {
  subAccounts.push({ nickname: "", uid: "", request: "if_space" });
  renderSubAccounts();
  const inputs = subAccountList.querySelectorAll("input");
  inputs[Math.max(0, inputs.length - 2)]?.focus();
});

chooseProfileImageFileBtn?.addEventListener("click", () => {
  profileImageFileInput?.click();
});

profileImageFileInput?.addEventListener("change", () => {
  const file = profileImageFileInput.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    alert("이미지 파일만 업로드할 수 있습니다.");
    profileImageFileInput.value = "";
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    alert("이미지는 10MB 이하만 업로드할 수 있습니다.");
    profileImageFileInput.value = "";
    return;
  }

  if (pendingProfileImagePreview) URL.revokeObjectURL(pendingProfileImagePreview);
  pendingProfileImageFile = file;
  pendingProfileImagePreview = URL.createObjectURL(file);
  selectedProfileImage = pendingProfileImagePreview;
  setAvatarImage(selectedProfileImage, nicknameInput.value);
  renderProfileImages();
});

auditLogToggle?.addEventListener("click", async () => {
  if (!auditLogSection) return;
  const willOpen = auditLogSection.hidden;
  auditLogSection.hidden = !willOpen;
  auditLogToggle.textContent = willOpen ? "로그 닫기" : "로그 보기";
  if (willOpen) await loadAuditLogs();
});
