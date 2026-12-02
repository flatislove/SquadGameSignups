import { apiRequest } from "../../shared/api/client.js";

export const playersApi = {
  listPlayers(chatId = null) {
    return apiRequest("/api/players", { query: { chat_id: chatId } });
  },
  createPlayer(payload) {
    return apiRequest("/api/players", { method: "POST", body: payload });
  },
  listRatings(chatId) {
    return apiRequest("/api/players/ratings", { query: { chat_id: chatId } });
  },
};