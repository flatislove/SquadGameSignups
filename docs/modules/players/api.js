import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";

function resolveChatId(chatId) {
  if (chatId !== undefined && chatId !== null && chatId !== "") {
    return chatId;
  }
  const alpineChatId = window.Alpine?.store?.("app")?.chatId;
  if (alpineChatId !== undefined && alpineChatId !== null && alpineChatId !== "") {
    return alpineChatId;
  }
  const stateChatId = store?.getState?.()?.chatId;
  return stateChatId !== undefined && stateChatId !== null && stateChatId !== ""
    ? stateChatId
    : null;
}

export const playersApi = {
  listPlayers(chatId = undefined) {
    const resolvedChatId = chatId === undefined ? resolveChatId() : chatId;
    return apiRequest("/api/players", { query: { chat_id: resolvedChatId } });
  },
  createPlayer(payload) {
    return apiRequest("/api/players", { method: "POST", body: payload });
  },
  updatePlayer(playerId, payload) {
    return apiRequest(`/api/players/${playerId}`, { method: "PATCH", body: payload });
  },
  deletePlayer(playerId) {
    return apiRequest(`/api/players/${playerId}`, { method: "DELETE" });
  },
  listRatings(chatId = undefined) {
    const resolvedChatId = chatId === undefined ? resolveChatId() : chatId;
    return apiRequest("/api/players/ratings", { query: { chat_id: resolvedChatId } });
  },
};

if (typeof window !== "undefined") {
  window.VbApi = window.VbApi || {};
  window.VbApi.players = playersApi;
  window.playersApi = playersApi;
}