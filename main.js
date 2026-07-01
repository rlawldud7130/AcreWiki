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
  updateDoc,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "./audit.js";

const PAGE_MAP = {
  profile: "./profile.html",
  troops: "./pages/troops/troops.html",
  heroes: "./pages/heroes/heroes.html",
  combos: "./pages/combos/combos.html",
  weapons: "./pages/weapons/weapons.html",
  policy: "./pages/policy/policy.html",
  guides: "./pages/guides/guides.html",
  qna: "./pages/qna/qna.html",
  rankdate: "./pages/rankdate/rankdate.html",
  alliance: "./pages/alliance/alliance.html",
};

const ROLE_LABEL = {
  user: "일반",
  admin: "관리자",
  party_leader: "파티장",
  master: "마스터",
};

function displayRole(role) {
  if (role === "alliance_leader") return ROLE_LABEL.party_leader;
  return ROLE_LABEL[role] || role;
}

function canChangeRole(myRole, targetRole, nextRole) {
  if (myRole !== "master") return false;
  if (targetRole === "master") return false;
  if (nextRole === "master") return false;
  if (nextRole === "alliance_leader") return false;
  return true;
}

function ensureAdminPanel() {
  let adminPanel = document.querySelector("#adminPanel");
  if (adminPanel) return adminPanel;

  adminPanel = document.createElement("section");
  adminPanel.id = "adminPanel";
  adminPanel.className = "admin-panel";
  adminPanel.style.display = "none";
  adminPanel.innerHTML = `
    <div class="admin-panel-head">
      <h2 class="admin-title">관리자 관리</h2>
      <button id="auditLogToggle" class="audit-log-toggle" type="button" style="display:none;">로그 보기</button>
    </div>
    <table border="1" cellpadding="8" cellspacing="0">
      <thead>
        <tr>
          <th>닉네임</th>
          <th>이메일</th>
          <th>권한</th>
          <th>조치</th>
        </tr>
      </thead>
      <tbody id="userTable"></tbody>
    </table>

    <section id="auditLogSection" class="audit-log-section" style="display:none;">
      <h3>저장/수정/삭제 로그</h3>
      <table border="1" cellpadding="8" cellspacing="0">
        <thead>
          <tr>
            <th>시간</th>
            <th>닉네임</th>
            <th>이메일</th>
            <th>내용</th>
          </tr>
        </thead>
        <tbody id="auditLogBody"></tbody>
      </table>
    </section>
  `;

  document.querySelector(".home-main")?.after(adminPanel);
  return adminPanel;
}

async function loadAdminPanel(currentUser) {
  document.querySelector("#adminPanel")?.remove();

  if (!currentUser) return;

  const myRef = doc(db, "users", currentUser.uid);
  const mySnap = await getDoc(myRef);

  if (!mySnap.exists()) return;

  const myData = mySnap.data();
  const myRole = myData.role || "user";

  if (myRole !== "master") return;

  const adminPanel = ensureAdminPanel();
  const userTable = document.querySelector("#userTable");
  const auditSection = document.querySelector("#auditLogSection");
  const auditButton = document.querySelector("#auditLogToggle");
  const auditBody = document.querySelector("#auditLogBody");

  if (!userTable) return;

  adminPanel.style.display = "block";
  userTable.innerHTML = "";
  if (auditSection) auditSection.style.display = "none";
  if (auditButton) auditButton.style.display = "inline-flex";

  const usersSnap = await getDocs(collection(db, "users"));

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

    const select = document.createElement("select");

    const roles = ["user", "admin", "party_leader"];

    roles.forEach((role) => {
      const option = document.createElement("option");
      option.value = role;
      option.textContent = displayRole(role);
      option.selected = role === targetRole || (targetRole === "alliance_leader" && role === "party_leader");
      select.appendChild(option);
    });

    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "변경";

    button.addEventListener("click", async () => {
      const nextRole = select.value;

      if (targetRole === nextRole) {
        alert("이미 같은 권한입니다.");
        return;
      }

      if (!canChangeRole(myRole, targetRole, nextRole)) {
        alert("이 권한은 변경할 수 없습니다.");
        return;
      }

      if (!confirm(`${user.nickname || user.email || "해당 유저"} 권한을 ${displayRole(nextRole)}(으)로 변경할까요?`)) {
        return;
      }

      await updateDoc(doc(db, "users", uid), {
        role: nextRole,
      });
      await writeAuditLog(`권한 수정: ${user.nickname || user.email || uid} -> ${displayRole(nextRole)}`, {
        type: "update",
        collection: "users",
        docId: uid,
      });

      alert("권한이 변경되었습니다.");
      location.reload();
    });

    actionTd.appendChild(select);
    actionTd.appendChild(button);

    tr.appendChild(nicknameTd);
    tr.appendChild(emailTd);
    tr.appendChild(roleTd);
    tr.appendChild(actionTd);

    userTable.appendChild(tr);
  });

  if (auditButton && auditSection && auditBody && !auditButton.dataset.ready) {
    auditButton.dataset.ready = "true";
    auditButton.addEventListener("click", async () => {
      const isOpen = auditSection.style.display !== "none";
      if (isOpen) {
        auditSection.style.display = "none";
        return;
      }

      auditSection.style.display = "block";
      auditBody.innerHTML = `<tr><td colspan="4">로그를 불러오는 중...</td></tr>`;

      try {
        const snap = await getDocs(query(collection(db, "audit_logs"), orderBy("createdAt", "desc"), limit(100)));
        auditBody.innerHTML = "";
        if (snap.empty) {
          auditBody.innerHTML = `<tr><td colspan="4">기록된 로그가 없습니다.</td></tr>`;
          return;
        }
        snap.forEach((logDoc) => {
          const log = logDoc.data();
          const tr = document.createElement("tr");
          const date = log.createdAt?.toDate ? log.createdAt.toDate().toLocaleString("ko-KR") : "-";
          [date, log.nickname || "-", log.email || "-", log.content || "-"].forEach((value) => {
            const td = document.createElement("td");
            td.textContent = value;
            tr.appendChild(td);
          });
          auditBody.appendChild(tr);
        });
      } catch (error) {
        console.error(error);
        auditBody.innerHTML = `<tr><td colspan="4">로그를 불러올 수 없습니다.</td></tr>`;
      }
    });
  }
}

async function updateProfileCard(currentUser) {
  const profileCard = document.querySelector("#profileCard");
  const profileName = document.querySelector("#profileName");
  const profileRole = document.querySelector("#profileRole");
  const avatar = document.querySelector(".home-profile-avatar");

  if (!profileCard || !profileName || !profileRole || !avatar) return;

  profileCard.style.display = "none";
  if (!currentUser) return;

  try {
    const snap = await getDoc(doc(db, "users", currentUser.uid));
    const data = snap.exists() ? snap.data() : {};
    const nickname = data.nickname || currentUser.displayName || currentUser.email || "프로필";
    const role = data.role || "user";

    profileName.textContent = nickname;
    profileRole.textContent = displayRole(role);
    setProfileAvatar(avatar, data.profileImage || "", nickname);
    profileCard.style.display = "flex";
  } catch (error) {
    console.error(error);
  }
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

document.addEventListener("DOMContentLoaded", () => {
  const main = document.querySelector("main");

  main.addEventListener("click", (e) => {
    const card = e.target.closest(".home-card");
    if (!card) return;

    const key = card.dataset.page;
    const url = PAGE_MAP[key];

    if (!url) return;
    location.href = url;
  });

  document.querySelector("#profileCard")?.addEventListener("click", () => {
    location.href = PAGE_MAP.profile;
  });

  onAuthStateChanged(auth, async (user) => {
    await updateProfileCard(user);
    await loadAdminPanel(user);
  });
});

