import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

const exportStatus = document.getElementById("exportStatus");
const exportContent = document.getElementById("exportContent");
const exportDate = document.getElementById("exportDate");
const exportTitle = document.getElementById("exportTitle");
const exportTableBody = document.getElementById("exportTableBody");
const exportText = document.getElementById("exportText");
const copyExportBtn = document.getElementById("copyExportBtn");

const params = new URLSearchParams(location.search);
const dateId = params.get("date") || "";

const activeLabels = {
  full: "\uD480\uCC38",
  absent_2_3: "2~3\uC77C \uBBF8\uCC38",
  absent_half: "\uBC18\uC774\uC0C1 \uBBF8\uCC38",
};

const subRequestLabels = {
  if_space: "\uC790\uB9AC \uB0A8\uC73C\uBA74",
  must_include: "\uAF2D \uB123\uC5B4\uC8FC\uC138\uC694",
};

const subGroupLabels = {
  first: "1\uAD70 \uD76C\uB9DD",
  second: "2\uAD70 \uD76C\uB9DD",
};

function canExport(userData) {
  const role = userData?.role;
  return role === "party_leader" || role === "master";
}

function dateLabel(id) {
  const [year, month, day] = id.split("-");
  if (!year || !month || !day) return id;
  return `${year}\uB144 ${Number(month)}\uC6D4 ${Number(day)}\uC77C`;
}

function text(value) {
  const normalized = (value ?? "").toString().trim();
  return normalized || "-";
}

function arrayText(value) {
  if (!Array.isArray(value) || value.length === 0) return "-";
  return value
    .map((item) => {
      if (typeof item === "string") return item;
      return item?.name || item?.title || item?.label || "";
    })
    .filter(Boolean)
    .join(", ") || "-";
}

function subUidText(participant) {
  if (Array.isArray(participant.subAccounts) && participant.subAccounts.length > 0) {
    const uids = participant.subAccounts
      .map((item) => (item?.uid || "").toString().trim())
      .filter(Boolean);
    if (uids.length > 0) return uids.join(", ");
  }

  if (Array.isArray(participant.subAccountUids) && participant.subAccountUids.length > 0) {
    return participant.subAccountUids.join(", ");
  }
  return text(participant.subAccountUid);
}

function subNameText(participant) {
  if (Array.isArray(participant.subAccounts) && participant.subAccounts.length > 0) {
    const names = participant.subAccounts
      .map((item) => (item?.nickname || "").toString().trim())
      .filter(Boolean);
    if (names.length > 0) return names.join(", ");
  }

  return arrayText(participant.subAccountNicknames);
}

function subRequestText(participant) {
  if (!Array.isArray(participant.subAccounts) || participant.subAccounts.length === 0) return "-";
  const labels = participant.subAccounts
    .filter((item) => item?.nickname || item?.uid)
    .map((item) => subRequestLabels[item?.request] || subRequestLabels.if_space);
  return labels.length > 0 ? labels.join(", ") : "-";
}

function subGroupText(participant) {
  if (participant.preferredGroup === "second") return subGroupLabels.second;
  if (participant.preferredGroup === "first") return subGroupLabels.first;
  if (Array.isArray(participant.subAccounts) && participant.subAccounts[0]?.group === "second") {
    return subGroupLabels.second;
  }
  return subGroupLabels.first;
}

function normalizeParticipants(participantsMap = {}, user = null, userData = null) {
  return Object.entries(participantsMap).map(([uid, data]) => ({
    ...data,
    uid: data?.uid || uid,
    preferredPartner:
      data?.preferredPartner ||
      (user?.uid === uid ? userData?.preferredPartner : "") ||
      "",
  }));
}

function buildRows(participants) {
  return participants.map((participant, index) => ({
    number: index + 1,
    mainName: text(participant.mainAccountNickname || participant.name),
    mainUid: text(participant.mainAccountUid),
    subName: subNameText(participant),
    subUid: subUidText(participant),
    subRequest: subRequestText(participant),
    subGroup: subGroupText(participant),
    preferredPartner: text(participant.preferredPartner),
    troops: arrayText(participant.preferredTroops),
    active: activeLabels[participant.activeLevel] || text(participant.activeLevel),
  }));
}

function buildExportText(party, rows) {
  const lines = [
    `[${dateLabel(dateId)}] ${party.title || "\uBAA8\uC9D1"}`,
    party.description ? `\uC124\uBA85: ${party.description}` : "",
    "",
    `\uCC38\uC5EC\uC790 ${rows.length}\uBA85`,
    "----------------------------------------",
  ].filter((line) => line !== "");

  rows.forEach((row) => {
    lines.push(
      `${row.number}. \uBCF8\uACC4: ${row.mainName} / UID: ${row.mainUid}`,
      `   \uBD80\uACC4: ${row.subName} / UID: ${row.subUid}`,
      `   \uBD80\uACC4 \uC694\uCCAD: ${row.subRequest}`,
      `   \uD76C\uB9DD \uAD70: ${row.subGroup}`,
      `   \uD568\uAED8\uD558\uACE0 \uC2F6\uC740 \uC0AC\uB78C: ${row.preferredPartner}`,
      `   \uC120\uD638\uBCD1\uC885: ${row.troops}`,
      `   \uC561\uD2F0\uBE0C\uC728: ${row.active}`,
      ""
    );
  });

  return lines.join("\n").trim();
}

function renderRows(rows) {
  exportTableBody.innerHTML = "";

  if (rows.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 10;
    cell.textContent = "\uC544\uC9C1 \uCC38\uC5EC\uC790\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.";
    row.append(cell);
    exportTableBody.append(row);
    return;
  }

  rows.forEach((item) => {
    const row = document.createElement("tr");
    [
      item.number,
      item.mainName,
      item.mainUid,
      item.subName,
      item.subUid,
      item.subRequest,
      item.subGroup,
      item.preferredPartner,
      item.troops,
      item.active,
    ].forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    });
    exportTableBody.append(row);
  });
}

async function copyExportText() {
  try {
    await navigator.clipboard.writeText(exportText.value);
    copyExportBtn.textContent = "\uBCF5\uC0AC\uB418\uC5C8\uC2B5\uB2C8\uB2E4.";
  } catch (error) {
    exportText.focus();
    exportText.select();
    document.execCommand("copy");
    copyExportBtn.textContent = "\uBCF5\uC0AC\uB418\uC5C8\uC2B5\uB2C8\uB2E4.";
  }

  window.setTimeout(() => {
    copyExportBtn.textContent = "\uBCF5\uC0AC\uD558\uAE30";
  }, 1600);
}

async function loadExport(user) {
  if (!dateId) {
    exportStatus.textContent = "\uB0A0\uC9DC \uC815\uBCF4\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.";
    return;
  }

  if (!user) {
    exportStatus.textContent = "\uB85C\uADF8\uC778\uC774 \uD544\uC694\uD569\uB2C8\uB2E4.";
    return;
  }

  const userSnap = await getDoc(doc(db, "users", user.uid));
  const userData = userSnap.exists() ? userSnap.data() : null;

  if (!canExport(userData)) {
    exportStatus.textContent = "\uD30C\uD2F0\uC7A5 \uC774\uC0C1\uB9CC \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4.";
    return;
  }

  const partySnap = await getDoc(doc(db, "schedule_parties", dateId));
  if (!partySnap.exists()) {
    exportStatus.textContent = "\uD574\uB2F9 \uB0A0\uC9DC\uC758 \uBAA8\uC9D1\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.";
    return;
  }

  const party = partySnap.data();
  const rows = buildRows(normalizeParticipants(party.participants, user, userData));

  exportDate.textContent = dateLabel(dateId);
  exportTitle.textContent = party.title || "\uBAA8\uC9D1";
  renderRows(rows);
  exportText.value = buildExportText(party, rows);

  exportStatus.hidden = true;
  exportContent.hidden = false;
}

copyExportBtn.addEventListener("click", copyExportText);

onAuthStateChanged(auth, async (user) => {
  try {
    await loadExport(user);
  } catch (error) {
    console.error(error);
    exportStatus.textContent = "\uB0B4\uBCF4\uB0B4\uAE30 \uC815\uBCF4\uB97C \uBD88\uB7EC\uC62C \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.";
  }
});
