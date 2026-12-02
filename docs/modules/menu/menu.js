import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

const userBadgeEl = document.querySelector("[data-user-badge]");
const groupSelectEl = document.getElementById("groupSelect");

function getInitialGroupId() {
  const state = store.getState();
  if (state.chatId !== undefined && state.chatId !== null) {
    return String(state.chatId);
  }
  return localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY) || "";
}

function applySelectedGroup(rawId) {
  const numericId = rawId !== "" && rawId !== null && rawId !== undefined ? Number(rawId) : null;
  const validId = Number.isFinite(numericId) && numericId !== 0 ? numericId : null;

  try {
    if (validId !== null) {
      localStorage.setItem(ACTIVE_GROUP_STORAGE_KEY, String(validId));
    } else {
      localStorage.removeItem(ACTIVE_GROUP_STORAGE_KEY);
    }
  } catch {
    // игнорируем ошибки доступа к localStorage
  }

  store.setState({
    chatId: validId,
    gameId: null,
    matchId: null,
  });
}

function renderUserBadge(me) {
  if (!userBadgeEl) return;
  if (me && (me.full_name || me.username || me.id)) {
    userBadgeEl.textContent = me.full_name || me.username || `ID: ${me.id}`;
    return;
  }
  const tgUser = store.getState().user;
  if (tgUser && tgUser.id && tgUser.id !== 0) {
    userBadgeEl.textContent = tgUser.username || tgUser.first_name || `ID: ${tgUser.id}`;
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
    opt.textContent = group.title || `Чат ${group.chat_id}`;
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

function renderMenuDebugBanner() {
  if (!document.body) return;

  const existing = document.getElementById("tg-menu-debug-banner");
  const user = store.getState().user;

  if (user && Number(user.id) > 0) {
    existing?.remove();
    return;
  }

  const tg = window.Telegram?.WebApp;
  const info = {
    hasTg: Boolean(tg),
    initDataLen: tg?.initData ? tg.initData.length : 0,
    unsafeId: tg?.initDataUnsafe?.user?.id ?? null,
    storeId: user?.id ?? 0,
  };

  const banner = existing || document.createElement("div");
  banner.id = "tg-menu-debug-banner";
  banner.style.cssText =
    "position:fixed;left:8px;right:8px;bottom:8px;z-index:9999;background:#2b1616;color:#ffd6d6;border:1px solid #ff6b6b;padding:8px 10px;border-radius:8px;font:12px/1.4 monospace;";
  banner.textContent =
    `TG debug -> hasTg:${info.hasTg} initDataLen:${info.initDataLen} unsafeId:${info.unsafeId} storeId:${info.storeId}`;

  if (!existing) {
    document.body.appendChild(banner);
  }
}

async function initMenu() {
  try {
    const tg = window.Telegram?.WebApp;
    tg?.ready?.();
    tg?.expand?.();

    if (typeof store.refreshTelegramUser === "function") {
      store.refreshTelegramUser();
    }

    renderMenuDebugBanner();

    const [me, groupsData] = await Promise.all([
      apiRequest("/api/players/me").catch(() => null),
      apiRequest("/api/groups").catch(() => ({ groups: [] })),
    ]);

    renderUserBadge(me);
    renderMenuDebugBanner();

    if (!groupSelectEl) return;

    const groups = Array.isArray(groupsData?.groups) ? groupsData.groups : [];
    const currentGroupId = getInitialGroupId();

    renderGroupOptions(groups, currentGroupId);

    if (!groups.length) {
      return;
    }

    applySelectedGroup(groupSelectEl.value);

    groupSelectEl.addEventListener("change", () => {
      applySelectedGroup(groupSelectEl.value);
    });
  } catch (err) {
    if (userBadgeEl) {
      userBadgeEl.textContent = "Ошибка загрузки меню";
    }
    renderMenuDebugBanner();
    console.error("Menu init failed:", err);
  }
}

initMenu();