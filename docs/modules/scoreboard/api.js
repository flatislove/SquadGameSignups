import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";

function normalizeId(rawId) {
  if (rawId === undefined || rawId === null || rawId === "") {
    return null;
  }
  const num = Number(rawId);
  return Number.isFinite(num) && num !== 0 ? num : rawId;
}

function resolveStoreValue(explicitValue, storeKey) {
  if (explicitValue !== undefined) {
    return normalizeId(explicitValue);
  }

  const alpineVal = window.Alpine?.store?.("app")?.[storeKey];
  if (alpineVal !== undefined && alpineVal !== null && alpineVal !== "") {
    return normalizeId(alpineVal);
  }

  const stateVal = store?.getState?.()?.[storeKey];
  if (stateVal !== undefined && stateVal !== null && stateVal !== "") {
    return normalizeId(stateVal);
  }

  return null;
}

export const scoreboardApi = {
  listDevices(activeGameId = undefined) {
    const resolvedGameId = resolveStoreValue(activeGameId, "gameId");
    return apiRequest("/api/scoreboard/devices", {
      query: { active_game_id: resolvedGameId },
    });
  },
  bindGame(scoreboardId, gameId = undefined) {
    const resolvedGameId = resolveStoreValue(gameId, "gameId");
    return apiRequest("/api/scoreboard/bind", {
      method: "POST",
      body: {
        scoreboard_id: normalizeId(scoreboardId),
        game_id: resolvedGameId,
      },
    });
  },
  unbindGame(scoreboardId) {
    return apiRequest("/api/scoreboard/unbind", {
      method: "POST",
      body: { scoreboard_id: normalizeId(scoreboardId) },
    });
  },
  getState({ gameId = undefined, scoreboardId = undefined } = {}) {
    const resolvedGameId = resolveStoreValue(gameId, "gameId");
    const resolvedScoreboardId = resolveStoreValue(scoreboardId, "scoreboardId");
    return apiRequest("/api/scoreboard/state", {
      query: {
        game_id: resolvedGameId,
        scoreboard_id: resolvedScoreboardId,
      },
    });
  },
  syncDevice(scoreboardId, payload = {}) {
    const resolvedScoreboardId = normalizeId(scoreboardId);
    return apiRequest(`/api/scoreboard/devices/${resolvedScoreboardId}/sync`, {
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