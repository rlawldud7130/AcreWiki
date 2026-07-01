import { auth, db } from "../../firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  deleteDoc,
  doc,
  getDoc,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { writeAuditLog } from "../../audit.js";

const COL = "heroes_pages";

function must(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Required DOM missing: #${id}`);
  return el;
}

const titleBox = must("titleBox");
const imageBox = must("imageBox");
const contentBox = must("contentBox");
const usageSection = document.getElementById("usageSection");
const usageBox = document.getElementById("usageBox");

const deleteBtn = document.getElementById("deleteBtn");
const deleteBtn2 = document.getElementById("deleteBtn2");
const editBtn = document.getElementById("editBtn");
const editBtn2 = document.getElementById("editBtn2");
const troopLine = document.getElementById("troopLine");

const talentWrap = document.getElementById("talentWrap");
const talentHighBox = document.getElementById("talentHighBox");
const talentMidBox = document.getElementById("talentMidBox");
const talentLowBox = document.getElementById("talentLowBox");

function getIdFromQuery() {
  return new URLSearchParams(location.search).get("id") || "";
}

async function getRole(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? (snap.data().role || "") : "";
}

function safeDecode(v) {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

function normalize(v) {
  return safeDecode(v ?? "").toString().trim();
}

function escHtml(v) {
  return String(v ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[m]));
}

function resolveHeroImage(v) {
  const s = normalize(v);
  if (!s) return "";
  if (s.startsWith("http://") || s.startsWith("https://")) return s;
  if (s.startsWith("/")) return s;
  return `/img/heroes/${encodeURIComponent(s)}`;
}

function pickTitle(data) {
  return normalize(data.title || data["\uC81C\uBAA9"]) || "(\uC81C\uBAA9 \uC5C6\uC74C)";
}

function pickTier(data) {
  const tier = normalize(data.tier || data.heroTier || data.grade).toUpperCase();
  return ["S", "A", "B", "C", "D", "E"].includes(tier) ? tier : "E";
}

function pickFinalTier(data) {
  const tier = normalize(data.finalTier || data.endTier || data.talentTier || data.tier || data.heroTier || data.grade).toUpperCase();
  return ["S", "A", "B", "C", "D", "E"].includes(tier) ? tier : "E";
}

function pickIsOp(data) {
  return data.op === true || data.isOp === true;
}

function pickContent(data) {
  return normalize(
    data.content ||
    data.description ||
    data["\uB0B4\uC6A9"] ||
    data["\uC124\uBA85"]
  );
}

function pickUsage(data) {
  return normalize(data.usage || data.strategy || data["\uC6B4\uC6A9\uBC95"]);
}

function pickImage(data) {
  return (
    data.imageFile ||
    data.imageUrl ||
    data.imgUrl ||
    data.img ||
    data["\uC774\uBBF8\uC9C0\uD30C\uC77C"] ||
    data["\uC774\uBBF8\uC9C0"] ||
    ""
  );
}

function pickTroopId(data) {
  return normalize(data.troopId || data["\uBCD1\uC885ID"]);
}

function pickTroopTitle(data) {
  return normalize(data.troopTitle || data.troopName || data["\uBCD1\uC885"]);
}

function pickTalents(data) {
  const t = data.talents || data["\uC7AC\uB2A5"] || {};
  const norm = (arr) => (Array.isArray(arr) ? arr : [])
    .map((v) => normalize(v))
    .filter(Boolean);

  return {
    high: norm(t.high || data.talentHigh),
    mid: norm(t.mid || data.talentMid),
    low: norm(t.low || data.talentLow),
  };
}

function renderTalentChips(boxEl, arr) {
  if (!boxEl) return;
  boxEl.innerHTML = "";

  if (!arr || arr.length === 0) {
    const empty = document.createElement("div");
    empty.className = "talent-empty";
    empty.textContent = "\uC5C6\uC74C";
    boxEl.appendChild(empty);
    return;
  }

  arr.forEach((name) => {
    const chip = document.createElement("span");
    chip.className = "talent-chip";
    chip.textContent = name;
    boxEl.appendChild(chip);
  });
}

function renderTalents(data) {
  if (!talentWrap) return;

  const { high, mid, low } = pickTalents(data);
  const hasAny = high.length || mid.length || low.length;

  if (!hasAny) {
    talentWrap.style.display = "none";
    return;
  }

  talentWrap.style.display = "block";
  renderTalentChips(talentHighBox, high);
  renderTalentChips(talentMidBox, mid);
  renderTalentChips(talentLowBox, low);
}

function renderTroopChip(data) {
  if (!troopLine) return;

  const tid = pickTroopId(data);
  const title = pickTroopTitle(data);

  if (!tid && !title) {
    troopLine.style.display = "none";
    troopLine.innerHTML = "";
    return;
  }

  troopLine.style.display = "block";
  troopLine.innerHTML = "";

  const a = document.createElement("a");
  a.className = "hero-troop-chip";
  a.href = tid
    ? `../troops/troops_view.html?id=${encodeURIComponent(tid)}`
    : "javascript:void(0)";

  const troopImg = normalize(data.troopImageFile) || (title ? `${title}.PNG` : "");
  if (troopImg) {
    const img = document.createElement("img");
    img.alt = title || "\uBCD1\uC885";
    img.loading = "lazy";
    img.src = `/img/troops/${encodeURIComponent(troopImg)}`;
    img.onerror = () => {
      img.style.display = "none";
    };
    a.appendChild(img);
  }

  const name = document.createElement("div");
  name.textContent = title;
  a.appendChild(name);

  troopLine.appendChild(a);
}

function renderHero(data) {
  const tier = pickTier(data);
  const finalTier = pickFinalTier(data);
  const opBadge = pickIsOp(data)
    ? '<span class="hero-view-op-badge">OP</span>'
    : "";
  titleBox.innerHTML = `
    <span class="hero-view-title-name">${escHtml(pickTitle(data))}</span>
    ${opBadge}
    <span class="hero-view-tier pill-${tier.toLowerCase()}" title="명함 티어">명함 ${tier}</span>
    <span class="hero-view-tier pill-${finalTier.toLowerCase()}" title="종결 티어">종결 ${finalTier}</span>
  `;

  const img = resolveHeroImage(pickImage(data));
  if (img) {
    imageBox.src = img;
    imageBox.style.display = "block";
  } else {
    imageBox.style.display = "none";
  }

  contentBox.textContent = pickContent(data);
  const usage = pickUsage(data);
  if (usageSection && usageBox) {
    usageSection.style.display = usage ? "block" : "none";
    usageBox.textContent = usage;
  }

  renderTalents(data);
  renderTroopChip(data);
}

async function init() {
  const id = getIdFromQuery();
  if (!id) {
    titleBox.textContent = "\uC798\uBABB\uB41C \uC811\uADFC";
    return;
  }

  const ref = doc(db, COL, id);
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    titleBox.textContent = "\uC874\uC7AC\uD558\uC9C0 \uC54A\uB294 \uC601\uC6C5";
    return;
  }

  const data = snap.data();
  renderHero(data);

  [deleteBtn, deleteBtn2, editBtn, editBtn2].forEach((btn) => {
    if (btn) btn.style.display = "none";
  });

  onAuthStateChanged(auth, async (user) => {
    if (!user) return;

    const role = await getRole(user.uid);
    const canWrite = role === "admin" || role === "party_leader" || role === "master";

    if (editBtn) editBtn.style.display = "none";
    [editBtn2].forEach((btn) => {
      if (!btn) return;
      btn.style.display = canWrite ? "inline-flex" : "none";
      btn.onclick = canWrite
        ? () => {
            location.href = `./heroes_add.html?id=${encodeURIComponent(id)}`;
          }
        : null;
    });

    if (deleteBtn) deleteBtn.style.display = "none";
    [deleteBtn2].forEach((btn) => {
      if (!btn) return;
      btn.style.display = canWrite ? "inline-flex" : "none";
      btn.onclick = canWrite
        ? async () => {
            const ok = confirm("\uC815\uB9D0 \uC0AD\uC81C\uD560\uAE4C\uC694? \uB418\uB3CC\uB9B4 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
            if (!ok) return;
            await deleteDoc(ref);
            await writeAuditLog(`영웅 삭제: ${data.title || id}`, { type: "delete", collection: COL, docId: id });
            location.href = "./heroes.html";
          }
        : null;
    });
  });
}

init().catch((e) => {
  console.error(e);
  titleBox.textContent = "\uB85C\uB529 \uC2E4\uD328";
});
