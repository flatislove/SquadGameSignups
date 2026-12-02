import { store } from "./store.js";
import { renderLayout } from "../shared/ui/layout.js";
import { renderGroupsView } from "../modules/groups/view.js";
import { renderPlayersView } from "../modules/players/view.js";
import { renderGamesView } from "../modules/games/view.js";
import { renderMatchesView } from "../modules/matches/view.js";
import { renderScoreboardView } from "../modules/scoreboard/view.js";
import { renderPaymentsView } from "../modules/payments/view.js";

const ROUTES = {
  groups: renderGroupsView,
  players: renderPlayersView,
  games: renderGamesView,
  matches: renderMatchesView,
  scoreboard: renderScoreboardView,
  payments: renderPaymentsView,
};

export async function renderRoute() {
  const root = document.getElementById("app");
  if (!root) return;

  const { route } = store.getState();
  const viewFn = ROUTES[route] || renderGamesView;

  root.innerHTML = renderLayout(store.getState());
  const contentEl = document.getElementById("route-content");
  if (!contentEl) return;

  try {
    await viewFn(contentEl);
  } catch (err) {
    store.setError(err?.message || "Ошибка загрузки раздела");
    root.innerHTML = renderLayout(store.getState());
  }
}