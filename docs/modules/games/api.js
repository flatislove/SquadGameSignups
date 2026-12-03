import { apiRequest } from "../../shared/api/client.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

function resolveChatId(chatId) {
  const candidate =
    chatId !== undefined
      ? chatId
      : window.Alpine?.store?.("app")?.chatId ?? getStoredChatId();

  if (candidate === undefined || candidate === null || candidate === "") {
    return null;
  }

  const num = Number(candidate);
  return Number.isFinite(num) && num !== 0 ? Math.trunc(num) : candidate;
}

function getStoredChatId() {
  try {
    return localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY);
  } catch {
    return null;
  }
}

export const gamesApi = {
  listGames(chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    return apiRequest("/api/games", { query: { chat_id: resolvedChatId } });
  },
  getGame(gameId) {
    return apiRequest(`/api/games/${encodeURIComponent(String(gameId))}`);
  },
  createGame(payload) {
    return apiRequest("/api/games", { method: "POST", body: payload });
  },
  updateGame(gameId, payload) {
    return apiRequest(`/api/games/${encodeURIComponent(String(gameId))}`, {
      method: "PATCH",
      body: payload,
    });
  },
  deleteGame(gameId, chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    return apiRequest(`/api/games/${encodeURIComponent(String(gameId))}`, {
      method: "DELETE",
      query: resolvedChatId !== null ? { chat_id: resolvedChatId } : undefined,
    });
  },
  listSubGames(gameDayId, chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    return apiRequest(`/api/games/${encodeURIComponent(String(gameDayId))}/matches`, {
      method: "GET",
      query: resolvedChatId !== null ? { chat_id: resolvedChatId } : undefined,
    });
  },
  createSubGame(gameDayId, payload = {}, chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    return apiRequest(`/api/games/${encodeURIComponent(String(gameDayId))}/matches`, {
      method: "POST",
      query: resolvedChatId !== null ? { chat_id: resolvedChatId } : undefined,
      body: payload,
    });
  },
  updateSubGame(gameDayId, subGameId, payload = {}, chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    return apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}`,
      {
        method: "PATCH",
        query: resolvedChatId !== null ? { chat_id: resolvedChatId } : undefined,
        body: payload,
      }
    );
  },
  deleteSubGame(gameDayId, subGameId, chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    return apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}`,
      {
        method: "DELETE",
        query: resolvedChatId !== null ? { chat_id: resolvedChatId } : undefined,
      }
    );
  },
  listMatchActivities(gameDayId, subGameId, chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    return apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}/activities`,
      {
        method: "GET",
        query: resolvedChatId !== null ? { chat_id: resolvedChatId } : undefined,
      }
    );
  },
  createMatchActivity(gameDayId, subGameId, payload = {}, chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    return apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}/activities`,
      {
        method: "POST",
        query: resolvedChatId !== null ? { chat_id: resolvedChatId } : undefined,
        body: payload,
      }
    );
  },
  updateMatchActivity(gameDayId, subGameId, activityId, payload = {}, chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    return apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}/activities/${encodeURIComponent(String(activityId))}`,
      {
        method: "PATCH",
        query: resolvedChatId !== null ? { chat_id: resolvedChatId } : undefined,
        body: payload,
      }
    );
  },
  deleteMatchActivity(gameDayId, subGameId, activityId, chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    return apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}/activities/${encodeURIComponent(String(activityId))}`,
      {
        method: "DELETE",
        query: resolvedChatId !== null ? { chat_id: resolvedChatId } : undefined,
      }
    );
  },
  listSignups(gameId) {
    return apiRequest(`/api/games/${encodeURIComponent(String(gameId))}/signups`);
  },
  upsertSignup(payload) {
    return apiRequest("/api/games/signups", { method: "POST", body: payload });
  },
  publishAnnouncement(gameId, payload = {}) {
    return apiRequest(`/api/games/${encodeURIComponent(String(gameId))}/announce`, {
      method: "POST",
      body: payload,
    });
  },
  balanceTeams(gameId, payload = {}) {
    return apiRequest(`/api/games/${encodeURIComponent(String(gameId))}/teams/balance`, {
      method: "POST",
      body: payload,
    });
  },
};

if (typeof window !== "undefined") {
  window.VbApi = window.VbApi || {};
  window.VbApi.games = gamesApi;
  window.gamesApi = gamesApi;
}