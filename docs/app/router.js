import { store } from "./store.js";
import { renderLayout, bindLayoutEvents } from "../shared/ui/layout.js";
import { emptyState } from "../shared/ui/components.js";
import { renderSettingsView } from "../modules/settings/view.js";
import { renderGroupsView } from "../modules/groups/view.js";
import { renderPlayersView } from "../modules/players/view.js";
import { renderGamesView } from "../modules/games/view.js";
import { renderMatchesView } from "../modules/matches/view.js";
import { renderScoreboardView } from "../modules/scoreboard/view.js";
import { renderPaymentsView } from "../modules/payments/view.js";

const ROUTES = {
  settings: renderSettingsView,
  groups: renderGroupsView,
  players: renderPlayersView,
  games: renderGamesView,
  matches: renderMatchesView,
  scoreboard: renderScoreboardView,
  payments: renderPaymentsView,
};

let activeRenderToken = 0;

export async function renderRoute() {
  const root = document.getElementById("app");
  if (!root) return;

  const token = ++activeRenderToken;
  const state = store.getState();
  const viewFn = ROUTES[state.route] || renderGamesView;

  root.innerHTML = renderLayout(state);
  bindLayoutEvents(root);

  const contentEl = document.getElementById("route-content");
  if (!contentEl) return;

  try {
    await viewFn(contentEl);
  } catch (err) {
    if (token !== activeRenderToken) return;
    const message = err?.message || "Ошибка загрузки раздела";
    const errState = { ...store.getState(), bannerError: message, bannerInfo: null };
    root.innerHTML = renderLayout(errState);
    bindLayoutEvents(root);

    const errContentEl = document.getElementById("route-content");
    if (errContentEl) {
      errContentEl.innerHTML = emptyState(message);
    }
  }
}