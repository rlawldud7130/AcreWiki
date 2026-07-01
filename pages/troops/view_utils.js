// /pages/troops/view_utils.js
import { normalizeTroopTitle } from "./troop_image_map.js?v=20260603_troop_image_alias";
export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[m]));
}

export function tierLabel(v) {
  const t = (v || "").toString().trim().toUpperCase();
  if (t === "E") return "EX";
  return t || "-";
}

export function tierColor(t) {
  switch ((t || "").toString().trim().toUpperCase()) {
    case "S": return "#d9b15a";
    case "A": return "#dc2626";
    case "B": return "#f59e0b";
    case "C": return "#1f9d55";
    case "D": return "#2563eb";
    case "EX": return "#ffffff";
    default: return "#6b7280";
  }
}

export function tierTextColor(t) {
  switch ((t || "").toString().trim().toUpperCase()) {
    case "S":
    case "EX":
    case "B":
    case "C":
      return "#2C2C2C";
    default:
      return "#FFFFFF";
  }
}

export function diffText(v) {
  if (v === "easy") return "쉬움";
  if (v === "mid") return "보통";
  if (v === "hard") return "어려움";
  if (v === "unused") return "쓰지 마세요";
  return "-";
}

export function diffClass(v) {
  if (v === "easy") return "diff-easy";
  if (v === "mid") return "diff-mid";
  if (v === "hard") return "diff-hard";
  if (v === "unused") return "diff-unused";
  return "diff-mid";
}

export function renderTitle(titleEl, data) {
  if (!titleEl) return;

  const title = normalizeTroopTitle((data.title ?? "").toString().trim()) || "(제목 없음)";
  const tier = tierLabel(data.tier);
  const tc = tierColor(tier);
  const fg = tierTextColor(tier);

  titleEl.innerHTML = `
    <span class="t-name">${esc(title)}</span>
  `;
}

export function renderTitleMeta(metaEl, data) {
  if (!metaEl) return;

  const farmVal = diffText(data.farmDifficulty);
  const difficulty = data.difficulty || data.battleDifficulty;
  const difficultyVal = diffText(difficulty);
  const tier = tierLabel(data.tier);
  const tierBg = tierColor(tier);
  const tierFg = tierTextColor(tier);
  const talentTier = tierLabel(data.talentTier || data.tier);
  const talentTierBg = tierColor(talentTier);
  const talentTierFg = tierTextColor(talentTier);

  metaEl.innerHTML = `
    <div class="meta-dot tier-meta-dot tier-meta-x" style="background:${esc(tierBg)}; color:${esc(tierFg)};">
      <div class="t">
        <div class="k">\uc7ac\ub2a5X</div>
        <div class="v">${esc(tier)}</div>
      </div>
    </div>

    <div class="meta-dot tier-meta-dot tier-meta-o" style="background:${esc(talentTierBg)}; color:${esc(talentTierFg)};">
      <div class="t">
        <div class="k">\uc7ac\ub2a5O</div>
        <div class="v">${esc(talentTier)}</div>
      </div>
    </div>

    <div class="meta-dot ${diffClass(data.farmDifficulty)}">
      <div class="t">
        <div class="k">파밍</div>
        <div class="v">${esc(farmVal)}</div>
      </div>
    </div>

    <div class="meta-dot difficulty-meta-dot ${diffClass(difficulty)}">
      <div class="t">
        <div class="v">${esc(difficultyVal)}</div>
        <div class="k">전투 난이도</div>
      </div>
    </div>
  `;
}

export function renderGrowthBattle(growthEl, battleEl, data) {
  const fallback = (data.content ?? "").toString().trim();
  if (growthEl) {
    const g = (data.growth ?? "").toString().trim();
    growthEl.textContent = g || fallback || "내용 없음";
  }
  if (battleEl) {
    const b = (data.battle ?? "").toString().trim();
    battleEl.textContent = b || "내용 없음";
  }
}

export function renderStats(statsBox, data) {
  if (!statsBox) return;

  const s = data.stats || {};
  const fixed = s.fixed || {};
  const rage = fixed.rage ? `${fixed.rage.init}/${fixed.rage.max}` : "-";

  let rows = "";
  const levels = s.levels || {};
  for (let lv = 1; lv <= 6; lv++) {
    const row = levels[String(lv)] || {};
    const hp = row.hp == null || row.hp === "" ? "-" : row.hp;
    const atk = row.atk == null || row.atk === "" ? "-" : row.atk;
    rows += `
      <tr>
        <td>${lv}</td>
        <td>${esc(hp)}</td>
        <td>${esc(atk)}</td>
      </tr>
    `;
  }

  statsBox.innerHTML = `
    <div class="section-title">
      <span class="section-dot">•</span>
      기본 스탯
    </div>

    <div class="stats-mini">
      <div><b>분노</b><span class="sep">:</span> ${esc(rage)}</div>
      <div><b>이동 범위</b><span class="sep">:</span> ${fixed.moveRange ?? "-"}</div>
      <div><b>공격 범위</b><span class="sep">:</span> ${fixed.attackRange ?? "-"}</div>
      <div><b>식량 소비</b><span class="sep">:</span> ${fixed.foodCost ?? "-"}</div>
    </div>

    <div class="table-wrap">
      <table class="stats-table-view">
        <thead>
          <tr>
            <th>Lv</th>
            <th>생명력 (HP)</th>
            <th>공격력 (ATK)</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

export function resolveHeroImg(v) {
  const s = (v || "").toString().trim();
  if (!s) return "";
  if (s.startsWith("http://") || s.startsWith("https://")) return s;
  if (s.startsWith("/")) return s;
  return `/img/heroes/${encodeURIComponent(s)}`;
}
