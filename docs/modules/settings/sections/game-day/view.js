import { store } from "../../../../app/store.js";
import { gamesApi } from "./api.js";
import { canEditGame, canManageGroup, isAuthenticated } from "../../../../shared/lib/permissions.js";
import { registerGamesComponent } from "./controller.js";
import {
  renderGamesLoadingTemplate,
  renderGamesErrorTemplate,
  renderGamesContentTemplate,
} from "./template.js";

export async function renderGamesView(container) {
  const targetContainer = container || document.getElementById("route-content");
  if (!targetContainer) return;

  const state = store.getState();
  const { chatId, user } = state;

  targetContainer.innerHTML = renderGamesLoadingTemplate();

  let games = [];
  let loadError = "";

  try {
    const data = await gamesApi.listGames(chatId);
    games = Array.isArray(data?.games) ? data.games : [];
  } catch (err) {
    loadError = err?.message || "ошибка сети";
  }

  const enrichedGames = games.map((g) => ({
    ...g,
    _canEdit: canEditGame(user, g),
  }));

  registerGamesComponent({
    chatId,
    canManage: canManageGroup(user),
    canSignupBase: isAuthenticated(user),
    loading: false,
    errorMessage: loadError,
    games: enrichedGames,
  });

  if (loadError) {
    targetContainer.innerHTML = renderGamesErrorTemplate(loadError);
    return;
  }

  targetContainer.innerHTML = renderGamesContentTemplate();
}