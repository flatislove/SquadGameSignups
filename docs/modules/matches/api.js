import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";

function normalizeId(rawId) {
  if (rawId === undefined || rawId === null || rawId === "") {
    return null;
  }
  const num = Number(rawId);
  return Number.isFinite(num) && num !== 0 ? num : rawId;
}

function resolveStoreId(value, storeKey) {
  if (value !== undefined) {
    return normalizeId(value);
  }

  const alpineVal =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.[storeKey] : undefined;
  if (alpineVal !== undefined && alpineVal !== null && alpineVal !== "") {
    return normalizeId(alpineVal);
  }

  const stateVal = store?.getState?.()?.[storeKey];
  return stateVal !== undefined && stateVal !== null && stateVal !== ""
    ? normalizeId(stateVal)
    : null;
}

function requireId(id, label) {
  if (id === null || id === undefined || id === "") {
    throw new Error(`Не указан идентификатор: ${label}`);
  }
  return encodeURIComponent(String(id));
}

function isMethodNotAllowedError(err) {
  const msg = String(err?.message || "").toLowerCase();
  return msg.includes("405") || msg.includes("method not allowed");
}

async function patchWithPutFallback(path, body) {
  try {
    return await apiRequest(path, { method: "PATCH", body });
  } catch (err) {
    if (!isMethodNotAllowedError(err)) throw err;
    return apiRequest(path, { method: "PUT", body });
  }
}

export const matchesApi = {
  getState(gameId = undefined) {
    const encodedGameId = requireId(resolveStoreId(gameId, "gameId"), "gameId");
    return apiRequest(`/api/matches/${encodedGameId}/state`);
  },
  createTeam(payload) {
    return apiRequest("/api/matches/teams", { method: "POST", body: payload });
  },
  assignLineup(payload) {
    return apiRequest("/api/matches/lineups", { method: "POST", body: payload });
  },
  createMatch(payload) {
    return apiRequest("/api/matches", { method: "POST", body: payload });
  },
  updateMatch(matchId, payload) {
    const encodedMatchId = requireId(
      resolveStoreId(matchId, "matchId"),
      "matchId"
    );
    return patchWithPutFallback(`/api/matches/${encodedMatchId}`, payload);
  },
  updateScore(matchId, payload) {
    const encodedMatchId = requireId(
      resolveStoreId(matchId, "matchId"),
      "matchId"
    );
    return patchWithPutFallback(`/api/matches/${encodedMatchId}/score`, payload);
  },
  recalculateRatings(gameId = undefined, payload = {}) {
    const encodedGameId = requireId(resolveStoreId(gameId, "gameId"), "gameId");
    return apiRequest(`/api/matches/${encodedGameId}/ratings/recalculate`, {
      method: "POST",
      body: payload,
    });
  },
  createSubstitution(payload) {
    return apiRequest("/api/matches/substitutions", { method: "POST", body: payload });
  },
  logAction(payload) {
    return apiRequest("/api/matches/logs", { method: "POST", body: payload });
  },
  undoLastAction(gameId = undefined, matchId = undefined) {
    const resolvedGameId = resolveStoreId(gameId, "gameId");
    const resolvedMatchId =
      matchId === undefined
        ? resolveStoreId(undefined, "matchId")
        : normalizeId(matchId);
    const query = {};
    if (resolvedGameId !== null && resolvedGameId !== undefined) {
      query.game_id = resolvedGameId;
    }
    if (resolvedMatchId !== null && resolvedMatchId !== undefined) {
      query.match_id = resolvedMatchId;
    }
    return apiRequest("/api/matches/logs/undo", {
      method: "POST",
      query,
    });
  },
};

if (typeof window !== "undefined") {
  window.VbApi = window.VbApi || {};
  window.VbApi.matches = matchesApi;
  window.matchesApi = matchesApi;
}