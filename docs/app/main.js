import { store } from "./store.js";
import { renderRoute } from "./router.js";

const VALID_ROUTES = new Set(["games", "matches", "players", "groups", "scoreboard", "payments"]);

function showFatalError(text) {
  try {
    let box = document.getElementById("tg-fatal-error");
    if (!box) {
      box = document.createElement("pre");
      box.id = "tg-fatal-error";
      box.style.cssText =
        "position:fixed;left:8px;right:8px;top:8px;max-height:55vh;z-index:10000;background:#1e1e1e;color:#ff8a80;border:1px solid #ff5252;padding:10px;border-radius:8px;font:12px/1.4 monospace;white-space:pre-wrap;overflow:auto;";
      (document.body || document.documentElement).appendChild(box);
    }
    box.textContent = text;
  } catch {
    // ignore DOM errors during early boot
  }
}

window.addEventListener("error", (event) => {
  const details = event?.error?.stack || `${event.message || "Unknown error"} (${event.filename || ""}:${event.lineno || ""})`;
  showFatalError(`JS Error:\n${details}`);
});

window.addEventListener("unhandledrejection", (event) => {
  const reason = event?.reason?.stack || event?.reason?.message || String(event?.reason || "Unhandled rejection");
  showFatalError(`Promise Rejection:\n${reason}`);
});

function syncRouteFromHash() {
  const match = (window.location.hash || "").match(/^#\/([a-zA-Z0-9_-]+)/);
  const candidate = match?.[1];
  if (candidate && VALID_ROUTES.has(candidate) && store.getState().route !== candidate) {
    store.setState({ route: candidate });
    return true;
  }
  return false;
}

function extractUserFromUrlParams() {
  try {
    const sources = [window.location.search, window.location.hash];
    for (const rawSource of sources) {
      if (!rawSource) continue;
      const cleaned = rawSource.replace(/^[?#]/, "").replace(/^\/[a-zA-Z0-9_-]+\??/, "");
      const params = new URLSearchParams(cleaned);
      const tgWebAppData = params.get("tgWebAppData");
      if (!tgWebAppData) continue;

      const inner = new URLSearchParams(tgWebAppData);
      const rawUser = inner.get("user");
      if (!rawUser) continue;

      const parsed = JSON.parse(rawUser);
      if (parsed && Number(parsed.id) > 0) {
        return {
          id: Number(parsed.id),
          username: parsed.username || null,
          first_name: parsed.first_name || "User",
          is_superuser: false,
          role: "player",
        };
      }
    }
  } catch {
    // ignore malformed URL params
  }
  return null;
}

function syncTelegramUser() {
  if (typeof store.refreshTelegramUser === "function" && store.refreshTelegramUser()) {
    return true;
  }

  const tgUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (tgUser?.id) {
    const currentUser = store.getState().user;
    if (!currentUser || Number(currentUser.id) !== Number(tgUser.id)) {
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
  }

  const urlUser = extractUserFromUrlParams();
  if (urlUser) {
    const currentUser = store.getState().user;
    if (!currentUser || Number(currentUser.id) !== urlUser.id) {
      store.setState({ user: urlUser });
      return true;
    }
  }

  return false;
}

function renderAuthDebugBanner() {
  if (!document.body) return;

  const existing = document.getElementById("tg-auth-debug-banner");
  const user = store.getState().user;

  if (user && Number(user.id) > 0) {
    existing?.remove();
    return;
  }

  const tg = window.Telegram?.WebApp;
  const info = {
    hasTg: Boolean(tg),
    initDataLen: tg?.initData ? tg.initData.length : 0,
    unsafeId: tg?.initDataUnsafe?.user?.id ?? null,
    storeId: user?.id ?? 0,
  };

  const banner = existing || document.createElement("div");
  banner.id = "tg-auth-debug-banner";
  banner.style.cssText =
    "position:fixed;left:8px;right:8px;bottom:8px;z-index:9999;background:#2b1616;color:#ffd6d6;border:1px solid #ff6b6b;padding:8px 10px;border-radius:8px;font:12px/1.4 monospace;";
  banner.textContent =
    `TG debug -> hasTg:${info.hasTg} initDataLen:${info.initDataLen} unsafeId:${info.unsafeId} storeId:${info.storeId}`;

  if (!existing) {
    document.body.appendChild(banner);
  }
}

function handleRender() {
  try {
    renderRoute();
  } catch (err) {
    showFatalError(`Render Error:\n${err?.stack || err?.message || String(err)}`);
  }
  renderAuthDebugBanner();
}

function boot() {
  const tg = window.Telegram?.WebApp;
  tg?.ready?.();
  tg?.expand?.();

  const routeChanged = syncRouteFromHash();
  const userChanged = syncTelegramUser();

  store.subscribe(handleRender);
  if (!routeChanged && !userChanged) {
    handleRender();
  }
}

if (document.readyState === "loading") {
  window.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}

window.addEventListener("hashchange", syncRouteFromHash);