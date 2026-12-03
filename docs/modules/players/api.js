import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

function normalizeChatId(rawId) {
  if (rawId === undefined || rawId === null || rawId === "") {
    return null;
  }
  const num = Number(rawId);
  return Number.isFinite(num) && num !== 0 ? num : rawId;
}

function getStoredChatId() {
  try {
    return localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY);
  } catch {
    return null;
  }
}

function resolveChatId(chatId) {
  if (chatId !== undefined) {
    return normalizeChatId(chatId);
  }

  const alpineChatId = window.Alpine?.store?.("app")?.chatId;
  if (alpineChatId !== undefined && alpineChatId !== null && alpineChatId !== "") {
    return normalizeChatId(alpineChatId);
  }

  const storeChatId = store?.getState?.()?.chatId;
  if (storeChatId !== undefined && storeChatId !== null && storeChatId !== "") {
    return normalizeChatId(storeChatId);
  }

  return normalizeChatId(getStoredChatId());
}

export const playersApi = {
  listPlayers(chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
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
    const resolvedChatId = resolveChatId(chatId);
    return apiRequest("/api/players/ratings", { query: { chat_id: resolvedChatId } });
  },
};

if (typeof window !== "undefined") {
  window.VbApi = window.VbApi || {};
  window.VbApi.players = playersApi;
  window.playersApi = playersApi;
}