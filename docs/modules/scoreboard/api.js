import { apiRequest } from "../../shared/api/client.js";

export const scoreboardApi = {
  listDevices(activeGameId = null) {
    return apiRequest("/api/scoreboard/devices", {
      query: { active_game_id: activeGameId },
    });
  },
  bindGame(scoreboardId, gameId) {
    return apiRequest("/api/scoreboard/bind", {
      method: "POST",
      body: { scoreboard_id: scoreboardId, game_id: gameId },
    });
  },
  unbindGame(scoreboardId) {
    return apiRequest("/api/scoreboard/unbind", {
      method: "POST",
      body: { scoreboard_id: scoreboardId },
    });
  },
  getState({ gameId = null, scoreboardId = null } = {}) {
    return apiRequest("/api/scoreboard/state", {
      query: { game_id: gameId, scoreboard_id: scoreboardId },
    });
  },
  syncDevice(scoreboardId, payload = {}) {
    return apiRequest(`/api/scoreboard/devices/${scoreboardId}/sync`, {
      method: "POST",
      body: payload,
    });
  },
};