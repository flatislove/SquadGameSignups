import { apiRequest } from "../../shared/api/client.js";

export const matchesApi = {
  getState(gameId) {
    return apiRequest(`/api/matches/${gameId}/state`);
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
    return apiRequest(`/api/matches/${matchId}`, { method: "PATCH", body: payload });
  },
  updateScore(matchId, payload) {
    return apiRequest(`/api/matches/${matchId}/score`, { method: "PATCH", body: payload });
  },
  recalculateRatings(gameId, payload = {}) {
    return apiRequest(`/api/matches/${gameId}/ratings/recalculate`, {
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
  undoLastAction(gameId, matchId = null) {
    return apiRequest("/api/matches/logs/undo", {
      method: "POST",
      query: { game_id: gameId, match_id: matchId },
    });
  },
};