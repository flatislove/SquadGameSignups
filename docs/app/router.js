import { store } from "./store.js";
import { renderLayout, bindLayoutEvents } from "../shared/ui/layout.js";
import { emptyState } from "../shared/ui/components.js";
import { renderSettingsView } from "../modules/settings/view.js";
import { renderGroupsView } from "../modules/groups/view.js";
import { renderPlayersView } from "../modules/players/view.js";
import { renderGamesView } from "../modules/games/view.js";
import { renderSignupsView } from "../modules/signups/view.js";
import { renderSignupGameView } from "../modules/signup-game/view.js";
import { renderMatchesView } from "../modules/matches/view.js";
import { renderLiveGameView } from "../modules/live-game/view.js";
import { renderScoreboardView } from "../modules/scoreboard/view.js";
import { renderPaymentsView } from "../modules/payments/view.js";
import { renderReportsView } from "../modules/reports/reports.js";

const ROUTES = {
  settings: renderSettingsView,
  groups: renderGroupsView,
  players: renderPlayersView,
  games: renderGamesView,
  signups: renderSignupsView,
  "signup-game": renderSignupGameView,
  matches: renderMatchesView,
  "live-game": renderLiveGameView,
  scoreboard: renderScoreboardView,
  payments: renderPaymentsView,
  reports: renderReportsView,
};

let activeRenderToken = 0;
let lastRenderedSignature = null;
let routeNavigateBound = false;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeChatId(rawId) {
  if (rawId === undefined || rawId === null || rawId === "") return null;
  const num = Number(rawId);
  return Number.isFinite(num) && num !== 0 ? Math.trunc(num) : null;
}

function normalizeGameId(rawId) {
  if (rawId === undefined || rawId === null || rawId === "") return null;
  return String(rawId);
}

function syncAlpineRouteContext(routeName, state) {
  const alpine = window.Alpine;
  if (!alpine) return;

  const appStore = typeof alpine.store === "function" ? alpine.store("app") : null;
  if (appStore) {
    if (appStore.route !== routeName) appStore.route = routeName;
    const nextChatId = normalizeChatId(state?.chatId);
    if (normalizeChatId(appStore.chatId) !== nextChatId) appStore.chatId = nextChatId;
    const nextGameId = normalizeGameId(state?.gameId);
    if (normalizeGameId(appStore.gameId) !== nextGameId) appStore.gameId = nextGameId;
    const nextMatchId = state?.matchId ?? null;
    if (appStore.matchId !== nextMatchId) appStore.matchId = nextMatchId;
    if (state?.user) appStore.user = state.user;
  }
}

function destroyAlpineTree(el) {
  const alpine = window.Alpine;
  if (!el || !alpine || typeof alpine.destroyTree !== "function") return;
  try {
    alpine.destroyTree(el);
  } catch {
    // игнорируем ошибки при размонтировании узла
  }
}

function mountAlpineTree(el) {
  const alpine = window.Alpine;
  if (!el || !alpine || typeof alpine.initTree !== "function") return;
  if (el._x_dataStack) return;
  try {
    alpine.initTree(el);
  } catch (err) {
    console.warn("[Alpine initTree skipped]", err);
  }
}

function renderBootstrapFallbackError(message) {
  return `
    <div class="container py-3" style="max-width: 720px;">
      <div class="alert alert-danger border rounded-4 mb-0" role="alert">
        <div class="fw-semibold mb-1">Ошибка загрузки раздела</div>
        <div class="small text-body-secondary">${escapeHtml(message)}</div>
      </div>
    </div>
  `;
}

function bindRouteEvents() {
  if (routeNavigateBound || typeof window === "undefined") return;
  routeNavigateBound = true;

  window.addEventListener("route:navigate", (event) => {
    const detail = event?.detail || {};
    if (!detail.route || !ROUTES[detail.route]) return;

    const patch = { route: detail.route };
    if ("gameId" in detail) patch.gameId = normalizeGameId(detail.gameId);
    if ("chatId" in detail && detail.chatId != null) {
      patch.chatId = normalizeChatId(detail.chatId);
    }
    if ("card" in detail) patch.selectedSignupGame = detail.card ?? null;

    store.setState(patch);
    void renderRoute({ force: true });
  });
}

export async function renderRoute({ force = false } = {}) {
  bindRouteEvents();

  const root = document.getElementById("app");
  if (!root) return;

  const state = store.getState() || {};
  const routeKey = ROUTES[state.route] ? state.route : "games";
  const viewFn = ROUTES[routeKey];
  const normalizedChatId = normalizeChatId(state.chatId);
  const normalizedGameId = normalizeGameId(state.gameId);

  const signature = JSON.stringify({
    route: routeKey,
    chatId: normalizedChatId,
    gameId: normalizedGameId,
    userId: state.user?.id ?? 0,
  });

  if (
    !force &&
    signature === lastRenderedSignature &&
    root.dataset.activeRoute === routeKey &&
    (root.dataset.activeGameId || "") === (normalizedGameId || "")
  ) {
    return;
  }

  lastRenderedSignature = signature;
  const token = ++activeRenderToken;

  syncAlpineRouteContext(routeKey, {
    ...state,
    chatId: normalizedChatId,
    gameId: normalizedGameId,
  });

  destroyAlpineTree(root);
  root.dataset.activeRoute = routeKey;
  root.dataset.activeGameId = normalizedGameId || "";
  root.innerHTML = renderLayout({
    ...state,
    chatId: normalizedChatId,
    gameId: normalizedGameId,
  });
  bindLayoutEvents(root);

  const contentEl = document.getElementById("route-content");
  if (!contentEl) {
    mountAlpineTree(root);
    return;
  }

  try {
    await viewFn(contentEl);
    if (token !== activeRenderToken) return;
    mountAlpineTree(root);
  } catch (err) {
    if (token !== activeRenderToken) return;
    lastRenderedSignature = null;
    const message = err?.message || "Ошибка загрузки раздела";
    const latestState = store.getState() || {};
    const errState = {
      ...latestState,
      chatId: normalizeChatId(latestState.chatId ?? normalizedChatId),
      gameId: normalizeGameId(latestState.gameId ?? normalizedGameId),
      bannerError: message,
      bannerInfo: null,
    };

    syncAlpineRouteContext(routeKey, errState);
    destroyAlpineTree(root);
    root.innerHTML = renderLayout(errState);
    bindLayoutEvents(root);

    const errContentEl = document.getElementById("route-content");
    if (errContentEl) {
      const renderedEmpty = typeof emptyState === "function" ? emptyState(message) : "";
      errContentEl.innerHTML = renderedEmpty || renderBootstrapFallbackError(message);
    }
    mountAlpineTree(root);
  }
}