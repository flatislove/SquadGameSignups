import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

const userBadgeEl = document.querySelector("[data-user-badge]");
const groupSelectEl = document.getElementById("groupSelect");

function decodeText(val) {
  if (!val || typeof val !== "string") return val;
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

function getInitialGroupId() {
  const state = store.getState();
  if (state.chatId !== undefined && state.chatId !== null) {
    return String(state.chatId);
  }
  try {
    return localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function applySelectedGroup(rawId, { resetContextIfChanged = true } = {}) {
  const numericId = rawId !== "" && rawId !== null && rawId !== undefined ? Number(rawId) : null;
  const validId = Number.isFinite(numericId) && numericId !== 0 ? numericId : null;
  const prevChatId = store.getState().chatId ?? null;
  const groupChanged = prevChatId !== validId;

  try {
    if (validId !== null) {
      localStorage.setItem(ACTIVE_GROUP_STORAGE_KEY, String(validId));
    } else {
      localStorage.removeItem(ACTIVE_GROUP_STORAGE_KEY);
    }
  } catch {
    // игнорируем ошибки доступа к localStorage
  }

  const patch = { chatId: validId };
  if (groupChanged && resetContextIfChanged) {
    patch.gameId = null;
    patch.matchId = null;
  }

  store.setState(patch);
}

function syncMeProfileToStore(me) {
  if (!me || typeof me !== "object") return;
  const currentUser = store.getState().user || {};
  const decodedFirst =
    decodeText(me.first_name) || decodeText(me.full_name) || currentUser.first_name || "User";
  const decodedFull = decodeText(me.full_name) || currentUser.full_name || null;

  const nextUser = {
    ...currentUser,
    id: me.id != null ? Number(me.id) : currentUser.id || 0,
    username: me.username ?? currentUser.username ?? null,
    first_name: decodedFirst,
    full_name: decodedFull,
    role: me.role || currentUser.role || "player",
    is_superuser:
      typeof me.is_superuser === "boolean"
        ? me.is_superuser
        : Boolean(currentUser.is_superuser),
  };
  store.setState({ user: nextUser });
}

function renderUserBadge(me) {
  if (!userBadgeEl) return;
  const decodedFull = decodeText(me?.full_name);
  const decodedFirst = decodeText(me?.first_name);

  if (me && (decodedFull || me.username || decodedFirst || me.id)) {
    userBadgeEl.textContent = decodedFull || me.username || decodedFirst || `ID: ${me.id}`;
    return;
  }
  const tgUser = store.getState().user;
  if (tgUser && tgUser.id && tgUser.id !== 0) {
    userBadgeEl.textContent =
      decodeText(tgUser.full_name) ||
      tgUser.username ||
      decodeText(tgUser.first_name) ||
      `ID: ${tgUser.id}`;
    return;
  }
  userBadgeEl.textContent = "Гость / режим просмотра";
}

function renderGroupOptions(groups, preferredId) {
  if (!groupSelectEl) return;

  groupSelectEl.innerHTML = "";

  if (!groups.length) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "Группы не найдены";
    groupSelectEl.appendChild(opt);
    return;
  }

  let matched = false;
  for (const group of groups) {
    const value = String(group.chat_id);
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = decodeText(group.title) || `Чат ${group.chat_id}`;
    if (preferredId && value === String(preferredId)) {
      opt.selected = true;
      matched = true;
    }
    groupSelectEl.appendChild(opt);
  }

  if (!matched) {
    groupSelectEl.value = String(groups[0].chat_id);
  }
}

function bindMenuLinks() {
  document.querySelectorAll("a[data-route-link]").forEach((link) => {
    link.addEventListener("click", (e) => {
      const route = link.dataset.routeLink;
      const href = link.getAttribute("href");
      if (route) {
        store.setState({ route });
      }
      if (href) {
        e.preventDefault();
        window.location.assign(href);
      }
    });
  });
}

async function initMenu() {
  bindMenuLinks();

  try {
    const tg = window.Telegram?.WebApp;
    tg?.ready?.();
    tg?.expand?.();

    if (typeof store.refreshTelegramUser === "function") {
      store.refreshTelegramUser();
    }

    const [me, groupsData] = await Promise.all([
      apiRequest("/api/players/me").catch(() => null),
      apiRequest("/api/groups").catch(() => ({ groups: [] })),
    ]);

    syncMeProfileToStore(me);
    renderUserBadge(me);

    if (!groupSelectEl) return;

    const groups = Array.isArray(groupsData?.groups) ? groupsData.groups : [];
    const currentGroupId = getInitialGroupId();

    renderGroupOptions(groups, currentGroupId);

    if (!groups.length) {
      return;
    }

    applySelectedGroup(groupSelectEl.value, { resetContextIfChanged: true });

    groupSelectEl.addEventListener("change", () => {
      applySelectedGroup(groupSelectEl.value, { resetContextIfChanged: true });
    });
  } catch (err) {
    if (userBadgeEl) {
      userBadgeEl.textContent = "Ошибка загрузки меню";
    }
    console.error("Menu init failed:", err);
  }
}

initMenu();