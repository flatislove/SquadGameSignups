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
  return Number.isFinite(num) && num !== 0 ? num : candidate;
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