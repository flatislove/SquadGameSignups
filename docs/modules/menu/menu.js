import { apiGet } from "../../shared/api/client.js";
import { store } from "../../app/store.js";

const userBadgeEl = document.querySelector("[data-user-badge]");
const groupSelectEl = document.getElementById("groupSelect");

async function initMenu() {
  try {
    const [me, groupsData] = await Promise.all([
      apiGet("/api/players/me").catch(() => null),
      apiGet("/api/groups").catch(() => ({ groups: [] })),
    ]);

    if (me && userBadgeEl) {
      userBadgeEl.textContent = me.full_name || me.username || `ID: ${me.id}`;
    } else if (userBadgeEl) {
      userBadgeEl.textContent = "Гость / режим просмотра";
    }

    const groups = Array.isArray(groupsData?.groups) ? groupsData.groups : [];
    const currentGroupId = store.getState().activeGroupId ?? localStorage.getItem("activeGroupId");

    groupSelectEl.innerHTML = "";
    if (!groups.length) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "Группы не найдены";
      groupSelectEl.appendChild(opt);
      return;
    }

    for (const group of groups) {
      const opt = document.createElement("option");
      opt.value = String(group.chat_id);
      opt.textContent = group.title || `Чат ${group.chat_id}`;
      if (String(group.chat_id) === String(currentGroupId)) {
        opt.selected = true;
      }
      groupSelectEl.appendChild(opt);
    }

    const selectedValue = groupSelectEl.value || String(groups[0].chat_id);
    groupSelectEl.value = selectedValue;
    localStorage.setItem("activeGroupId", selectedValue);
    if (typeof store.setActiveGroup === "function") {
      store.setActiveGroup(Number(selectedValue));
    }

    groupSelectEl.addEventListener("change", () => {
      const nextId = groupSelectEl.value;
      localStorage.setItem("activeGroupId", nextId);
      if (typeof store.setActiveGroup === "function") {
        store.setActiveGroup(nextId ? Number(nextId) : null);
      }
    });
  } catch (err) {
    if (userBadgeEl) {
      userBadgeEl.textContent = "Ошибка загрузки меню";
    }
    console.error("Menu init failed:", err);
  }
}

initMenu();