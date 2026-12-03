import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";

function resolveGameId(gameId) {
  if (gameId !== undefined && gameId !== null && gameId !== "") {
    return gameId;
  }
  const alpineGameId = window.Alpine?.store?.("app")?.gameId;
  if (alpineGameId !== undefined && alpineGameId !== null && alpineGameId !== "") {
    return alpineGameId;
  }
  const stateGameId = store?.getState?.()?.gameId;
  return stateGameId !== undefined && stateGameId !== null && stateGameId !== ""
    ? stateGameId
    : null;
}

export const scoreboardApi = {
  listDevices(activeGameId = undefined) {
    const resolvedGameId = activeGameId === undefined ? resolveGameId(null) : activeGameId;
    return apiRequest("/api/scoreboard/devices", {
      query: { active_game_id: resolvedGameId },
    });
  },
  bindGame(scoreboardId, gameId = undefined) {
    const resolvedGameId = resolveGameId(gameId);
    return apiRequest("/api/scoreboard/bind", {
      method: "POST",
      body: { scoreboard_id: scoreboardId, game_id: resolvedGameId },
    });
  },
  unbindGame(scoreboardId) {
    return apiRequest("/api/scoreboard/unbind", {
      method: "POST",
      body: { scoreboard_id: scoreboardId },
    });
  },
  getState({ gameId = undefined, scoreboardId = null } = {}) {
    const resolvedGameId = gameId === undefined ? resolveGameId(null) : gameId;
    return apiRequest("/api/scoreboard/state", {
      query: { game_id: resolvedGameId, scoreboard_id: scoreboardId },
    });
  },
  syncDevice(scoreboardId, payload = {}) {
    return apiRequest(`/api/scoreboard/devices/${scoreboardId}/sync`, {
      method: "POST",
      body: payload,
    });
  },
};

if (typeof window !== "undefined") {
  window.VbApi = window.VbApi || {};
  window.VbApi.scoreboard = scoreboardApi;
  window.scoreboardApi = scoreboardApi;
}