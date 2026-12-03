import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";
import { registerAlpineComponent, ensureAlpineStore } from "../../app/alpine.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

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
  if (state.chatId !== undefined && state.chatId !== null && state.chatId !== "") {
    return String(state.chatId);
  }
  try {
    return localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function resolveRoleBadge(group = null, me = null) {
  const rawRole =
    group?.role ??
    group?.member_role ??
    group?.chat_role ??
    group?.status ??
    (group?.is_owner ? "owner" : null) ??
    (group?.is_admin ? "admin" : null) ??
    (me?.is_superuser ? "admin" : null) ??
    me?.role ??
    "member";

  const normalized = String(rawRole).trim().toLowerCase();

  if (["creator", "owner", "founder", "владелец", "создатель"].includes(normalized)) {
    return {
      icon: "bi-star-fill",
      label: "Владелец",
      title: "Роль в группе: Владелец",
      variant: "text-warning",
    };
  }

  if (
    ["administrator", "admin", "organizer", "админ", "администратор", "организатор"].includes(
      normalized
    )
  ) {
    return {
      icon: "bi-shield-lock-fill",
      label: "Админ",
      title: "Роль в группе: Администратор",
      variant: "text-info",
    };
  }

  if (["moderator", "mod", "captain", "модератор", "капитан"].includes(normalized)) {
    const cleanLabel = decodeText(rawRole) || "Модератор";
    return {
      icon: "bi-person-badge-fill",
      label: cleanLabel,
      title: `Роль в группе: ${cleanLabel}`,
      variant: "text-success",
    };
  }

  if (["guest", "гость"].includes(normalized)) {
    return {
      icon: "bi-person",
      label: "Гость",
      title: "Роль в группе: Гость",
      variant: "text-body-secondary",
    };
  }

  return {
    icon: "bi-person-fill",
    label: "Участник",
    title: "Роль в группе: Участник",
    variant: "text-body-secondary",
  };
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
    // игнорируем недоступность localStorage
  }

  const patch = { chatId: validId };
  if (resetContext && groupChanged) {
    patch.gameId = null;
    patch.matchId = null;
  }

  store.setState(patch);

  const alpineApp = ensureAlpineStore("app");
  if (alpineApp) {
    alpineApp.chatId = validId;
    if (resetContext && groupChanged) {
      alpineApp.gameId = null;
      alpineApp.matchId = null;
    }
  }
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

  const alpineApp = ensureAlpineStore("app");
  if (alpineApp) {
    alpineApp.user = nextUser;
  }
}

function formatUserLabel(profile) {
  if (!profile || typeof profile !== "object") return "";
  const fullName = decodeText(profile.full_name);
  const firstName = decodeText(profile.first_name);
  const displayName = fullName || firstName || "";
  const username = profile.username ? `@${String(profile.username).replace(/^@/, "")}` : "";

  if (displayName && username) {
    return `${displayName} (${username})`;
  }
  if (displayName || username) {
    return displayName || username;
  }
  if (profile.id && Number(profile.id) !== 0) {
    return `ID: ${profile.id}`;
  }
  return "";
}

function resolveUserLabel(me) {
  const fromApi = formatUserLabel(me);
  if (fromApi) return fromApi;

  const fromStore = formatUserLabel(store.getState().user);
  if (fromStore) return fromStore;

  return "Гость";
}

function extractGroupsArray(groupsData) {
  if (Array.isArray(groupsData)) return groupsData;
  if (Array.isArray(groupsData?.groups)) return groupsData.groups;
  return [];
}

export function menuApp() {
  return {
    loadingProfile: true,
    loadingGroups: true,
    userLabel: "Загрузка...",
    currentProfile: null,
    groups: [],
    selectedGroupId: "",
    roleBadge: resolveRoleBadge(null, null),
    navItems: [
      { route: "games", title: "Игра", href: "./index.html#/games" },
      { route: "matches", title: "Запись", href: "./index.html#/matches" },
      { route: "payments", title: "Отчеты", href: "./index.html#/payments" },
      { route: "settings", title: "Настройки", href: "./index.html#/settings" },
    ],

    updateRoleBadge() {
      const activeGroup =
        this.groups.find((g) => String(g.chat_id) === String(this.selectedGroupId)) || null;
      this.roleBadge = resolveRoleBadge(activeGroup, this.currentProfile || store.getState().user);
    },

    async init() {
      this.loadingProfile = true;
      this.loadingGroups = true;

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

        this.currentProfile = me;
        syncMeProfileToStore(me);
        this.userLabel = resolveUserLabel(me);
        this.loadingProfile = false;

        const rawGroups = extractGroupsArray(groupsData);
        this.groups = rawGroups.map((group) => ({
          ...group,
          chat_id: group.chat_id,
          title: decodeText(group.title) || `Чат ${group.chat_id}`,
        }));

        const preferredId = getInitialGroupId();
        const matched = this.groups.find((g) => String(g.chat_id) === String(preferredId));

        if (!this.groups.length) {
          this.selectedGroupId = "";
          applySelectedGroup("", { resetContext: false });
        } else {
          this.selectedGroupId = String(matched ? matched.chat_id : this.groups[0].chat_id);
          applySelectedGroup(this.selectedGroupId, { resetContext: false });
        }

        this.updateRoleBadge();
      } catch (err) {
        this.userLabel = "Ошибка загрузки";
        console.error("Menu init failed:", err);
      } finally {
        this.loadingProfile = false;
        this.loadingGroups = false;
      }
    },

    onGroupChange() {
      applySelectedGroup(this.selectedGroupId, { resetContext: true });
      this.updateRoleBadge();
    },

    navigate(route, href) {
      if (route) {
        store.setState({ route });
        const alpineApp = ensureAlpineStore("app");
        if (alpineApp) {
          alpineApp.route = route;
        }
      }
      if (href) {
        window.location.assign(href);
      }
    },
  };
}

registerAlpineComponent("menuApp", menuApp);