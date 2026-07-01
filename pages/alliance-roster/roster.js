const allianceList = document.getElementById("allianceList");
const emptyState = document.getElementById("emptyState");
const addAllianceBtn = document.getElementById("addAllianceBtn");
const saveAllBtn = document.getElementById("saveAllBtn");
const logoutBtn = document.getElementById("logoutBtn");
const pageStatus = document.getElementById("pageStatus");
const allianceTemplate = document.getElementById("allianceTemplate");

let alliances = [];
const dirtyAllianceIds = new Set();

function blankMember() {
  return { name: "", uid: "" };
}

function normalizeAlliance(item) {
  const members = Array.isArray(item?.members) ? item.members.slice(0, 40) : [];
  const storedName = String(item?.name || "");
  while (members.length < 40) members.push(blankMember());
  return {
    id: String(item?.id || ""),
    name: storedName === "\uC0C8 \uC5F0\uB9F9" ? "New Union" : storedName || "New Union",
    members: members.map((member) => ({
      name: String(member?.name || ""),
      uid: String(member?.uid || ""),
    })),
  };
}

async function request(action, payload = null) {
  const options = payload === null
    ? { headers: { Accept: "application/json" }, cache: "no-store" }
    : {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-CSRF-Token": window.ROSTER_CSRF,
        },
        body: JSON.stringify({ action, ...payload }),
      };
  const url = payload === null ? `./api.php?action=${encodeURIComponent(action)}&v=${Date.now()}` : "./api.php";
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    location.reload();
    throw new Error("Your session has expired.");
  }
  if (!response.ok || !data.ok) throw new Error(data.error || "Unable to process the request.");
  return data;
}

function setPageStatus(message, isError = false) {
  pageStatus.textContent = message;
  pageStatus.classList.toggle("is-error", isError);
}

function filledMemberCount(alliance) {
  return alliance.members.filter((member) => member.name.trim() || member.uid.trim()).length;
}

function markDirty(card, alliance) {
  dirtyAllianceIds.add(alliance.id);
  card.classList.add("is-dirty");
  card.querySelector(".alliance-status").textContent = "You have unsaved changes.";
  card.querySelector(".member-count").textContent = `${filledMemberCount(alliance)} / 40`;
  saveAllBtn.disabled = false;
}

function createMemberSlot(alliance, index, card) {
  const slot = document.createElement("label");
  slot.className = "member-slot";

  const number = document.createElement("span");
  number.className = "slot-number";
  number.textContent = String(index + 1).padStart(2, "0");

  const name = document.createElement("input");
  name.type = "text";
  name.maxLength = 40;
  name.placeholder = "Name";
  name.value = alliance.members[index].name;
  name.setAttribute("aria-label", `Member ${index + 1} name`);

  const uid = document.createElement("input");
  uid.type = "text";
  uid.maxLength = 64;
  uid.inputMode = "numeric";
  uid.placeholder = "UID";
  uid.value = alliance.members[index].uid;
  uid.setAttribute("aria-label", `Member ${index + 1} UID`);

  name.addEventListener("input", () => {
    alliance.members[index].name = name.value;
    markDirty(card, alliance);
  });
  uid.addEventListener("input", () => {
    alliance.members[index].uid = uid.value;
    markDirty(card, alliance);
  });

  slot.append(number, name, uid);
  return slot;
}

function renderAlliance(alliance) {
  const card = allianceTemplate.content.firstElementChild.cloneNode(true);
  card.dataset.id = alliance.id;
  const nameInput = card.querySelector(".alliance-name-input");
  const memberGrid = card.querySelector(".member-grid");
  const count = card.querySelector(".member-count");
  const status = card.querySelector(".alliance-status");
  const deleteButton = card.querySelector(".delete-alliance-button");
  const pasteButton = card.querySelector(".paste-names-button");
  const pastePanel = card.querySelector(".bulk-paste-panel");
  const pasteInput = card.querySelector(".bulk-paste-input");
  const applyPasteButton = card.querySelector(".apply-paste-button");
  const cancelPasteButton = card.querySelector(".cancel-paste-button");

  nameInput.value = alliance.name;
  count.textContent = `${filledMemberCount(alliance)} / 40`;
  for (let index = 0; index < 40; index += 1) {
    memberGrid.append(createMemberSlot(alliance, index, card));
  }
  if (dirtyAllianceIds.has(alliance.id)) {
    card.classList.add("is-dirty");
    status.textContent = "You have unsaved changes.";
  }

  nameInput.addEventListener("input", () => {
    alliance.name = nameInput.value;
    markDirty(card, alliance);
  });

  pasteButton.addEventListener("click", () => {
    pastePanel.hidden = !pastePanel.hidden;
    if (!pastePanel.hidden) pasteInput.focus();
  });

  cancelPasteButton.addEventListener("click", () => {
    pastePanel.hidden = true;
    pasteInput.value = "";
  });

  applyPasteButton.addEventListener("click", () => {
    const names = pasteInput.value
      .split(/\r?\n/)
      .map((value) => value.trim())
      .filter(Boolean);
    if (!names.length) {
      status.textContent = "Paste at least one name.";
      pasteInput.focus();
      return;
    }

    const emptySlots = alliance.members
      .map((member, index) => ({ member, index }))
      .filter(({ member }) => !member.name.trim() && !member.uid.trim());
    if (!emptySlots.length) {
      status.textContent = "This Union has no empty slots.";
      return;
    }

    const addedCount = Math.min(names.length, emptySlots.length);
    const nameInputs = card.querySelectorAll('.member-slot input[placeholder="Name"]');
    for (let index = 0; index < addedCount; index += 1) {
      const slotIndex = emptySlots[index].index;
      alliance.members[slotIndex].name = names[index].slice(0, 40);
      nameInputs[slotIndex].value = alliance.members[slotIndex].name;
    }

    markDirty(card, alliance);
    status.textContent = names.length > addedCount
      ? `${addedCount} names added. ${names.length - addedCount} names did not fit.`
      : `${addedCount} ${addedCount === 1 ? "name" : "names"} added. Select Save All to save.`;
    pastePanel.hidden = true;
    pasteInput.value = "";
  });

  deleteButton.addEventListener("click", async () => {
    if (!confirm(`Delete the '${alliance.name}' Union and all 40 member entries?`)) return;
    deleteButton.disabled = true;
    try {
      await request("delete", { id: alliance.id });
      dirtyAllianceIds.delete(alliance.id);
      alliances = alliances.filter((item) => item.id !== alliance.id);
      render();
      setPageStatus("Union deleted.");
    } catch (error) {
      status.textContent = error.message;
      deleteButton.disabled = false;
    }
  });

  return card;
}

function render() {
  allianceList.innerHTML = "";
  alliances.forEach((alliance) => allianceList.append(renderAlliance(alliance)));
  emptyState.hidden = alliances.length !== 0;
  saveAllBtn.disabled = dirtyAllianceIds.size === 0;
}

async function load() {
  setPageStatus("Loading roster...");
  try {
    const data = await request("list");
    alliances = (data.alliances || []).map(normalizeAlliance);
    render();
    setPageStatus("");
  } catch (error) {
    setPageStatus(error.message, true);
  }
}

addAllianceBtn.addEventListener("click", async () => {
  addAllianceBtn.disabled = true;
  setPageStatus("Adding Union...");
  try {
    const data = await request("create", {});
    const alliance = normalizeAlliance(data.alliance);
    alliances.push(alliance);
    render();
    setPageStatus("New Union added. Edit the name, then save it.");
    const card = allianceList.querySelector(`[data-id="${CSS.escape(alliance.id)}"]`);
    card?.querySelector(".alliance-name-input")?.focus();
    card?.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    setPageStatus(error.message, true);
  } finally {
    addAllianceBtn.disabled = false;
  }
});

saveAllBtn.addEventListener("click", async () => {
  const targets = alliances.filter((alliance) => dirtyAllianceIds.has(alliance.id));
  if (!targets.length) return;

  saveAllBtn.disabled = true;
  addAllianceBtn.disabled = true;
  saveAllBtn.textContent = "Saving...";
  setPageStatus(`Saving ${targets.length} ${targets.length === 1 ? "Union" : "Unions"}...`);
  let failed = 0;

  for (const alliance of targets) {
    const card = allianceList.querySelector(`[data-id="${CSS.escape(alliance.id)}"]`);
    const status = card?.querySelector(".alliance-status");
    const nameInput = card?.querySelector(".alliance-name-input");
    if (!alliance.name.trim()) {
      if (status) status.textContent = "Enter a Union name.";
      nameInput?.focus();
      failed += 1;
      continue;
    }

    if (status) status.textContent = "Saving...";
    try {
      await request("update", {
        id: alliance.id,
        name: alliance.name.trim(),
        members: alliance.members,
      });
      alliance.name = alliance.name.trim();
      if (nameInput) nameInput.value = alliance.name;
      dirtyAllianceIds.delete(alliance.id);
      card?.classList.remove("is-dirty");
      if (status) status.textContent = "Saved.";
    } catch (error) {
      failed += 1;
      if (status) status.textContent = error.message;
    }
  }

  saveAllBtn.textContent = "Save All";
  addAllianceBtn.disabled = false;
  saveAllBtn.disabled = dirtyAllianceIds.size === 0;
  setPageStatus(failed ? `${failed} Union save failed. Check the highlighted card.` : "All changes saved.", failed > 0);
});

logoutBtn.addEventListener("click", async () => {
  try {
    await request("logout", {});
  } finally {
    location.reload();
  }
});

load();
