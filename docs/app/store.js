const STORAGE_KEY = "vb_platform_state_v1";
const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";
const API_BASE_URL = "https://volleyballrender.onrender.com";

function decodeField(val) {
  if (!val || typeof val !== "string") return val;
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

function normalizeChatId(rawId) {
  if (rawId === undefined || rawId === null || rawId === "") return null;
  const num = Number(rawId);
  return Number.isFinite(num) && num !== 0 ? Math.trunc(num) : null;
}

function parseUserFromInitData() {
  try {
    const rawInitData = window.Telegram?.WebApp?.initData;
    if (!rawInitData || typeof rawInitData !== "string") return null;
    const params = new URLSearchParams(rawInitData);
    const rawUser = params.get("user");
    if (!rawUser) return null;
    const parsed = JSON.parse(rawUser);
    if (parsed && Number(parsed.id) > 0) {
      return parsed;
    }
  } catch {
    // ignore malformed initData
  }
  return null;
}

function getTelegramUser(existingUser = null) {
  const tgUser =
    window.Telegram?.WebApp?.initDataUnsafe?.user || parseUserFromInitData();

  if (tgUser && Number(tgUser.id) > 0) {
    const id = Number(tgUser.id);
    const sameId = existingUser && Number(existingUser.id) === id;
    const firstName = decodeField(tgUser.first_name) || "User";
    const lastName = tgUser.last_name ? decodeField(tgUser.last_name) : null;
    const fullName = [firstName, lastName].filter(Boolean).join(" ") || null;

    return {
      id,
      username: tgUser.username || null,
      first_name: firstName,
      last_name: lastName,
      full_name: fullName,
      is_superuser: sameId ? Boolean(existingUser.is_superuser) : false,
      role: sameId ? existingUser.role || "player" : "player",
    };
  }

  return {
    id: 0,
    username: null,
    first_name: "Guest",
    last_name: null,
    full_name: null,
    is_superuser: false,
    role: "player",
  };
}

function isEqualValue(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a === "object" && a !== null && typeof b === "object" && b !== null) {
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch {
      return false;
    }
  }
  return false;
}

function loadSaved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function loadActiveGroupIdFromStorage() {
  try {
    return normalizeChatId(localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY));
  } catch {
    return null;
  }
}

const saved = loadSaved();
const savedUser = saved?.user && Number(saved.user.id) > 0 ? saved.user : null;
const liveUser = getTelegramUser(savedUser);
const initialUser = liveUser.id > 0 ? liveUser : savedUser || liveUser;
const initialChatId =
  normalizeChatId(saved?.chatId) ?? loadActiveGroupIdFromStorage();

const initialState = {
  route: "games",
  apiBaseUrl: API_BASE_URL,
  user: initialUser,
  chatId: null,
  groupRole: "member",
  groupRoleLabel: "Участник",
  canManageGroupUi: false,
  gameId: null,
  matchId: null,
  scoreboardId: null,
  bannerError: null,
  bannerInfo: null,
};

const state = {
  ...initialState,
  ...saved,
  apiBaseUrl: API_BASE_URL,
  user: initialUser,
  chatId: initialChatId,
};

const listeners = new Set();
let alpineBridgeBound = false;

function persist() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        route: state.route,
        apiBaseUrl: API_BASE_URL,
        user: state.user && Number(state.user.id) > 0 ? state.user : null,
        chatId: state.chatId,
        groupRole: state.groupRole,
        groupRoleLabel: state.groupRoleLabel,
        canManageGroupUi: Boolean(state.canManageGroupUi),
        gameId: state.gameId,
        matchId: state.matchId,
        scoreboardId: state.scoreboardId,
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export const store = {
  getState() {
    return state;
  },
  setState(patch) {
    if (!patch || typeof patch !== "object") return;
    const prevRoute = state.route;
    let changed = false;

    Object.keys(patch).forEach((key) => {
      let nextVal = key === "apiBaseUrl" && !patch[key] ? API_BASE_URL : patch[key];
      if (key === "chatId") {
        nextVal = normalizeChatId(nextVal);
      }
      if (!isEqualValue(state[key], nextVal)) {
        state[key] = nextVal;
        changed = true;
      }
    });

    if (!changed) return;

    if (state.route !== prevRoute && typeof window !== "undefined") {
      const targetHash = `#/${state.route}`;
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }
    persist();
    listeners.forEach((fn) => fn(state));
    if (!alpineBridgeBound && typeof window !== "undefined" && window.Alpine?.store) {
      pushSnapshotToAlpine(state);
    }
  },
  setChatId(chatId, { resetContext = true } = {}) {
    const validId = normalizeChatId(chatId);
    const prevId = normalizeChatId(state.chatId);
    try {
      if (validId !== null) {
        localStorage.setItem(ACTIVE_GROUP_STORAGE_KEY, String(validId));
      } else {
        localStorage.removeItem(ACTIVE_GROUP_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }

    const patch = { chatId: validId };
    if (resetContext && prevId !== validId) {
      patch.gameId = null;
      patch.matchId = null;
      patch.groupRole = "member";
      patch.groupRoleLabel = "Участник";
      patch.canManageGroupUi = false;
    }
    this.setState(patch);
  },
  refreshTelegramUser() {
    const freshTg = getTelegramUser(state.user);
    if (freshTg.id > 0 && !isEqualValue(state.user, freshTg)) {
      this.setState({ user: freshTg });
      return true;
    }
    return false;
  },
  setError(msg) {
    this.setState({ bannerError: msg, bannerInfo: null });
  },
  setInfo(msg) {
    this.setState({ bannerInfo: msg, bannerError: null });
  },
  clearBanners() {
    this.setState({ bannerError: null, bannerInfo: null });
  },
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

function pushSnapshotToAlpine(nextState) {
  if (typeof window === "undefined") return;
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.store !== "function") return;

  const current = alpine.store("app");
  if (!current) {
    alpine.store("app", {
      ...nextState,
      setState(patch) {
        store.setState(patch);
      },
      setRoute(route) {
        if (route === "menu") {
          const menuUrl = new URL("./menu.html", window.location.href).toString();
          window.location.assign(menuUrl);
          return;
        }
        store.setState({ route });
      },
      setChatId(chatId, options) {
        store.setChatId(chatId, options);
      },
      goMenu() {
        const menuUrl = new URL("./menu.html", window.location.href).toString();
        window.location.assign(menuUrl);
      },
      setError(msg) {
        store.setError(msg);
      },
      setInfo(msg) {
        store.setInfo(msg);
      },
      clearBanners() {
        store.clearBanners();
      },
      refreshTelegramUser() {
        return store.refreshTelegramUser();
      },
    });
  } else {
    Object.keys(nextState).forEach((key) => {
      if (!isEqualValue(current[key], nextState[key])) {
        current[key] = nextState[key];
      }
    });
  }

  if (!alpineBridgeBound) {
    alpineBridgeBound = true;
    listeners.add((updatedState) => {
      const target = window.Alpine?.store?.("app");
      if (target) {
        Object.keys(updatedState).forEach((key) => {
          if (!isEqualValue(target[key], updatedState[key])) {
            target[key] = updatedState[key];
          }
        });
      }
    });
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("alpine:init", () => pushSnapshotToAlpine(state), { once: true });
  if (document.readyState !== "loading") {
    pushSnapshotToAlpine(state);
  } else {
    document.addEventListener("DOMContentLoaded", () => pushSnapshotToAlpine(state), { once: true });
  }
}