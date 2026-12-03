import { store } from "./store.js";
import { renderRoute } from "./router.js";
import { ensureAlpineStore, startAlpineOnce } from "./alpine.js";
import { renderReportsTemplate } from "../modules/reports/reports.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

const VALID_ROUTES = new Set([
  "settings",
  "games",
  "matches",
  "players",
  "groups",
  "scoreboard",
  "payments",
  "reports",
]);

let renderScheduled = false;
let booted = false;

function goToMenuPage() {
  const menuUrl = new URL("./menu.html", window.location.href).toString();
  try {
    window.location.assign(menuUrl);
  } catch {
    window.location.href = menuUrl;
  }
}

function normalizeChatId(rawId) {
  if (rawId === undefined || rawId === null || rawId === "") return null;
  const num = Number(rawId);
  return Number.isFinite(num) && num !== 0 ? num : null;
}

function syncAlpineStore() {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.store !== "function") return;

  const state = store.getState();
  const snapshot = {
    ready: booted,
    route: state.route || null,
    chatId: normalizeChatId(state.chatId),
    gameId: state.gameId ?? null,
    matchId: state.matchId ?? null,
    user: state.user || null,
  };

  const appStore = ensureAlpineStore("app", {
    ...snapshot,
    setRoute(nextRoute) {
      if (!nextRoute) return;
      if (nextRoute === "menu") {
        goToMenuPage();
        return;
      }
      if (VALID_ROUTES.has(nextRoute)) {
        store.setState({ route: nextRoute });
        if (window.location.hash !== `#/${nextRoute}`) {
          window.location.hash = `#/${nextRoute}`;
        }
      }
    },
    setChatId(nextChatId, { resetContext = true } = {}) {
      const validId = normalizeChatId(nextChatId);
      const prevId = normalizeChatId(store.getState().chatId);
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
      if (resetContext && prevId !== validId) {
        patch.gameId = null;
        patch.matchId = null;
      }
      store.setState(patch);
    },
    goMenu() {
      goToMenuPage();
    },
  });

  if (appStore) {
    Object.assign(appStore, snapshot);
  }
}

function renderReportsViewIfNeeded() {
  const currentRoute = store.getState().route;
  if (currentRoute !== "reports") return;

  const appEl = document.getElementById("app");
  if (!appEl) return;

  appEl.innerHTML = renderReportsTemplate();

  const alpine = window.Alpine;
  if (alpine && typeof alpine.initTree === "function") {
    alpine.initTree(appEl);
  }
}

function runRenderRoute() {
  syncAlpineStore();

  if (renderScheduled) return;
  renderScheduled = true;

  Promise.resolve()
    .then(() => {
      renderScheduled = false;
      const result = renderRoute();
      renderReportsViewIfNeeded();
      return result;
    })
    .then(() => {
      syncAlpineStore();
    })
    .catch((err) => {
      renderScheduled = false;
      console.error("[MiniApp renderRoute failed]", err);
    });
}

function syncStoredGroupId() {
  const currentChatId = normalizeChatId(store.getState().chatId);
  if (currentChatId !== null) {
    return false;
  }

  try {
    const saved = localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY);
    const validId = normalizeChatId(saved);
    if (validId !== null) {
      store.setState({ chatId: validId });
      return true;
    }
  } catch {
    // игнорируем ошибки доступа к localStorage
  }
  return false;
}

function syncRouteFromHash() {
  const match = (window.location.hash || "").match(/^#\/([a-zA-Z0-9_-]+)/);
  const candidate = match?.[1];

  if (!candidate) {
    syncAlpineStore();
    return false;
  }

  if (candidate === "menu") {
    goToMenuPage();
    return true;
  }

  if (VALID_ROUTES.has(candidate) && store.getState().route !== candidate) {
    store.setState({ route: candidate });
    return true;
  }

  syncAlpineStore();
  return false;
}

function syncTelegramUser() {
  if (typeof store.refreshTelegramUser === "function") {
    return Boolean(store.refreshTelegramUser());
  }

  const tgUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (!tgUser?.id) return false;

  const currentUser = store.getState().user;
  const nextUsername = tgUser.username || null;
  const nextFirstName = tgUser.first_name || "User";

  if (
    !currentUser ||
    Number(currentUser.id) !== Number(tgUser.id) ||
    currentUser.username !== nextUsername ||
    currentUser.first_name !== nextFirstName
  ) {
    store.setState({
      user: {
        id: Number(tgUser.id),
        username: nextUsername,
        first_name: nextFirstName,
        is_superuser: Boolean(currentUser?.is_superuser),
        role: currentUser?.role || "player",
      },
    });
    return true;
  }
  return false;
}

function bindTelegramBackButton(tg) {
  const backButton = tg?.BackButton;
  if (!backButton || backButton.__menuBound) return;

  backButton.__menuBound = true;
  backButton.show?.();
  backButton.onClick?.(() => {
    goToMenuPage();
  });
}

function boot() {
  if (booted) return;
  booted = true;

  const tg = window.Telegram?.WebApp;
  tg?.ready?.();
  tg?.expand?.();
  bindTelegramBackButton(tg);

  syncStoredGroupId();
  syncRouteFromHash();
  syncTelegramUser();
  syncAlpineStore();
  startAlpineOnce();

  store.subscribe(runRenderRoute);
  runRenderRoute();
}

document.addEventListener("alpine:init", () => {
  syncAlpineStore();
});

if (document.readyState === "loading") {
  window.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}

window.addEventListener("hashchange", syncRouteFromHash);