import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  addDoc,
  collection,
  deleteField,
  doc,
  deleteDoc,
  FieldPath,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "../../audit.js";

const monthTitle = document.getElementById("monthTitle");
const calendarGrid = document.getElementById("calendarGrid");
const prevMonthBtn = document.getElementById("prevMonth");
const nextMonthBtn = document.getElementById("nextMonth");
const scheduleDialog = document.getElementById("scheduleDialog");
const scheduleModal = scheduleDialog?.querySelector(".schedule-modal");
const selectedDateTitle = document.getElementById("selectedDateTitle");
const partyStatus = document.getElementById("partyStatus");
const partyDescription = document.getElementById("partyDescription");
const participantList = document.getElementById("participantList");
const openChatInfo = document.getElementById("openChatInfo");
const recruitForm = document.getElementById("recruitForm");
const recruitTitle = document.getElementById("recruitTitle");
const recruitDescription = document.getElementById("recruitDescription");
const recruitOpenChatUrl = document.getElementById("recruitOpenChatUrl");
const joinPartyBtn = document.getElementById("joinPartyBtn");
const friendJoinToggleBtn = document.getElementById("friendJoinToggleBtn");
const friendJoinForm = document.getElementById("friendJoinForm");
const friendJoinCancelBtn = document.getElementById("friendJoinCancelBtn");
const friendJoinSubmitBtn = document.getElementById("friendJoinSubmitBtn");
const friendNameInput = document.getElementById("friendNameInput");
const friendUidInput = document.getElementById("friendUidInput");
const friendTroopGrid = document.getElementById("friendTroopGrid");
const friendTroopCount = document.getElementById("friendTroopCount");
const friendActiveLevelInput = document.getElementById("friendActiveLevelInput");
const friendPreferredGroupInput = document.getElementById("friendPreferredGroupInput");
const friendPreferredPartnerInput = document.getElementById("friendPreferredPartnerInput");
const addFriendSubAccountBtn = document.getElementById("addFriendSubAccountBtn");
const friendSubAccountList = document.getElementById("friendSubAccountList");
const leavePartyBtn = document.getElementById("leavePartyBtn");
const closeRecruitBtn = document.getElementById("closeRecruitBtn");
const cancelPartyBtn = document.getElementById("cancelPartyBtn");
const exportPartyBtn = document.getElementById("exportPartyBtn");
const assignmentResult = document.getElementById("assignmentResult");
const closeDialogBtn = document.getElementById("closeDialogBtn");
const rankAddToggleBtn = document.getElementById("rankAddToggleBtn");
const rankForm = document.getElementById("rankForm");
const rankDateInput = document.getElementById("rankDateInput");
const rankContentInput = document.getElementById("rankContentInput");
const rankCancelBtn = document.getElementById("rankCancelBtn");
const activeRankList = document.getElementById("activeRankList");
const activeRankEmpty = document.getElementById("activeRankEmpty");
const upcomingRankAddToggleBtn = document.getElementById("upcomingRankAddToggleBtn");
const upcomingRankForm = document.getElementById("upcomingRankForm");
const upcomingRankDateInput = document.getElementById("upcomingRankDateInput");
const upcomingRankContentInput = document.getElementById("upcomingRankContentInput");
const upcomingRankCancelBtn = document.getElementById("upcomingRankCancelBtn");
const upcomingRankList = document.getElementById("upcomingRankList");
const upcomingRankEmpty = document.getElementById("upcomingRankEmpty");

const today = new Date();
const rankBaseDate = new Date(2026, 5, 12);
const freeBaseDate = new Date(2026, 5, 11);
const RANKDATE_API_URL = "./rankdate_api.php";

let visibleYear = today.getFullYear();
let visibleMonth = today.getMonth();
let currentUser = null;
let currentUserData = null;
let selectedDateId = "";
let partiesByDate = new Map();
let activeRanks = [];
let upcomingRanks = [];
let friendTroops = [];
let selectedFriendTroopIds = new Set();
let friendSubAccounts = [];

function sameDate(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function dateKey(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function dateId(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function currentDateId() {
  return dateId(new Date());
}

function dateLabel(id) {
  const [year, month, day] = id.split("-");
  return `${year}\uB144 ${Number(month)}\uC6D4 ${Number(day)}\uC77C`;
}

function parseDateId(id) {
  const [year, month, day] = (id || "").split("-").map(Number);
  return new Date(year, month - 1, day);
}

function addDays(id, days) {
  const date = parseDateId(id);
  date.setDate(date.getDate() + days);
  return date;
}

function shortDateLabel(date) {
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`;
}

function expectedEndLabel(entryDate) {
  return `${shortDateLabel(addDays(entryDate, 5))} ~ ${shortDateLabel(addDays(entryDate, 9))}`;
}

function expectedEndMidpointId(entryDate) {
  return dateId(addDays(entryDate, 7));
}

function shouldShowActiveRank(rank) {
  if (!rank?.entryDate) return false;
  return compareDateId(currentDateId(), expectedEndMidpointId(rank.entryDate)) <= 0;
}

function isUpcomingRankDue(rank) {
  if (!rank?.entryDate) return false;
  return compareDateId(rank.entryDate, currentDateId()) <= 0;
}

function compareDateId(a, b) {
  return String(a || "").localeCompare(String(b || ""));
}

function getActiveRankMarkers(date) {
  const id = dateId(date);
  return activeRanks
    .slice()
    .sort((a, b) => compareDateId(a.entryDate, b.entryDate))
    .filter((rank) => {
      if (!rank.entryDate) return false;
      const startId = rank.entryDate;
      const endId = dateId(addDays(startId, 9));
      return compareDateId(id, startId) >= 0 && compareDateId(id, endId) <= 0;
    })
    .slice(0, 3)
    .map((rank, index) => {
      const startId = rank.entryDate;
      const endId = dateId(addDays(startId, 9));
      return {
        rank,
        lane: index,
        isStart: id === startId,
        isEnd: id === endId,
      };
    });
}

function getDisplayName(user, userData) {
  return userData?.nickname || user?.displayName || user?.email || "\uC720\uC800";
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

function setParticipantAvatar(avatar, imageValue, name) {
  const candidates = profileImageCandidates(imageValue);
  let index = 0;

  function showFallback() {
    avatar.classList.remove("is-image");
    avatar.replaceChildren((name || "\uC720").trim().slice(0, 1).toUpperCase() || "\uC720");
  }

  if (!candidates.length) {
    showFallback();
    return;
  }

  const image = document.createElement("img");
  image.alt = "";
  image.className = "participant-avatar-img";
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

function createParticipantChip(participant) {
  const name = participant.name || participant.uid || "\uC720\uC800";
  const chip = document.createElement("span");
  chip.className = "participant-chip";

  const avatar = document.createElement("span");
  avatar.className = "participant-avatar";
  setParticipantAvatar(avatar, participant.profileImage || participant.authorProfileImage || "", name);

  const label = document.createElement("span");
  label.className = "participant-name";
  label.textContent = participant.isFriendApplication ? `${name} (친구 신청)` : name;

  chip.append(avatar, label);

  return chip;
}

function selectedFriendTroopPayload() {
  return [...selectedFriendTroopIds].map((id) => {
    const troop = friendTroops.find((item) => item.id === id);
    return {
      id,
      title: troop?.title || "",
      imageFile: troop?.imageFile || "",
    };
  });
}

function updateFriendTroopCount() {
  friendTroopCount.textContent = `${selectedFriendTroopIds.size} / 5`;
}

function renderFriendTroops() {
  friendTroopGrid.innerHTML = "";

  if (!friendTroops.length) {
    const empty = document.createElement("p");
    empty.className = "friend-troop-empty";
    empty.textContent = "병종 정보를 불러올 수 없습니다.";
    friendTroopGrid.append(empty);
    updateFriendTroopCount();
    return;
  }

  friendTroops.forEach((troop) => {
    const isSelected = selectedFriendTroopIds.has(troop.id);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "friend-troop-option";
    button.dataset.id = troop.id;
    button.textContent = isSelected ? `✓ ${troop.title}` : troop.title;
    button.classList.toggle("is-selected", isSelected);
    button.setAttribute("aria-pressed", isSelected ? "true" : "false");
    friendTroopGrid.append(button);
  });

  updateFriendTroopCount();
}

async function loadFriendTroops() {
  const snap = await getDocs(collection(db, "troops_pages"));
  friendTroops = snap.docs
    .map((troopDoc) => {
      const data = troopDoc.data();
      return {
        id: troopDoc.id,
        title: (data.title || "제목 없음").toString(),
        imageFile: (data.imageFile || "").toString(),
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title, "ko"));
  renderFriendTroops();
}

function resetFriendJoinForm() {
  friendJoinForm.reset();
  friendJoinForm.hidden = true;
  selectedFriendTroopIds = new Set();
  friendSubAccounts = [];
  renderFriendTroops();
  renderFriendSubAccounts();
}

function renderFriendSubAccounts() {
  friendSubAccountList.innerHTML = "";

  if (!friendSubAccounts.length) {
    const empty = document.createElement("p");
    empty.className = "friend-sub-account-empty";
    empty.textContent = "부계정이 있으면 추가해주세요.";
    friendSubAccountList.append(empty);
    return;
  }

  friendSubAccounts.forEach((account, index) => {
    const row = document.createElement("div");
    row.className = "friend-sub-account-row";

    const nickname = document.createElement("input");
    nickname.type = "text";
    nickname.maxLength = 24;
    nickname.placeholder = "부계정 이름";
    nickname.value = account.nickname;
    nickname.setAttribute("aria-label", `부계정 ${index + 1} 이름`);
    nickname.addEventListener("input", () => {
      friendSubAccounts[index].nickname = nickname.value;
    });

    const uid = document.createElement("input");
    uid.type = "text";
    uid.maxLength = 32;
    uid.inputMode = "numeric";
    uid.placeholder = "부계정 UID";
    uid.value = account.uid;
    uid.setAttribute("aria-label", `부계정 ${index + 1} UID`);
    uid.addEventListener("input", () => {
      friendSubAccounts[index].uid = uid.value;
    });

    const request = document.createElement("select");
    request.setAttribute("aria-label", `부계정 ${index + 1} 참가 요청`);
    [
      { value: "if_space", label: "자리 있으면" },
      { value: "must_include", label: "꼭 포함" },
    ].forEach((optionData) => {
      const option = document.createElement("option");
      option.value = optionData.value;
      option.textContent = optionData.label;
      request.append(option);
    });
    request.value = account.request;
    request.addEventListener("change", () => {
      friendSubAccounts[index].request = request.value;
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "friend-sub-account-remove";
    remove.textContent = "삭제";
    remove.addEventListener("click", () => {
      friendSubAccounts.splice(index, 1);
      renderFriendSubAccounts();
    });

    row.append(nickname, uid, request, remove);
    friendSubAccountList.append(row);
  });
}

function canRecruit() {
  const visibleRole = document.getElementById("profileRole")?.textContent || "";
  const roleSources = [
    currentUserData?.role,
    visibleRole,
  ].map((role) => (role || "").toString().trim().toLowerCase());

  return [
    "party_leader",
    "partyleader",
    "alliance_leader",
    "allianceleader",
    "admin",
    "master",
    "\uD30C\uD2F0\uC7A5",
    "\uC5F0\uD569\uC7A5",
    "\uAD00\uB9AC\uC790",
    "\uC5B4\uB4DC\uBBFC",
    "\uB9C8\uC2A4\uD130",
  ].some((role) => roleSources.includes(role));
}

function isCurrentMaster() {
  return (currentUserData?.role || "").toString().trim().toLowerCase() === "master";
}

function isPartyClosed(party) {
  return Boolean(party?.closedAt || party?.isClosed || party?.status === "closed");
}

async function loadActiveRanks() {
  const snap = await getDocs(collection(db, "active_ranks"));
  activeRanks = [];
  snap.forEach((rankDoc) => {
    activeRanks.push({ id: rankDoc.id, ...rankDoc.data() });
  });

  const upcomingSnap = await getDocs(collection(db, "upcoming_ranks"));
  upcomingSnap.forEach((rankDoc) => {
    const rank = { id: rankDoc.id, sourceCollection: "upcoming_ranks", ...rankDoc.data() };
    if (isUpcomingRankDue(rank)) activeRanks.push(rank);
  });

  activeRanks = activeRanks.filter(shouldShowActiveRank);
  activeRanks.sort((a, b) => String(b.entryDate || "").localeCompare(String(a.entryDate || "")));
}

async function loadUpcomingRanks() {
  const snap = await getDocs(collection(db, "upcoming_ranks"));
  upcomingRanks = [];
  snap.forEach((rankDoc) => {
    upcomingRanks.push({ id: rankDoc.id, ...rankDoc.data() });
  });
  upcomingRanks = upcomingRanks.filter((rank) => !isUpcomingRankDue(rank));
  upcomingRanks.sort((a, b) => String(a.entryDate || "").localeCompare(String(b.entryDate || "")));
}

async function migrateDueUpcomingRanks() {
  if (!currentUser || !canRecruit()) return;

  const snap = await getDocs(collection(db, "upcoming_ranks"));
  const dueRanks = [];
  snap.forEach((rankDoc) => {
    const rank = { id: rankDoc.id, ...rankDoc.data() };
    if (isUpcomingRankDue(rank)) dueRanks.push(rank);
  });
  if (!dueRanks.length) return;

  const batch = writeBatch(db);
  dueRanks.forEach((rank) => {
    const activeRef = doc(collection(db, "active_ranks"));
    const upcomingRef = doc(db, "upcoming_ranks", rank.id);
    batch.set(activeRef, {
      entryDate: rank.entryDate,
      content: rank.content || "",
      authorUid: rank.authorUid || "",
      authorName: rank.authorName || "",
      createdAt: rank.createdAt || serverTimestamp(),
      migratedAt: serverTimestamp(),
      migratedByUid: currentUser.uid,
      migratedByName: getDisplayName(currentUser, currentUserData),
      migratedFromUpcomingId: rank.id,
    });
    batch.delete(upcomingRef);
  });
  await batch.commit();

  await writeAuditLog(`예정 랭크 진행중 이동: ${dueRanks.map((rank) => rank.entryDate).join(", ")}`, {
    type: "update",
    collection: "upcoming_ranks",
    docId: dueRanks.map((rank) => rank.id).join(","),
  });
}

function renderActiveRanks() {
  rankAddToggleBtn.hidden = !canRecruit();
  activeRankList.innerHTML = "";
  activeRankEmpty.hidden = activeRanks.length > 0;

  activeRanks.forEach((rank) => {
    const card = document.createElement("article");
    card.className = "active-rank-card";

    const meta = document.createElement("div");
    meta.className = "active-rank-meta";

    const start = document.createElement("span");
    const startLabel = document.createElement("b");
    startLabel.textContent = "진입날짜";
    start.append(startLabel, dateLabel(rank.entryDate || ""));

    const end = document.createElement("span");
    const endLabel = document.createElement("b");
    endLabel.textContent = "예상 종료";
    end.append(endLabel, expectedEndLabel(rank.entryDate || ""));

    meta.append(start, end);

    const content = document.createElement("p");
    content.className = "active-rank-content";
    content.textContent = rank.content || "";

    card.append(meta, content);

    if (canRecruit()) {
      const actions = document.createElement("div");
      actions.className = "active-rank-actions";

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "active-rank-delete";
      deleteButton.textContent = "삭제";
      deleteButton.addEventListener("click", async () => {
        if (!confirm("랭크 기록을 삭제할까요?")) return;
        try {
          await deleteDoc(doc(db, "active_ranks", rank.id));
          await writeAuditLog(`진행중 랭크 삭제: ${rank.entryDate || ""}`, {
            type: "delete",
            collection: "active_ranks",
            docId: rank.id,
          });
          await refreshActiveRanks();
          await refreshCalendar();
        } catch (error) {
          console.error(error);
          alert("랭크 기록을 삭제할 수 없습니다.");
        }
      });

      actions.append(deleteButton);
      card.append(actions);
    }

    activeRankList.append(card);
  });
}

async function refreshActiveRanks() {
  try {
    await loadActiveRanks();
  } catch (error) {
    console.error(error);
    activeRanks = [];
  }
  renderActiveRanks();
}

function renderUpcomingRanks() {
  upcomingRankAddToggleBtn.hidden = !canRecruit();
  if (!canRecruit()) {
    upcomingRankForm.hidden = true;
  }
  upcomingRankList.innerHTML = "";
  upcomingRankEmpty.hidden = upcomingRanks.length > 0;

  upcomingRanks.forEach((rank) => {
    const card = document.createElement("article");
    card.className = "active-rank-card";

    const meta = document.createElement("div");
    meta.className = "active-rank-meta";

    const start = document.createElement("span");
    const startLabel = document.createElement("b");
    startLabel.textContent = "진입 예정";
    start.append(startLabel, dateLabel(rank.entryDate || ""));

    const end = document.createElement("span");
    const endLabel = document.createElement("b");
    endLabel.textContent = "예상 종료";
    end.append(endLabel, expectedEndLabel(rank.entryDate || ""));

    meta.append(start, end);

    const content = document.createElement("p");
    content.className = "active-rank-content";
    content.textContent = rank.content || "";

    card.append(meta, content);

    if (canRecruit()) {
      const actions = document.createElement("div");
      actions.className = "active-rank-actions";

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "active-rank-delete";
      deleteButton.textContent = "삭제";
      deleteButton.addEventListener("click", async () => {
        if (!confirm("예정 랭크를 삭제할까요?")) return;
        try {
          await deleteDoc(doc(db, "upcoming_ranks", rank.id));
          await writeAuditLog(`예정 랭크 삭제: ${rank.entryDate || ""}`, {
            type: "delete",
            collection: "upcoming_ranks",
            docId: rank.id,
          });
          await refreshUpcomingRanks();
        } catch (error) {
          console.error(error);
          alert("예정 랭크를 삭제할 수 없습니다.");
        }
      });

      actions.append(deleteButton);
      card.append(actions);
    }

    upcomingRankList.append(card);
  });
}

async function refreshUpcomingRanks() {
  try {
    await loadUpcomingRanks();
  } catch (error) {
    console.error(error);
    upcomingRanks = [];
  }
  renderUpcomingRanks();
}

async function refreshRankState() {
  try {
    await migrateDueUpcomingRanks();
  } catch (error) {
    console.error(error);
  }
  await refreshActiveRanks();
  await refreshUpcomingRanks();
}

function getProfileMissingFields() {
  const missing = [];
  const preferredTroops = Array.isArray(currentUserData?.preferredTroops)
    ? currentUserData.preferredTroops
    : [];
  const activeLevel = (currentUserData?.activeLevel || "").toString().trim();
  const mainAccountNickname = (currentUserData?.mainAccountNickname || "").toString().trim();
  const mainAccountUid = (currentUserData?.mainAccountUid || "").toString().trim();
  const nickname = (currentUserData?.nickname || currentUser?.displayName || currentUser?.email || "").toString().trim();

  if (!nickname) missing.push("\uB2C9\uB124\uC784");
  if (preferredTroops.length < 2 || preferredTroops.length > 5) missing.push("\uC120\uD638\uBCD1\uC885 2~5\uAC1C");
  if (!["full", "mostly", "normal", "rare", "missing", "absent_2_3", "absent_half"].includes(activeLevel)) missing.push("\uC561\uD2F0\uBE0C\uB825");
  if (!mainAccountNickname) missing.push("\uBCF8\uACC4 \uB2C9\uB124\uC784");
  if (!mainAccountUid) missing.push("\uBCF8\uACC4 UID");

  return missing;
}

function ensureProfileComplete() {
  const missing = getProfileMissingFields();
  if (missing.length === 0) return true;

  alert(`\uD504\uB85C\uD544\uC744 \uBA3C\uC800 \uC644\uC131\uD574\uC8FC\uC138\uC694.\n\n\uD544\uC694 \uD56D\uBAA9: ${missing.join(", ")}`);
  location.href = "../../profile.html";
  return false;
}

function normalizeOpenChatUrl(value) {
  const url = (value || "").toString().trim();
  if (!url) return "";

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return parsed.href;
  } catch {
    return "";
  }
}

function getSelectedRankId() {
  const rank = activeRanks.find((item) => item.entryDate === selectedDateId);
  return rank?.id || selectedDateId;
}

function assignmentMemberLabel(member) {
  return member?.name || member?.mainAccountNickname || member?.uid || "-";
}

function renderAssignmentResult(data) {
  assignmentResult.innerHTML = "";

  if (!data) {
    assignmentResult.hidden = false;
    assignmentResult.textContent = "아직 저장된 조편성 결과가 없습니다.";
    return;
  }

  const head = document.createElement("div");
  head.className = "assignment-result-head";

  const title = document.createElement("strong");
  title.textContent = "조편성 결과";

  const meta = document.createElement("span");
  const updated = data.updatedAt?.toDate ? data.updatedAt.toDate().toLocaleString("ko-KR") : "";
  meta.textContent = updated;
  head.append(title, meta);
  assignmentResult.append(head);

  const groups = [
    { key: "first", label: "1군" },
    { key: "second", label: "2군" },
  ];
  const groupGrid = document.createElement("div");
  groupGrid.className = "assignment-group-grid";

  groups.forEach((group) => {
    const section = document.createElement("section");
    section.className = `assignment-group assignment-group-${group.key}`;

    const heading = document.createElement("h3");
    heading.textContent = group.label;
    section.append(heading);

    const teams = data.groups?.[group.key] || [];
    if (!teams.length) {
      const empty = document.createElement("p");
      empty.className = "assignment-empty";
      empty.textContent = "배정된 조가 없습니다.";
      section.append(empty);
    }

    teams.forEach((team) => {
      const card = document.createElement("article");
      card.className = "assignment-team";

      const teamTitle = document.createElement("h4");
      teamTitle.textContent = team.name || `${group.label} ${team.team || ""}조`;
      card.append(teamTitle);

      const list = document.createElement("ol");
      (team.members || []).forEach((member) => {
        const item = document.createElement("li");
        item.classList.toggle("is-captain", Boolean(member?.isCaptain));
        item.textContent = assignmentMemberLabel(member);
        list.append(item);
      });
      card.append(list);
      section.append(card);
    });

    groupGrid.append(section);
  });
  assignmentResult.append(groupGrid);

  if (Array.isArray(data.warnings) && data.warnings.length) {
    const warningBox = document.createElement("div");
    warningBox.className = "assignment-warnings";
    const warningTitle = document.createElement("strong");
    warningTitle.textContent = "warnings";
    const warningList = document.createElement("ul");
    data.warnings.forEach((warning) => {
      const item = document.createElement("li");
      item.textContent = warning;
      warningList.append(item);
    });
    warningBox.append(warningTitle, warningList);
    assignmentResult.append(warningBox);
  }

  assignmentResult.hidden = false;
}

async function loadAssignmentResult() {
  if (!selectedDateId) return;
  assignmentResult.hidden = false;
  assignmentResult.textContent = "조편성 결과를 불러오는 중...";

  try {
    const rankId = getSelectedRankId();
    const snap = await getDoc(doc(db, "active_ranks", rankId, "assignments", "current"));
    if (snap.exists()) {
      renderAssignmentResult(snap.data());
      return;
    }

    const rankSnap = await getDoc(doc(db, "active_ranks", rankId));
    renderAssignmentResult(rankSnap.exists() ? rankSnap.data().assignmentCurrent || null : null);
  } catch (error) {
    console.error(error);
    try {
      const rankSnap = await getDoc(doc(db, "active_ranks", getSelectedRankId()));
      renderAssignmentResult(rankSnap.exists() ? rankSnap.data().assignmentCurrent || null : null);
    } catch (fallbackError) {
      console.error(fallbackError);
      assignmentResult.textContent = "조편성 결과를 불러올 수 없습니다.";
    }
  }
}

function assignmentParticipantPayload(party) {
  const captainOverrides = collectCaptainOverrides();
  return Object.entries(party?.participants || {}).map(([participantKey, participant]) => {
    const uid = participant?.uid || participant?.mainAccountUid || participantKey;
    const name = participant?.name || participant?.mainAccountNickname || participantKey;
    const mainAccountNickname = participant?.mainAccountNickname || participant?.name || "";
    const mainAccountUid = participant?.mainAccountUid || participant?.uid || "";
    const override = findCaptainOverride(captainOverrides, { uid, name, mainAccountNickname, mainAccountUid });

    return {
      participantKey,
      uid,
      name,
      mainAccountNickname,
      mainAccountUid,
      preferredGroup: participant?.preferredGroup === "second" ? "second" : "first",
      preferredPartner: participant?.preferredPartner || "",
      activeLevel: participant?.activeLevel || "normal",
      preferredTroops: Array.isArray(participant?.preferredTroops) ? participant.preferredTroops : [],
      subAccounts: Array.isArray(participant?.subAccounts) ? participant.subAccounts : [],
      isCaptain: Boolean(override || participant?.isCaptain),
      captainGroup: override?.group || participant?.captainGroup || participant?.fixedGroup || "",
      captainTeam: override?.team || participant?.captainTeam || participant?.fixedTeam || "",
      fixedGroup: override?.group || participant?.fixedGroup || participant?.captainGroup || "",
      fixedTeam: override?.team || participant?.fixedTeam || participant?.captainTeam || "",
    };
  });
}

function normalizeCaptainValue(value) {
  return (value || "").toString().trim().toLowerCase().replace(/\s+/g, "");
}

function collectCaptainOverrides() {
  const specs = [
    ["captainFirst1", "first", 1],
    ["captainFirst2", "first", 2],
    ["captainFirst3", "first", 3],
    ["captainFirst4", "first", 4],
    ["captainSecond1", "second", 1],
    ["captainSecond2", "second", 2],
  ];

  return specs
    .map(([id, group, team]) => ({
      value: normalizeCaptainValue(document.getElementById(id)?.value),
      label: document.getElementById(id)?.value?.trim() || "",
      group,
      team,
    }))
    .filter((item) => item.value);
}

function findCaptainOverride(overrides, participant) {
  const candidates = [
    participant.uid,
    participant.name,
    participant.mainAccountNickname,
    participant.mainAccountUid,
  ].map(normalizeCaptainValue).filter(Boolean);

  return overrides.find((override) => candidates.includes(override.value)) || null;
}

function validateCaptainInputs(party) {
  const overrides = collectCaptainOverrides();
  if (overrides.length < 6) {
    alert("1군 4명, 2군 2명의 조장을 모두 입력해주세요.");
    return false;
  }

  const duplicate = overrides.find((item, index) => overrides.findIndex((other) => other.value === item.value) !== index);
  if (duplicate) {
    alert("조장 입력이 중복되었습니다: " + duplicate.label);
    return false;
  }

  const participants = assignmentParticipantPayload(party);
  const missing = overrides.filter((override) => !participants.some((participant) => [
    participant.uid,
    participant.name,
    participant.mainAccountNickname,
    participant.mainAccountUid,
  ].map(normalizeCaptainValue).includes(override.value)));

  if (missing.length) {
    alert("참가자 목록에서 조장을 찾을 수 없습니다: " + missing.map((item) => item.label).join(", "));
    return false;
  }

  return true;
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, { cache: "no-store", ...options });
  const raw = (await response.text()).replace(/^\uFEFF+/, "");
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("조편성 서버 응답을 확인할 수 없습니다.");
  }
  if (!response.ok || !data?.ok) {
    throw new Error(data?.error || "조편성 요청에 실패했습니다.");
  }
  return data;
}

async function generateAssignmentViaNas() {
  const party = partiesByDate.get(selectedDateId);
  if (!party) throw new Error("모집 데이터가 없습니다.");

  if (!validateCaptainInputs(party)) return false;

  const rankId = getSelectedRankId();
  const participants = assignmentParticipantPayload(party);
  const form = new FormData();
  form.append("action", "assign");
  form.append("dateId", selectedDateId);
  form.append("rankId", rankId);
  form.append("requesterUid", currentUser?.uid || "");
  form.append("requesterRole", currentUserData?.role || "");
  form.append("captains", JSON.stringify(collectCaptainOverrides()));
  form.append("participants", JSON.stringify(participants));

  const data = await apiRequest(RANKDATE_API_URL, { method: "POST", body: form });
  const assignment = data.assignment || {};
  const assignmentPayload = {
    dateId: selectedDateId,
    rankId,
    source: "nas-openai",
    groups: assignment.groups || {},
    warnings: Array.isArray(assignment.warnings) ? assignment.warnings : [],
    participantCount: participants.length,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, "active_ranks", rankId, "assignments", "current"), assignmentPayload);
  } catch (error) {
    console.warn("assignment subcollection write failed; using active rank fallback", error);
    await setDoc(doc(db, "active_ranks", rankId), {
      entryDate: selectedDateId,
      content: party.title || "조편성",
      assignmentCurrent: assignmentPayload,
      assignmentUpdatedAt: serverTimestamp(),
    }, { merge: true });
  }
  return true;
}

function isEveryThirdDayFrom(date, baseDate) {
  const oneDay = 24 * 60 * 60 * 1000;
  const diffDays = Math.round((dateKey(date) - dateKey(baseDate)) / oneDay);
  return diffDays >= 0 && diffDays % 3 === 0;
}

function applyScheduleNumberStyle(number, date) {
  if (dateKey(date) < dateKey(today)) {
    return;
  }

  if (isEveryThirdDayFrom(date, rankBaseDate)) {
    number.classList.add("is-rank-day");
  }

  if (isEveryThirdDayFrom(date, freeBaseDate)) {
    number.classList.add("is-free-day");
  }
}

function appendPartyTitle(cell, party) {
  if (!party) return;
  const participantCount = party.participants ? Object.keys(party.participants).length : 0;

  const partyRow = document.createElement("span");
  partyRow.className = "party-title";

  const title = document.createElement("span");
  title.className = "party-title-text";
  title.textContent = party.title || "\uBAA8\uC9D1";

  const count = document.createElement("span");
  count.className = "party-title-count";
  count.textContent = `${participantCount}\uBA85`;

  partyRow.append(title, count);
  cell.append(partyRow);
}

function appendActiveRankMarkers(cell, date) {
  const markers = getActiveRankMarkers(date);
  if (!markers.length) return;

  cell.classList.add("has-active-rank");

  const wrap = document.createElement("span");
  wrap.className = "rank-calendar-markers";

  markers.forEach((marker) => {
    if (marker.isStart) {
      cell.classList.add("has-rank-start");
    }

    const bar = document.createElement("span");
    bar.className = "rank-calendar-bar";
    bar.style.setProperty("--rank-lane", marker.lane);
    if (marker.isStart) bar.classList.add("is-start");
    if (marker.isEnd) bar.classList.add("is-end");

    const label = document.createElement("span");
    label.className = "rank-calendar-label";
    label.textContent = "";

    bar.append(label);
    wrap.append(bar);
  });

  cell.append(wrap);
}

async function loadParties() {
  const snap = await getDocs(collection(db, "schedule_parties"));
  partiesByDate = new Map();
  snap.forEach((partyDoc) => {
    partiesByDate.set(partyDoc.id, partyDoc.data());
  });
}

function renderCalendar() {
  const firstDay = new Date(visibleYear, visibleMonth, 1);
  const startDate = new Date(visibleYear, visibleMonth, 1 - firstDay.getDay());

  monthTitle.textContent = `${visibleYear}\uB144 ${visibleMonth + 1}\uC6D4`;
  calendarGrid.innerHTML = "";

  for (let i = 0; i < 42; i += 1) {
    const date = new Date(startDate);
    date.setDate(startDate.getDate() + i);

    const id = dateId(date);
    const party = partiesByDate.get(id);
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "day-cell";
    cell.dataset.date = id;
    if (date.getMonth() !== visibleMonth) cell.classList.add("is-muted");
    if (sameDate(date, today)) cell.classList.add("is-today");
    if (party) cell.classList.add("has-party");

    const number = document.createElement("span");
    number.className = "day-number";
    number.textContent = date.getDate();
    applyScheduleNumberStyle(number, date);
    cell.append(number);
    appendPartyTitle(cell, party);

    cell.addEventListener("click", () => openScheduleDialog(id));
    calendarGrid.append(cell);
  }
}

async function refreshCalendar() {
  try {
    await loadParties();
  } catch (error) {
    console.error(error);
  }
  renderCalendar();
}

function renderDialogParty(party) {
  const participants = party?.participants
    ? Object.entries(party.participants).map(([participantKey, participant]) => ({
        ...participant,
        participantKey,
      }))
    : [];
  const hasJoined = Boolean(currentUser && party?.participants?.[currentUser.uid]);
  const showParticipants = Boolean(party);
  const openChatUrl = normalizeOpenChatUrl(party?.openChatUrl);
  const isClosed = isPartyClosed(party);

  partyDescription.textContent = party?.description || "";
  partyDescription.hidden = !party || isClosed;
  openChatInfo.hidden = true;
  openChatInfo.innerHTML = "";
  participantList.hidden = !showParticipants;
  participantList.innerHTML = "";
  assignmentResult.hidden = true;
  assignmentResult.innerHTML = "";

  if (party) {
    if (isClosed) {
      partyStatus.innerHTML = `
        <strong>모집이 완료됐습니다</strong>
        <span>${participants.length}\uBA85 \uCC38\uC5EC</span>
      `;
    } else {
      partyStatus.innerHTML = `
        <strong>${party.title || "\uBAA8\uC9D1"}</strong>
        <span>${participants.length}\uBA85 \uCC38\uC5EC</span>
      `;
    }

    if (isClosed) {
      openChatInfo.hidden = true;
    } else if (!currentUser) {
      const loginRequired = document.createElement("p");
      loginRequired.className = "open-chat-missing";
      loginRequired.textContent = "로그인하면 참여할 수 있습니다.";
      openChatInfo.append(loginRequired);
      openChatInfo.hidden = false;
    } else if (hasJoined) {
      const warning = document.createElement("p");
      warning.className = "open-chat-warning";
      warning.textContent = "오픈채팅방에 참여하지 않으면 모집에서 제외될 수 있습니다.";

      if (openChatUrl) {
        const link = document.createElement("a");
        link.className = "open-chat-link";
        link.href = openChatUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "오픈채팅 바로가기";
        openChatInfo.append(link, warning);
      } else {
        const missing = document.createElement("p");
        missing.className = "open-chat-missing";
        missing.textContent = "오픈채팅 링크가 등록되지 않았습니다.";
        openChatInfo.append(missing, warning);
      }
      openChatInfo.hidden = false;
    }

    if (showParticipants) {
      const title = document.createElement("strong");
      title.textContent = "\uCC38\uC5EC \uBAA9\uB85D";

      const names = document.createElement("div");
      names.className = "participant-names";

      if (participants.length > 0) {
        participants.forEach((participant) => {
          names.append(createParticipantChip(participant));
        });
      } else {
        const empty = document.createElement("span");
        empty.className = "participant-empty";
        empty.textContent = "\uC544\uC9C1 \uCC38\uC5EC\uC790\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.";
        names.append(empty);
      }

      participantList.append(title, names);
    }
  } else {
    partyStatus.textContent = "\uC544\uC9C1 \uBAA8\uC9D1\uB41C \uD30C\uD2F0\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.";
  }

  recruitForm.hidden = Boolean(party) || !canRecruit();
  exportPartyBtn.hidden = !party || !canRecruit();
  closeRecruitBtn.hidden = !party || !canRecruit() || isClosed;
  closeRecruitBtn.disabled = !party || !canRecruit() || isClosed;
  cancelPartyBtn.hidden = !party || !canRecruit() || isClosed;
  joinPartyBtn.hidden = !party || !currentUser || hasJoined || isClosed;
  joinPartyBtn.disabled = !party || !currentUser || hasJoined || isClosed;
  friendJoinToggleBtn.hidden = !party || !currentUser || isClosed;
  friendJoinToggleBtn.disabled = !party || !currentUser || isClosed;
  if (!party || !currentUser || isClosed) friendJoinForm.hidden = true;
  leavePartyBtn.hidden = !party || !currentUser || !hasJoined || isClosed;
  leavePartyBtn.disabled = !party || !currentUser || !hasJoined || isClosed;
}

function resetScheduleDialogScroll() {
  if (scheduleDialog) scheduleDialog.scrollTop = 0;
  if (scheduleModal) scheduleModal.scrollTop = 0;
}

function openScheduleDialog(id) {
  selectedDateId = id;
  selectedDateTitle.textContent = dateLabel(id);
  recruitTitle.value = "";
  recruitDescription.value = "";
  recruitOpenChatUrl.value = "";
  resetFriendJoinForm();
  renderDialogParty(partiesByDate.get(id));
  resetScheduleDialogScroll();
  scheduleDialog.hidden = false;
  resetScheduleDialogScroll();
  requestAnimationFrame(resetScheduleDialogScroll);
}

function closeScheduleDialog() {
  scheduleDialog.hidden = true;
  resetScheduleDialogScroll();
  selectedDateId = "";
}

recruitForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentUser || !canRecruit() || !selectedDateId) return;

  const title = recruitTitle.value.trim();
  const description = recruitDescription.value.trim();
  const openChatUrl = normalizeOpenChatUrl(recruitOpenChatUrl.value);
  if (!title) {
    alert("\uBAA8\uC9D1 \uC81C\uBAA9\uC744 \uC785\uB825\uD574\uC8FC\uC138\uC694.");
    return;
  }

  if (!description) {
    alert("\uBAA8\uC9D1 \uC124\uBA85\uC744 \uC785\uB825\uD574\uC8FC\uC138\uC694.");
    return;
  }

  if (!openChatUrl) {
    alert("오픈채팅 링크를 https:// 형식으로 입력해주세요.");
    recruitOpenChatUrl.focus();
    return;
  }

  try {
    const partyRef = doc(db, "schedule_parties", selectedDateId);
    await runTransaction(db, async (transaction) => {
      const partySnap = await transaction.get(partyRef);
      if (partySnap.exists()) {
        throw new Error("already-exists");
      }

      transaction.set(partyRef, {
        date: selectedDateId,
        title,
        description,
        openChatUrl,
        hostUid: currentUser.uid,
        hostName: getDisplayName(currentUser, currentUserData),
        participants: {},
        createdAt: serverTimestamp(),
      });
    });

    await writeAuditLog(`스케줄 모집 저장: ${selectedDateId} ${title}`, { type: "create", collection: "schedule_parties", docId: selectedDateId });
    await refreshCalendar();
    openScheduleDialog(selectedDateId);
  } catch (error) {
    if (error.message === "already-exists") {
      alert("\uC774 \uB0A0\uC9DC\uC5D0\uB294 \uC774\uBBF8 \uBAA8\uC9D1\uB41C \uD30C\uD2F0\uAC00 \uC788\uC2B5\uB2C8\uB2E4.");
    } else {
      console.error(error);
      alert("\uBAA8\uC9D1\uC744 \uC800\uC7A5\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    }
  }
});

joinPartyBtn.addEventListener("click", async () => {
  if (!currentUser || !selectedDateId) return;
  if (!ensureProfileComplete()) return;

  try {
    const partyRef = doc(db, "schedule_parties", selectedDateId);
    const participant = {
      uid: currentUser.uid,
      name: getDisplayName(currentUser, currentUserData),
      profileImage: currentUserData?.profileImage || "",
      mainAccountNickname: currentUserData?.mainAccountNickname || "",
      mainAccountUid: currentUserData?.mainAccountUid || "",
      subAccounts: Array.isArray(currentUserData?.subAccounts) ? currentUserData.subAccounts : [],
      subAccountNicknames: Array.isArray(currentUserData?.subAccountNicknames)
        ? currentUserData.subAccountNicknames
        : [],
      subAccountUids: Array.isArray(currentUserData?.subAccountUids)
        ? currentUserData.subAccountUids
        : [],
      preferredGroup: currentUserData?.preferredGroup === "second" ? "second" : "first",
      preferredPartner: currentUserData?.preferredPartner || "",
      activeLevel: currentUserData?.activeLevel || "",
      preferredTroops: Array.isArray(currentUserData?.preferredTroops)
        ? currentUserData.preferredTroops
        : [],
      joinedAt: new Date().toISOString(),
    };

    await runTransaction(db, async (transaction) => {
      const partySnap = await transaction.get(partyRef);
      if (!partySnap.exists()) throw new Error("party-not-found");
      if (isPartyClosed(partySnap.data())) throw new Error("party-closed");
      transaction.update(partyRef, new FieldPath("participants", currentUser.uid), participant);
    });

    await writeAuditLog(`스케줄 참여 저장: ${selectedDateId}`, { type: "update", collection: "schedule_parties", docId: selectedDateId });
    await refreshCalendar();
    openScheduleDialog(selectedDateId);
  } catch (error) {
    console.error(error);
    if (error.message === "party-closed") {
      alert("모집이 마감되어 참여할 수 없습니다.");
    } else {
      alert("\uCC38\uC5EC\uB97C \uC800\uC7A5\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    }
  }
});

friendJoinToggleBtn.addEventListener("click", () => {
  friendJoinForm.hidden = !friendJoinForm.hidden;
  if (!friendJoinForm.hidden) friendNameInput.focus();
});

friendJoinCancelBtn.addEventListener("click", resetFriendJoinForm);

addFriendSubAccountBtn.addEventListener("click", () => {
  if (friendSubAccounts.length >= 10) {
    alert("부계정은 최대 10개까지 추가할 수 있습니다.");
    return;
  }
  friendSubAccounts.push({ nickname: "", uid: "", request: "if_space" });
  renderFriendSubAccounts();
  friendSubAccountList.querySelector("input")?.focus();
});

friendTroopGrid.addEventListener("click", (event) => {
  const option = event.target.closest(".friend-troop-option");
  if (!option) return;

  const id = option.dataset.id;
  if (selectedFriendTroopIds.has(id)) {
    selectedFriendTroopIds.delete(id);
  } else if (selectedFriendTroopIds.size < 5) {
    selectedFriendTroopIds.add(id);
  } else {
    alert("선호 병종은 최대 5개까지 선택할 수 있습니다.");
  }
  renderFriendTroops();
});

friendJoinForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentUser || !selectedDateId) return;

  const friendName = friendNameInput.value.trim();
  const friendUid = friendUidInput.value.trim();
  const preferredPartner = friendPreferredPartnerInput.value.trim();
  const incompleteSubAccount = friendSubAccounts.some((account) => {
    const nickname = account.nickname.trim();
    const uid = account.uid.trim();
    return (nickname && !uid) || (!nickname && uid);
  });
  const normalizedSubAccounts = friendSubAccounts
    .map((account) => ({
      nickname: account.nickname.trim(),
      uid: account.uid.trim(),
      request: account.request === "must_include" ? "must_include" : "if_space",
    }))
    .filter((account) => account.nickname && account.uid);

  if (!friendName || !friendUid) {
    alert("친구 이름과 UID를 입력해주세요.");
    return;
  }
  if (selectedFriendTroopIds.size < 2 || selectedFriendTroopIds.size > 5) {
    alert("선호 병종을 2~5개 선택해주세요.");
    return;
  }

  if (incompleteSubAccount) {
    alert("부계정은 이름과 UID를 모두 입력해주세요.");
    return;
  }

  friendJoinSubmitBtn.disabled = true;
  try {
    const partyRef = doc(db, "schedule_parties", selectedDateId);
    const applicationId = `friend_${crypto.randomUUID().replaceAll("-", "")}`;
    const participant = {
      uid: friendUid,
      name: friendName,
      mainAccountNickname: friendName,
      mainAccountUid: friendUid,
      preferredGroup: friendPreferredGroupInput.value === "second" ? "second" : "first",
      preferredPartner,
      activeLevel: friendActiveLevelInput.value,
      preferredTroops: selectedFriendTroopPayload(),
      subAccounts: normalizedSubAccounts,
      subAccountNicknames: normalizedSubAccounts.map((account) => account.nickname),
      subAccountUids: normalizedSubAccounts.map((account) => account.uid),
      subAccountNickname: normalizedSubAccounts[0]?.nickname || "",
      subAccountUid: normalizedSubAccounts[0]?.uid || "",
      isFriendApplication: true,
      addedByUid: currentUser.uid,
      addedByName: getDisplayName(currentUser, currentUserData),
      joinedAt: new Date().toISOString(),
    };

    await runTransaction(db, async (transaction) => {
      const partySnap = await transaction.get(partyRef);
      if (!partySnap.exists()) throw new Error("party-not-found");
      if (isPartyClosed(partySnap.data())) throw new Error("party-closed");

      const participants = Object.values(partySnap.data().participants || {});
      const duplicate = participants.some((item) => {
        const registeredUid = (item?.mainAccountUid || item?.uid || "").toString().trim();
        return registeredUid && registeredUid === friendUid;
      });
      if (duplicate) throw new Error("friend-already-joined");

      transaction.update(partyRef, new FieldPath("participants", applicationId), participant);
    });

    await writeAuditLog(`스케줄 친구 참가 저장: ${selectedDateId} ${friendName}`, {
      type: "update",
      collection: "schedule_parties",
      docId: selectedDateId,
    });
    await refreshCalendar();
    openScheduleDialog(selectedDateId);
  } catch (error) {
    console.error(error);
    if (error.message === "friend-already-joined") {
      alert("같은 UID로 이미 참가 신청되어 있습니다.");
    } else if (error.message === "party-closed") {
      alert("모집이 마감되어 친구 참가신청을 저장할 수 없습니다.");
    } else if (error.message === "party-not-found") {
      alert("모집이 종료되어 친구 참가신청을 저장할 수 없습니다.");
    } else {
      alert("친구 참가신청을 저장할 수 없습니다.");
    }
  } finally {
    friendJoinSubmitBtn.disabled = false;
  }
});

leavePartyBtn.addEventListener("click", async () => {
  if (!currentUser || !selectedDateId) return;
  if (!confirm("\uC774 \uC2A4\uCF00\uC904 \uCC38\uC5EC\uB97C \uCDE8\uC18C\uD560\uAE4C\uC694?")) return;

  try {
    await updateDoc(
      doc(db, "schedule_parties", selectedDateId),
      new FieldPath("participants", currentUser.uid),
      deleteField()
    );

    await writeAuditLog(`스케줄 참여 취소: ${selectedDateId}`, { type: "update", collection: "schedule_parties", docId: selectedDateId });
    await refreshCalendar();
    openScheduleDialog(selectedDateId);
  } catch (error) {
    console.error(error);
    alert("\uCC38\uC5EC\uB97C \uCDE8\uC18C\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  }
});

closeRecruitBtn.addEventListener("click", async () => {
  if (!currentUser || !canRecruit() || !selectedDateId) return;
  if (!confirm("이 스케줄 모집을 마감할까요?")) return;

  closeRecruitBtn.disabled = true;
  try {
    await updateDoc(doc(db, "schedule_parties", selectedDateId), {
      closedAt: serverTimestamp(),
      closedByUid: currentUser.uid,
      closedByName: getDisplayName(currentUser, currentUserData),
      status: "closed",
    });
    await writeAuditLog(`스케줄 모집 마감: ${selectedDateId}`, { type: "update", collection: "schedule_parties", docId: selectedDateId });
    await refreshCalendar();
    openScheduleDialog(selectedDateId);
  } catch (error) {
    console.error(error);
    alert("모집을 마감할 수 없습니다.");
  } finally {
    closeRecruitBtn.disabled = false;
  }
});

cancelPartyBtn.addEventListener("click", async () => {
  if (!currentUser || !canRecruit() || !selectedDateId) return;
  if (!confirm("\uC774 \uB0A0\uC9DC\uC758 \uBAA8\uC9D1\uC744 \uCDE8\uC18C\uD560\uAE4C\uC694?")) return;

  try {
    await deleteDoc(doc(db, "schedule_parties", selectedDateId));
    await writeAuditLog(`스케줄 모집 삭제: ${selectedDateId}`, { type: "delete", collection: "schedule_parties", docId: selectedDateId });
    await refreshCalendar();
    openScheduleDialog(selectedDateId);
  } catch (error) {
    console.error(error);
    alert("\uBAA8\uC9D1\uC744 \uCDE8\uC18C\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  }
});

exportPartyBtn.addEventListener("click", () => {
  if (!selectedDateId || !canRecruit()) return;
  location.href = `./rankdate_export.html?date=${encodeURIComponent(selectedDateId)}`;
});

closeDialogBtn.addEventListener("click", closeScheduleDialog);
scheduleDialog.addEventListener("click", (event) => {
  if (event.target === scheduleDialog) closeScheduleDialog();
});

rankAddToggleBtn.addEventListener("click", () => {
  rankForm.hidden = !rankForm.hidden;
  if (!rankForm.hidden) {
    rankDateInput.focus();
  }
});

rankCancelBtn.addEventListener("click", () => {
  rankForm.reset();
  rankForm.hidden = true;
});

rankForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentUser || !canRecruit()) return;

  const entryDate = rankDateInput.value;
  const content = rankContentInput.value.trim();
  if (!entryDate || !content) {
    alert("진입 날짜와 내용을 입력해주세요.");
    return;
  }

  try {
    const rankRef = await addDoc(collection(db, "active_ranks"), {
      entryDate,
      content,
      authorUid: currentUser.uid,
      authorName: getDisplayName(currentUser, currentUserData),
      createdAt: serverTimestamp(),
    });

    await writeAuditLog(`진행중 랭크 저장: ${entryDate}`, {
      type: "create",
      collection: "active_ranks",
      docId: rankRef.id,
    });

    rankForm.reset();
    rankForm.hidden = true;
    await refreshActiveRanks();
    await refreshCalendar();
  } catch (error) {
    console.error(error);
    alert("랭크 기록을 저장할 수 없습니다.");
  }
});

upcomingRankAddToggleBtn.addEventListener("click", () => {
  upcomingRankForm.hidden = !upcomingRankForm.hidden;
  if (!upcomingRankForm.hidden) {
    upcomingRankDateInput.focus();
  }
});

upcomingRankCancelBtn.addEventListener("click", () => {
  upcomingRankForm.reset();
  upcomingRankForm.hidden = true;
});

upcomingRankForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentUser || !canRecruit()) return;

  const entryDate = upcomingRankDateInput.value;
  const content = upcomingRankContentInput.value.trim();
  if (!entryDate || !content) {
    alert("진입 예정 날짜와 내용을 입력해주세요.");
    return;
  }

  try {
    const rankRef = await addDoc(collection(db, "upcoming_ranks"), {
      entryDate,
      content,
      authorUid: currentUser.uid,
      authorName: getDisplayName(currentUser, currentUserData),
      createdAt: serverTimestamp(),
    });

    await writeAuditLog(`예정 랭크 저장: ${entryDate}`, {
      type: "create",
      collection: "upcoming_ranks",
      docId: rankRef.id,
    });

    upcomingRankForm.reset();
    upcomingRankForm.hidden = true;
    await migrateDueUpcomingRanks();
    await refreshActiveRanks();
    await refreshUpcomingRanks();
  } catch (error) {
    console.error(error);
    alert("예정 랭크를 저장할 수 없습니다.");
  }
});

prevMonthBtn.addEventListener("click", async () => {
  visibleMonth -= 1;
  if (visibleMonth < 0) {
    visibleMonth = 11;
    visibleYear -= 1;
  }
  await refreshCalendar();
});

nextMonthBtn.addEventListener("click", async () => {
  visibleMonth += 1;
  if (visibleMonth > 11) {
    visibleMonth = 0;
    visibleYear += 1;
  }
  await refreshCalendar();
});

renderCalendar();

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  currentUserData = null;

  if (user) {
    try {
      const userSnap = await getDoc(doc(db, "users", user.uid));
      currentUserData = userSnap.exists() ? userSnap.data() : null;
    } catch (error) {
      console.error(error);
    }
  }

  await refreshRankState();
  try {
    await loadFriendTroops();
  } catch (error) {
    console.error(error);
    renderFriendTroops();
  }
  await refreshCalendar();
  setTimeout(refreshActiveRanks, 700);
  setTimeout(refreshActiveRanks, 2000);
  setTimeout(refreshCalendar, 2100);
  setTimeout(refreshUpcomingRanks, 700);
  setTimeout(refreshUpcomingRanks, 2000);
});

setInterval(async () => {
  await refreshRankState();
  await refreshCalendar();
}, 10 * 60 * 1000);
