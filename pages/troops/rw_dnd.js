export function setupRwDnD({ paletteEl, coreEl, requiredEl, goodEl, usableEl, dropzones, hintEl }) {
  const state = {
    core: [],
    good: [],
    usable: [],
  };
  let activeWeapon = null;

  const getListEl = (tier) => {
    if (tier === "core" || tier === "required") return coreEl || requiredEl;
    if (tier === "usable") return usableEl;
    return goodEl;
  };

  const setHint = (text) => {
    if (hintEl) hintEl.textContent = text;
  };

  const addWeaponToTier = (tier, weapon) => {
    const normalizedTier = tier === "required" ? "core" : tier;
    if (!normalizedTier || !state[normalizedTier] || !weapon?.file) return false;
    if (state[normalizedTier].some((item) => item.file === weapon.file)) return false;

    Object.keys(state).forEach((key) => {
      if (key !== normalizedTier) {
        state[key] = state[key].filter((item) => item.file !== weapon.file);
      }
    });

    state[normalizedTier].push(weapon);
    renderAll();
    return true;
  };

  const renderTier = (tier) => {
    const el = getListEl(tier);
    if (!el) return;

    el.innerHTML = "";
    state[tier].forEach((weapon) => {
      const picked = document.createElement("button");
      picked.type = "button";
      picked.className = "weapon-picked";
      picked.title = "클릭하면 제거";

      const img = document.createElement("img");
      img.alt = weapon.title || weapon.file;
      img.src = `/img/weapons/${encodeURIComponent(weapon.file)}`;
      picked.appendChild(img);

      picked.addEventListener("click", () => {
        state[tier] = state[tier].filter((item) => item.file !== weapon.file);
        renderTier(tier);
      });

      el.appendChild(picked);
    });
  };

  const renderAll = () => {
    renderTier("core");
    renderTier("good");
    renderTier("usable");
  };

  dropzones.forEach((zone) => {
    zone.addEventListener("dragover", (event) => {
      event.preventDefault();
      zone.classList.add("dragover");
      event.dataTransfer.dropEffect = "copy";
    });

    zone.addEventListener("dragleave", () => zone.classList.remove("dragover"));

    zone.addEventListener("drop", (event) => {
      event.preventDefault();
      zone.classList.remove("dragover");

      const raw = event.dataTransfer.getData("application/json");
      if (!raw) return;

      addWeaponToTier(zone.dataset.tier, JSON.parse(raw));
    });

    zone.addEventListener("click", () => {
      if (!activeWeapon) {
        setHint("먼저 왼쪽 무기 목록에서 무기를 선택하세요.");
        return;
      }

      if (addWeaponToTier(zone.dataset.tier, activeWeapon)) {
        setHint("무기가 추가되었습니다. 다른 무기를 계속 선택할 수 있습니다.");
      }
    });
  });

  const renderPalette = (weapons) => {
    if (!paletteEl) return;
    paletteEl.innerHTML = "";

    if (!weapons.length) {
      setHint("등록된 무기를 불러올 수 없습니다.");
      return;
    }

    setHint("무기를 드래그하거나 클릭한 뒤 오른쪽 코어/좋음/쓸만함 영역에 넣으세요.");

    weapons.forEach((weapon) => {
      const item = document.createElement("div");
      item.className = "weapon-item";
      item.draggable = true;
      item.title = weapon.title || weapon.file;

      const img = document.createElement("img");
      img.alt = weapon.title || weapon.file;
      img.src = `/img/weapons/${encodeURIComponent(weapon.file)}`;
      item.appendChild(img);

      item.addEventListener("dragstart", (event) => {
        event.dataTransfer.setData("application/json", JSON.stringify(weapon));
        event.dataTransfer.effectAllowed = "copy";
      });

      item.addEventListener("click", () => {
        activeWeapon = weapon;
        paletteEl.querySelectorAll(".weapon-item").forEach((el) => el.classList.remove("is-selected"));
        item.classList.add("is-selected");
        setHint(`${weapon.title || weapon.file} 선택됨. 오른쪽 코어/좋음/쓸만함 영역을 클릭하거나 드래그하세요.`);
      });

      paletteEl.appendChild(item);
    });
  };

  const selectedFiles = () => ({
    core: state.core.map((weapon) => weapon.file),
    good: state.good.map((weapon) => weapon.file),
    usable: state.usable.map((weapon) => weapon.file),
  });

  return { state, renderPalette, renderAll, selectedFiles };
}
