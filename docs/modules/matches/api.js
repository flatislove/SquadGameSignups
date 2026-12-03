import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";

function resolveStoreId(value, storeKey) {
  if (value !== undefined && value !== null && value !== "") {
    return value;
  }
  const alpineVal = window.Alpine?.store?.("app")?.[storeKey];
  if (alpineVal !== undefined && alpineVal !== null && alpineVal !== "") {
    return alpineVal;
  }
  const stateVal = store?.getState?.()?.[storeKey];
  return stateVal !== undefined && stateVal !== null && stateVal !== ""
    ? stateVal
    : null;
}

export const matchesApi = {
  getState(gameId = undefined) {
    const resolvedGameId = resolveStoreId(gameId, "gameId");
    return apiRequest(`/api/matches/${resolvedGameId}/state`);
  },
  createTeam(payload) {
    return apiRequest("/api/matches/teams", { method: "POST", body: payload });
  },
  assignLineup(payload) {
    return apiRequest("/api/matches/lineups", { method: "POST", body: payload });
  },
  createMatch(payload) {
    return apiRequest("/api/matches", { method: "POST", body: payload });
  },
  updateMatch(matchId, payload) {
    const resolvedMatchId = resolveStoreId(matchId, "matchId");
    return apiRequest(`/api/matches/${resolvedMatchId}`, { method: "PATCH", body: payload });
  },
  updateScore(matchId, payload) {
    const resolvedMatchId = resolveStoreId(matchId, "matchId");
    return apiRequest(`/api/matches/${resolvedMatchId}/score`, { method: "PATCH", body: payload });
  },
  recalculateRatings(gameId = undefined, payload = {}) {
    const resolvedGameId = resolveStoreId(gameId, "gameId");
    return apiRequest(`/api/matches/${resolvedGameId}/ratings/recalculate`, {
      method: "POST",
      body: payload,
    });
  },
  createSubstitution(payload) {
    return apiRequest("/api/matches/substitutions", { method: "POST", body: payload });
  },
  logAction(payload) {
    return apiRequest("/api/matches/logs", { method: "POST", body: payload });
  },
  undoLastAction(gameId = undefined, matchId = undefined) {
    const resolvedGameId = resolveStoreId(gameId, "gameId");
    const resolvedMatchId = matchId === undefined ? resolveStoreId(null, "matchId") : matchId;
    return apiRequest("/api/matches/logs/undo", {
      method: "POST",
      query: { game_id: resolvedGameId, match_id: resolvedMatchId },
    });
  },
};

if (typeof window !== "undefined") {
  window.VbApi = window.VbApi || {};
  window.VbApi.matches = matchesApi;
  window.matchesApi = matchesApi;
}