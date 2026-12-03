import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";
import { renderLoadingState } from "../../shared/ui/spinner.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

let userBadgeEl = null;
let groupSelectEl = null;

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

function applySelectedGroup(rawId, { resetContext = false } = {}) {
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
  }

  const patch = { chatId: validId };
  if (resetContext && groupChanged) {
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

function renderLoadingBadge(text = "Загрузка профиля...") {
  if (!userBadgeEl) return;
  userBadgeEl.innerHTML = renderLoadingState(text, { size: "sm" });
}

function renderLoadingGroupsPlaceholder() {
  if (!groupSelectEl) return;
  groupSelectEl.disabled = true;
  groupSelectEl.innerHTML = `<option value="">Загрузка...</option>`;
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
    groupSelectEl.disabled = false;
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "Группы не найдены";
    groupSelectEl.appendChild(opt);
    return;
  }

  groupSelectEl.disabled = false;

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
  userBadgeEl = document.querySelector("[data-user-badge]");
  groupSelectEl = document.getElementById("groupSelect");

  bindMenuLinks();
  renderLoadingBadge("Загрузка профиля...");
  renderLoadingGroupsPlaceholder();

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

    applySelectedGroup(groupSelectEl.value, { resetContext: false });

    groupSelectEl.addEventListener("change", () => {
      applySelectedGroup(groupSelectEl.value, { resetContext: true });
    });
  } catch (err) {
    if (groupSelectEl) {
      groupSelectEl.disabled = false;
    }
    if (userBadgeEl) {
      userBadgeEl.textContent = "Ошибка загрузки меню";
    }
    console.error("Menu init failed:", err);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initMenu, { once: true });
} else {
  initMenu();
}