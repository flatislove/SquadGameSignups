import { store } from "./store.js";
import { renderRoute } from "./router.js";
import { ensureAlpineStore, startAlpineOnce } from "./alpine.js";
import { renderReportsTemplate } from "../modules/reports/reports.js";
import { registerLiveGameAlpineData } from "../modules/live-game/controller.js";

registerLiveGameAlpineData();

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

const VALID_ROUTES = new Set([
  "settings",
  "games",
  "live-game",
  "signups",
  "signup-game",
  "matches",
  "players",
  "groups",
  "scoreboard",
  "payments",
  "reports",
]);

let renderScheduled = false;
let pendingForceRender = false;
let booted = false;
let lastObservedRoute = null;
let lastObservedChatId = null;

function goToMenuPage() {
  const menuUrl = new URL("./menu.html", window.location.href).toString();
  if (window.location.href === menuUrl) return;
  try {
    window.location.assign(menuUrl);
  } catch {
    window.location.href = menuUrl;
  }
}

function normalizeChatId(rawId) {
  if (rawId === undefined || rawId === null || rawId === "") return null;
  const num = Number(rawId);
  return Number.isFinite(num) && num !== 0 ? Math.trunc(num) : null;
}

function destroyAlpineTree(el) {
  const alpine = window.Alpine;
  if (!el || !alpine || typeof alpine.destroyTree !== "function") return;
  try {
    alpine.destroyTree(el);
  } catch {
  }
}

function syncAlpineStore() {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.store !== "function") return;

  const state = store.getState() || {};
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
        if (store.getState().route !== nextRoute) {
          store.setState({ route: nextRoute });
        }
        const targetHash = `#/${nextRoute}`;
        if (window.location.hash !== targetHash) {
          window.location.hash = targetHash;
        }
      }
    },
    setChatId(nextChatId, { resetContext = true } = {}) {
      const validId = normalizeChatId(nextChatId);
      const prevId = normalizeChatId(store.getState().chatId);
      try {
        const prevSaved = normalizeChatId(localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY));
        if (validId !== null && prevSaved !== validId) {
          localStorage.setItem(ACTIVE_GROUP_STORAGE_KEY, String(validId));
        } else if (validId === null && prevSaved !== null) {
          localStorage.removeItem(ACTIVE_GROUP_STORAGE_KEY);
        }
      } catch {
        // игнорируем ошибки доступа к localStorage
      }

      if (prevId === validId) return;

      const patch = { chatId: validId };
      if (resetContext) {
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
    Object.keys(snapshot).forEach((key) => {
      if (appStore[key] !== snapshot[key]) {
        appStore[key] = snapshot[key];
      }
    });
  }
}

function renderReportsViewIfNeeded() {
  const currentRoute = (store.getState() || {}).route;
  if (currentRoute !== "reports") return;

  const appEl = document.getElementById("app");
  if (!appEl) return;

  if (appEl.dataset.reportsRendered === "1") return;
  appEl.dataset.reportsRendered = "1";
  destroyAlpineTree(appEl);
  appEl.innerHTML = renderReportsTemplate();

  const alpine = window.Alpine;
  if (alpine && typeof alpine.initTree === "function") {
    alpine.initTree(appEl);
  }
}

function runRenderRoute({ force = false } = {}) {
  syncAlpineStore();
  pendingForceRender = pendingForceRender || Boolean(force);

  if (renderScheduled) return;
  renderScheduled = true;

  Promise.resolve()
    .then(async () => {
      const shouldForce = pendingForceRender;
      pendingForceRender = false;
      renderScheduled = false;

      const appEl = document.getElementById("app");
      if (appEl && (store.getState() || {}).route !== "reports") {
        delete appEl.dataset.reportsRendered;
      }
      await renderRoute({ force: shouldForce });
      renderReportsViewIfNeeded();
    })
    .catch((err) => {
      pendingForceRender = false;
      renderScheduled = false;
      console.error("[MiniApp renderRoute failed]", err);
    });
}

function handleStoreUpdate() {
  const state = store.getState() || {};
  const nextRoute = state.route || null;
  const nextChatId = normalizeChatId(state.chatId);

  const routeChanged = nextRoute !== lastObservedRoute;
  const chatChanged = nextChatId !== lastObservedChatId;

  lastObservedRoute = nextRoute;
  lastObservedChatId = nextChatId;

  syncAlpineStore();

  if (routeChanged || chatChanged) {
    runRenderRoute();
  }
}

function syncStoredGroupId() {
  const state = store.getState() || {};
  const currentChatId = normalizeChatId(state.chatId);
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

  const currentRoute = (store.getState() || {}).route;
  if (VALID_ROUTES.has(candidate) && currentRoute !== candidate) {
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

  const currentUser = (store.getState() || {}).user;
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

function handleBackAction() {
  const stepBackEvent = new CustomEvent("shell:step-back", {
    cancelable: true,
    detail: { source: "telegram-back-button" },
  });
  window.dispatchEvent(stepBackEvent);
  if (stepBackEvent.defaultPrevented) {
    return;
  }
  goToMenuPage();
}

function bindTelegramBackButton(tg) {
  const backButton = tg?.BackButton;
  if (!backButton || backButton.__menuBound) return;

  backButton.__menuBound = true;
  backButton.show?.();
  backButton.onClick?.(() => {
    handleBackAction();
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

  const initialState = store.getState() || {};
  lastObservedRoute = initialState.route || null;
  lastObservedChatId = normalizeChatId(initialState.chatId);

  startAlpineOnce();
  syncAlpineStore();

  store.subscribe(handleStoreUpdate);
  runRenderRoute({ force: true });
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