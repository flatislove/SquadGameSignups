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

function extractRoleFromMapOrList(source, chatId) {
  if (!source || chatId == null || chatId === "") return null;
  const key = String(chatId);

  if (!Array.isArray(source) && typeof source === "object") {
    if (key in source) return source[key];
    if (chatId in source) return source[chatId];
  }

  if (Array.isArray(source)) {
    const found = source.find(
      (item) =>
        item &&
        typeof item === "object" &&
        String(item.chat_id ?? item.group_id ?? item.id ?? "") === key
    );
    if (found) {
      return (
        found.role ??
        found.member_role ??
        found.my_role ??
        found.user_role ??
        found.chat_role ??
        found.group_role ??
        found.status ??
        found.member_status ??
        found.chat_member_status ??
        null
      );
    }
  }

  return null;
}

function resolveRoleBadge(group = null, me = null, groupsData = null, groupRoleData = null) {
  const chatId = group?.chat_id ?? group?.id ?? null;

  const fromGroupRoleEndpoint =
    groupRoleData?.role ??
    groupRoleData?.group_role?.role ??
    (groupRoleData?.group_role?.is_owner ? "owner" : null) ??
    (groupRoleData?.group_role?.is_admin ? "admin" : null) ??
    groupRoleData?.group_role?.status ??
    groupRoleData?.status;

  const fromGroupObj =
    group?.role ??
    group?.member_role ??
    group?.my_role ??
    group?.user_role ??
    group?.chat_role ??
    group?.group_role ??
    group?.status ??
    group?.member_status ??
    group?.chat_member_status ??
    (group?.is_owner ? "owner" : null) ??
    (group?.is_admin ? "admin" : null);

  const fromGroupsContainer =
    extractRoleFromMapOrList(groupsData?.roles, chatId) ??
    extractRoleFromMapOrList(groupsData?.user_roles, chatId) ??
    extractRoleFromMapOrList(groupsData?.group_roles, chatId) ??
    extractRoleFromMapOrList(groupsData?.member_roles, chatId);

  const fromProfile =
    extractRoleFromMapOrList(me?.group_roles, chatId) ??
    extractRoleFromMapOrList(me?.roles, chatId) ??
    extractRoleFromMapOrList(me?.groups, chatId) ??
    (me?.is_superuser ? "admin" : null) ??
    me?.role;

  const rawRole =
    fromGroupRoleEndpoint ?? fromGroupObj ?? fromGroupsContainer ?? fromProfile ?? "member";
  const normalized = String(rawRole).trim().toLowerCase();

  if (["creator", "owner", "founder", "владелец", "создатель"].includes(normalized)) {
    return {
      key: "owner",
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
      key: "admin",
      icon: "bi-shield-lock-fill",
      label: "Админ",
      title: "Роль в группе: Администратор",
      variant: "text-info",
    };
  }

  if (["moderator", "mod", "captain", "модератор", "капитан"].includes(normalized)) {
    const cleanLabel = decodeText(rawRole) || "Модератор";
    return {
      key: "moderator",
      icon: "bi-person-badge-fill",
      label: cleanLabel,
      title: `Роль в группе: ${cleanLabel}`,
      variant: "text-success",
    };
  }

  if (["guest", "гость"].includes(normalized)) {
    return {
      key: "guest",
      icon: "bi-person",
      label: "Гость",
      title: "Роль в группе: Гость",
      variant: "text-body-secondary",
    };
  }

  return {
    key: "member",
    icon: "bi-person-fill",
    label: "Участник",
    title: "Роль в группе: Участник",
    variant: "text-body-secondary",
  };
}

function getUserNameColorConfig(roleBadge) {
  const roleKey = String(roleBadge?.key || "").trim().toLowerCase();
  const label = String(roleBadge?.label || "").trim().toLowerCase();

  if (roleKey === "owner" || label === "владелец") {
    return {
      className: "",
      style: "color: #a855f7;",
    };
  }

  if (roleKey === "admin" || label === "админ" || label === "администратор") {
    return {
      className: "text-success",
      style: "",
    };
  }

  return {
    className: "",
    style: "",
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
    userNameClass: "",
    userNameStyle: "",
    currentProfile: null,
    groupsMeta: null,
    groups: [],
    selectedGroupId: "",
    roleByChatId: {},
    roleBadge: resolveRoleBadge(null, null, null, null),
    navItems: [
      { route: "games", title: "Игра", href: "./index.html#/games" },
      { route: "matches", title: "Запись", href: "./index.html#/matches" },
      { route: "payments", title: "Отчеты", href: "./index.html#/payments" },
      { route: "settings", title: "Настройки", href: "./index.html#/settings" },
    ],

    updateRoleBadge() {
      const chatKey = String(this.selectedGroupId || "");
      const activeGroup =
        this.groups.find((g) => String(g.chat_id) === chatKey) || null;
      const groupRoleData = chatKey ? this.roleByChatId[chatKey] || null : null;

      this.roleBadge = resolveRoleBadge(
        activeGroup,
        this.currentProfile || store.getState().user,
        this.groupsMeta,
        groupRoleData
      );

      const nameColor = getUserNameColorConfig(this.roleBadge);
      this.userNameClass = nameColor.className;
      this.userNameStyle = nameColor.style;
    },

    async refreshGroupRole(chatId) {
      const chatKey = String(chatId || "").trim();
      if (!chatKey) {
        this.updateRoleBadge();
        return;
      }

      try {
        const meWithRole = await apiRequest("/api/players/me", {
          query: { chat_id: chatKey },
        });
        if (meWithRole && typeof meWithRole === "object") {
          this.roleByChatId = {
            ...this.roleByChatId,
            [chatKey]: meWithRole,
          };
        }
      } catch (err) {
        console.warn("Failed to refresh group role:", err);
      } finally {
        this.updateRoleBadge();
      }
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
        this.groupsMeta = groupsData && typeof groupsData === "object" ? groupsData : null;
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
          this.updateRoleBadge();
        } else {
          this.selectedGroupId = String(matched ? matched.chat_id : this.groups[0].chat_id);
          applySelectedGroup(this.selectedGroupId, { resetContext: false });
          this.updateRoleBadge();
          await this.refreshGroupRole(this.selectedGroupId);
        }
      } catch (err) {
        this.userLabel = "Ошибка загрузки";
        console.error("Menu init failed:", err);
      } finally {
        this.loadingProfile = false;
        this.loadingGroups = false;
      }
    },

    async onGroupChange() {
      applySelectedGroup(this.selectedGroupId, { resetContext: true });
      this.updateRoleBadge();
      await this.refreshGroupRole(this.selectedGroupId);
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