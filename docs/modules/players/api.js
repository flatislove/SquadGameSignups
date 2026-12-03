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
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage?.getItem(ACTIVE_GROUP_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function resolveChatId(chatId) {
  if (chatId !== undefined) {
    return normalizeChatId(chatId);
  }

  const alpineChatId =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.chatId : undefined;
  if (alpineChatId !== undefined && alpineChatId !== null && alpineChatId !== "") {
    return normalizeChatId(alpineChatId);
  }

  const storeChatId = store?.getState?.()?.chatId;
  if (storeChatId !== undefined && storeChatId !== null && storeChatId !== "") {
    return normalizeChatId(storeChatId);
  }

  return normalizeChatId(getStoredChatId());
}

function isMethodNotAllowedError(err) {
  const msg = String(err?.message || "").toLowerCase();
  return msg.includes("405") || msg.includes("method not allowed");
}

async function requestWith405Fallback(candidates = []) {
  let lastError = null;
  for (let i = 0; i < candidates.length; i += 1) {
    const req = candidates[i];
    try {
      return await apiRequest(req.path, req.options);
    } catch (err) {
      lastError = err;
      const hasNext = i < candidates.length - 1;
      if (!hasNext || !isMethodNotAllowedError(err)) {
        throw err;
      }
    }
  }
  throw lastError || new Error("Ошибка запроса");
}

export const playersApi = {
  listPlayers(chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    return apiRequest("/api/players", {
      query: resolvedChatId !== null ? { chat_id: resolvedChatId } : undefined,
    });
  },
  createPlayer(payload) {
    const resolvedChatId = resolveChatId(payload?.chat_id);
    const body =
      payload && typeof payload === "object"
        ? {
            ...payload,
            ...(resolvedChatId !== null && payload.chat_id === undefined
              ? { chat_id: resolvedChatId }
              : {}),
          }
        : payload;
    return apiRequest("/api/players", { method: "POST", body });
  },
  updatePlayer(playerId, payload) {
    const encodedId = encodeURIComponent(String(playerId));
    return apiRequest(`/api/players/${encodedId}`, { method: "PATCH", body: payload });
  },
  deletePlayer(playerId, chatId = undefined) {
    const encodedId = encodeURIComponent(String(playerId));
    const resolvedChatId = resolveChatId(chatId);
    const query = resolvedChatId !== null ? { chat_id: resolvedChatId } : undefined;
    const groupPlayerPath =
      resolvedChatId !== null
        ? `/api/groups/${encodeURIComponent(String(resolvedChatId))}/players/${encodedId}`
        : null;

    return requestWith405Fallback([
      {
        path: `/api/players/${encodedId}`,
        options: { method: "DELETE", query },
      },
      {
        path: `/api/groups/players/${encodedId}`,
        options: { method: "DELETE", query },
      },
      ...(groupPlayerPath
        ? [{ path: groupPlayerPath, options: { method: "DELETE" } }]
        : []),
    ]);
  },
  listRatings(chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    return apiRequest("/api/players/ratings", {
      query: resolvedChatId !== null ? { chat_id: resolvedChatId } : undefined,
    });
  },
};

if (typeof window !== "undefined") {
  window.VbApi = window.VbApi || {};
  window.VbApi.players = playersApi;
  window.playersApi = playersApi;
}