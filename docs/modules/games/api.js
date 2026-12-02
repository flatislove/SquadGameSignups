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
  listSignups(gameId) {
    return apiRequest(`/api/games/${gameId}/signups`);
  },
  upsertSignup(payload) {
    return apiRequest("/api/games/signups", { method: "POST", body: payload });
  },
};