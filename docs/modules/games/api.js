import { apiRequest } from "../../shared/api/client.js";

function normalizeChatId(chatId) {
  if (chatId !== undefined && chatId !== null && chatId !== "") {
    return chatId;
  }
  const alpineChatId = window.Alpine?.store?.("app")?.chatId;
  return alpineChatId !== undefined && alpineChatId !== null && alpineChatId !== ""
    ? alpineChatId
    : null;
}

export const gamesApi = {
  listGames(chatId = undefined) {
    const resolvedChatId = chatId === undefined ? normalizeChatId() : chatId;
    return apiRequest("/api/games", { query: { chat_id: resolvedChatId } });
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

if (typeof window !== "undefined") {
  window.VbApi = window.VbApi || {};
  window.VbApi.games = gamesApi;
  window.gamesApi = gamesApi;
}