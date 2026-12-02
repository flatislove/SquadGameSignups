import { apiRequest } from "../../shared/api/client.js";

export const gamesApi = {
  listGames(chatId = null) {
    return apiRequest("/api/games", { query: { chat_id: chatId } });
  },
  getGame(gameId) {
    return apiRequest(`/api/games/${gameId}`);
  },
  createGame(payload) {
    return apiRequest("/api/games", { method: "POST", body: payload });
  },
  updateGame(gameId, payload) {
    return apiRequest(`/api/games/${gameId}`, { method: "PATCH", body: payload });
  },
  listSignups(gameId) {
    return apiRequest(`/api/games/${gameId}/signups`);
  },
  upsertSignup(payload) {
    return apiRequest("/api/games/signups", { method: "POST", body: payload });
  },
  publishAnnouncement(gameId, payload = {}) {
    return apiRequest(`/api/games/${gameId}/announce`, { method: "POST", body: payload });
  },
  balanceTeams(gameId, payload = {}) {
    return apiRequest(`/api/games/${gameId}/teams/balance`, { method: "POST", body: payload });
  },
};