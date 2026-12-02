import { store } from "./store.js";
import { renderRoute } from "./router.js";

const VALID_ROUTES = new Set(["games", "matches", "players", "groups", "scoreboard", "payments"]);

function syncRouteFromHash() {
  const hash = window.location.hash || "";
  const match = hash.match(/^#\/([a-zA-Z0-9_-]+)/);
  const candidate = match?.[1];
  if (candidate && VALID_ROUTES.has(candidate) && store.getState().route !== candidate) {
    store.setState({ route: candidate });
  }
}

function syncTelegramUser() {
  const tgUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (!tgUser?.id) return;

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
  }
}

function loadTelegramWebAppScript() {
  if (window.Telegram?.WebApp || document.querySelector('script[data-tg-webapp]')) {
    syncTelegramUser();
    window.Telegram?.WebApp?.ready?.();
    return;
  }

  const script = document.createElement("script");
  script.src = "https://telegram.org/js/telegram-web-app.js";
  script.async = true;
  script.dataset.tgWebapp = "1";
  script.onload = () => {
    syncTelegramUser();
    window.Telegram?.WebApp?.ready?.();
  };
  document.head.appendChild(script);
}

window.addEventListener("DOMContentLoaded", () => {
  syncRouteFromHash();
  loadTelegramWebAppScript();
  store.subscribe(renderRoute);
  renderRoute();
});

window.addEventListener("hashchange", () => {
  syncRouteFromHash();
});