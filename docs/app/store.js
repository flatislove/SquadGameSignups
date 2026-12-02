const STORAGE_KEY = "vb_platform_state_v1";
const API_BASE_URL = "https://volleyballrender.onrender.com";

function getTelegramUser() {
  const tgUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (tgUser && tgUser.id) {
    return {
      id: Number(tgUser.id),
      username: tgUser.username || null,
      first_name: tgUser.first_name || "User",
      is_superuser: false,
      role: "player",
    };
  }
  return {
    id: 0,
    username: null,
    first_name: "Guest",
    is_superuser: false,
    role: "player",
  };
}

const initialState = {
  route: "games",
  apiBaseUrl: API_BASE_URL,
  user: getTelegramUser(),
  chatId: null,
  gameId: null,
  matchId: null,
  scoreboardId: null,
  bannerError: null,
  bannerInfo: null,
};

function loadSaved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

const saved = loadSaved();
const savedUser = saved?.user && Number(saved.user.id) > 0 ? saved.user : null;
const liveUser = getTelegramUser();

const state = {
  ...initialState,
  ...saved,
  apiBaseUrl: API_BASE_URL,
  user: liveUser.id > 0 ? liveUser : savedUser || liveUser,
};

const listeners = new Set();

function persist() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        route: state.route,
        apiBaseUrl: API_BASE_URL,
        user: state.user?.id > 0 ? state.user : null,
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
    Object.assign(state, patch);
    if (patch && "apiBaseUrl" in patch && !patch.apiBaseUrl) {
      state.apiBaseUrl = API_BASE_URL;
    }
    persist();
    listeners.forEach((fn) => fn(state));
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