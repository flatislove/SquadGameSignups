const STORAGE_KEY = "vb_platform_state_v1";
const API_BASE_URL = "https://volleyballrender.onrender.com";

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
    const firstName = tgUser.first_name || "User";
    const lastName = tgUser.last_name || null;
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

const saved = loadSaved();
const savedUser = saved?.user && Number(saved.user.id) > 0 ? saved.user : null;
const liveUser = getTelegramUser(savedUser);
const initialUser = liveUser.id > 0 ? liveUser : savedUser || liveUser;

const initialState = {
  route: "games",
  apiBaseUrl: API_BASE_URL,
  user: initialUser,
  chatId: null,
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
};

const listeners = new Set();

function persist() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        route: state.route,
        apiBaseUrl: API_BASE_URL,
        user: state.user && Number(state.user.id) > 0 ? state.user : null,
        chatId: state.chatId,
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
    Object.assign(state, patch);
    if ("apiBaseUrl" in patch && !patch.apiBaseUrl) {
      state.apiBaseUrl = API_BASE_URL;
    }
    if (state.route !== prevRoute && typeof window !== "undefined") {
      const targetHash = `#/${state.route}`;
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }
    persist();
    listeners.forEach((fn) => fn(state));
  },
  refreshTelegramUser() {
    const freshTg = getTelegramUser(state.user);
    if (freshTg.id > 0) {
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