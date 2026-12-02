import { store } from "./store.js";
import { renderRoute } from "./router.js";

const VALID_ROUTES = new Set(["games", "matches", "players", "groups", "scoreboard", "payments"]);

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
  const tgUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (!tgUser?.id) return false;

  const currentUser = store.getState().user;
  if (!currentUser || currentUser.id === 0) {
    store.setState({
      user: {
        id: Number(tgUser.id),
        username: tgUser.username || null,
        first_name: tgUser.first_name || "User",
        is_superuser: false,
        role: "player",
      },
    });
    return true;
  }
  return false;
}

window.addEventListener("DOMContentLoaded", () => {
  window.Telegram?.WebApp?.ready?.();
  const routeChanged = syncRouteFromHash();
  const userChanged = syncTelegramUser();

  store.subscribe(renderRoute);
  if (!routeChanged && !userChanged) {
    renderRoute();
  }
});

window.addEventListener("hashchange", syncRouteFromHash);