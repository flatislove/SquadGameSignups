import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";
import { registerAlpineComponent, ensureAlpineStore } from "../../app/alpine.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";
const GROUP_ROLES_STORAGE_KEY = "activeGroupRoles";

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

function readCachedGroupRoles() {
  try {
    const raw = localStorage.getItem(GROUP_ROLES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeCachedGroupRole(chatId, roleData) {
  const key = String(chatId || "").trim();
  if (!key || !roleData) return;
  try {
    const current = readCachedGroupRoles();
    current[key] = roleData;
    localStorage.setItem(GROUP_ROLES_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // игнорируем недоступность localStorage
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

function resolveRoleState(group = null, me = null, groupsData = null, groupRoleData = null) {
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
      label: "Владелец",
      title: "Роль в группе: Владелец",
      nameClass: "",
      nameStyle: "color: #a855f7;",
      canManageUi: true,
    };
  }

  if (
    ["administrator", "admin", "organizer", "админ", "администратор", "организатор"].includes(
      normalized
    )
  ) {
    return {
      key: "admin",
      label: "Админ",
      title: "Роль в группе: Администратор",
      nameClass: "text-success",
      nameStyle: "",
      canManageUi: true,
    };
  }

  if (["moderator", "mod", "captain", "модератор", "капитан"].includes(normalized)) {
    const cleanLabel = decodeText(rawRole) || "Модератор";
    return {
      key: "moderator",
      label: cleanLabel,
      title: `Роль в группе: ${cleanLabel}`,
      nameClass: "",
      nameStyle: "",
      canManageUi: false,
    };
  }

  if (["guest", "гость"].includes(normalized)) {
    return {
      key: "guest",
      label: "Гость",
      title: "Роль в группе: Гость",
      nameClass: "",
      nameStyle: "",
      canManageUi: false,
    };
  }

  return {
    key: "member",
    label: "Участник",
    title: "Роль в группе: Участник",
    nameClass: "",
    nameStyle: "",
    canManageUi: false,
  };
}

function syncRoleToGlobalState(chatId, roleState) {
  const validChatId = chatId || null;
  const rolePatch = {
    chatId: validChatId,
    groupRole: roleState.key,
    groupRoleLabel: roleState.label,
    canManageGroupUi: roleState.canManageUi,
  };

  store.setState(rolePatch);

  const alpineApp = ensureAlpineStore("app");
  if (alpineApp) {
    alpineApp.chatId = validChatId;
    alpineApp.groupRole = roleState.key;
    alpineApp.groupRoleLabel = roleState.label;
    alpineApp.canManageGroupUi = roleState.canManageUi;
  }

  if (validChatId) {
    writeCachedGroupRole(validChatId, {
      key: roleState.key,
      label: roleState.label,
      title: roleState.title,
      nameClass: roleState.nameClass,
      nameStyle: roleState.nameStyle,
      canManageUi: roleState.canManageUi,
    });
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
    roleTitle: "Роль в группе: Участник",
    currentProfile: null,
    groupsMeta: null,
    groups: [],
    selectedGroupId: "",
    roleByChatId: {},
    navItems: [
      { route: "games", title: "Игра", href: "./index.html#/games" },
      { route: "matches", title: "Запись", href: "./index.html#/matches" },
      { route: "reports", title: "Отчеты", href: "./index.html#/reports" },
      { route: "settings", title: "Настройки", href: "./index.html#/settings" },
    ],

    updateRoleDisplay() {
      const chatKey = String(this.selectedGroupId || "");
      const activeGroup =
        this.groups.find((g) => String(g.chat_id) === chatKey) || null;
      const groupRoleData = chatKey ? this.roleByChatId[chatKey] || null : null;
      const cachedRole = chatKey ? readCachedGroupRoles()[chatKey] || null : null;

      let roleState = resolveRoleState(
        activeGroup,
        this.currentProfile || store.getState().user,
        this.groupsMeta,
        groupRoleData
      );

      if (!groupRoleData && !activeGroup && cachedRole) {
        roleState = { ...roleState, ...cachedRole };
      }

      this.userNameClass = roleState.nameClass;
      this.userNameStyle = roleState.nameStyle;
      this.roleTitle = roleState.title;

      const numericChatId = chatKey ? Number(chatKey) : null;
      syncRoleToGlobalState(
        Number.isFinite(numericChatId) && numericChatId !== 0 ? numericChatId : null,
        roleState
      );
    },

    async refreshGroupRole(chatId) {
      const chatKey = String(chatId || "").trim();
      if (!chatKey) {
        this.updateRoleDisplay();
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
        this.updateRoleDisplay();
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
          this.updateRoleDisplay();
        } else {
          this.selectedGroupId = String(matched ? matched.chat_id : this.groups[0].chat_id);
          applySelectedGroup(this.selectedGroupId, { resetContext: false });
          this.updateRoleDisplay();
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
      this.updateRoleDisplay();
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