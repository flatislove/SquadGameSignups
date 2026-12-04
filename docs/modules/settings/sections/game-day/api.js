import { apiRequest } from "../../../../shared/api/client.js";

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

function buildChatQuery(chatId = undefined) {
  const resolvedChatId = resolveChatId(chatId);
  return resolvedChatId !== null ? { chat_id: resolvedChatId } : undefined;
}

export const gamesApi = {
  listGames(chatId = undefined) {
    return apiRequest("/api/games", { query: { chat_id: resolveChatId(chatId) } });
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
    return apiRequest(`/api/games/${encodeURIComponent(String(gameId))}`, {
      method: "DELETE",
      query: buildChatQuery(chatId),
    });
  },
  getMatchState(gameDayId, chatId = undefined) {
    return apiRequest(`/api/matches/${encodeURIComponent(String(gameDayId))}/state`, {
      method: "GET",
      query: buildChatQuery(chatId),
    });
  },
  listSubGames(gameDayId, chatId = undefined) {
    return apiRequest(`/api/games/${encodeURIComponent(String(gameDayId))}/matches`, {
      method: "GET",
      query: buildChatQuery(chatId),
    });
  },
  createSubGame(gameDayId, payload = {}, chatId = undefined) {
    return apiRequest(`/api/games/${encodeURIComponent(String(gameDayId))}/matches`, {
      method: "POST",
      query: buildChatQuery(chatId),
      body: payload,
    });
  },
  updateSubGame(gameDayId, subGameId, payload = {}, chatId = undefined) {
    return apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}`,
      {
        method: "PATCH",
        query: buildChatQuery(chatId),
        body: payload,
      }
    );
  },
  deleteSubGame(gameDayId, subGameId, chatId = undefined) {
    return apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}`,
      {
        method: "DELETE",
        query: buildChatQuery(chatId),
      }
    );
  },
  listMatchActivities(gameDayId, subGameId, chatId = undefined) {
    return apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}/activities`,
      {
        method: "GET",
        query: buildChatQuery(chatId),
      }
    );
  },
  createMatchActivity(gameDayId, subGameId, payload = {}, chatId = undefined) {
    return apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}/activities`,
      {
        method: "POST",
        query: buildChatQuery(chatId),
        body: payload,
      }
    );
  },
  updateMatchActivity(gameDayId, subGameId, activityId, payload = {}, chatId = undefined) {
    return apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}/activities/${encodeURIComponent(String(activityId))}`,
      {
        method: "PATCH",
        query: buildChatQuery(chatId),
        body: payload,
      }
    );
  },
  deleteMatchActivity(gameDayId, subGameId, activityId, chatId = undefined) {
    return apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}/activities/${encodeURIComponent(String(activityId))}`,
      {
        method: "DELETE",
        query: buildChatQuery(chatId),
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