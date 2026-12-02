import { store } from "./store.js";
import { renderRoute } from "./router.js";

const VALID_ROUTES = new Set([
  "menu",
  "games",
  "matches",
  "players",
  "groups",
  "scoreboard",
  "payments",
]);

let renderScheduled = false;

function runRenderRoute() {
  if (renderScheduled) return;
  renderScheduled = true;

  Promise.resolve()
    .then(() => {
      renderScheduled = false;
      return renderRoute();
    })
    .catch((err) => {
      renderScheduled = false;
      console.error("[MiniApp renderRoute failed]", err);
    });
}

function syncRouteFromHash() {
  const match = (window.location.hash || "").match(/^#\/([a-zA-Z0-9_-]+)/);
  const candidate = match?.[1];
  if (candidate && VALID_ROUTES.has(candidate) && store.getState().route !== candidate) {
    store.setState({ route: candidate });
    return true;
  }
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

function boot() {
  const tg = window.Telegram?.WebApp;
  tg?.ready?.();
  tg?.expand?.();

  store.subscribe(runRenderRoute);
  syncRouteFromHash();
  syncTelegramUser();
  runRenderRoute();
}

if (document.readyState === "loading") {
  window.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}

window.addEventListener("hashchange", syncRouteFromHash);