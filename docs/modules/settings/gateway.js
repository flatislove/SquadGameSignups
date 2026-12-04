import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";
import * as gamesMod from "../games/api.js";
import * as groupsMod from "../groups/api.js";
import * as playersMod from "../players/api.js";
import * as scoreboardMod from "../scoreboard/api.js";
import * as matchesMod from "../matches/api.js";
import * as paymentsMod from "../payments/api.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

function normalizeId(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return null;
  }
  const num = Number(rawValue);
  return Number.isFinite(num) && num !== 0 ? num : rawValue;
}

function requireId(value, label) {
  if (value === null || value === undefined || value === "") {
    throw new Error(`Не указан ${label}`);
  }
  return encodeURIComponent(String(value));
}

function getStoredChatId() {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage?.getItem(ACTIVE_GROUP_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function resolveApi(explicit, namedExportKey, moduleObj, globalKey) {
  if (explicit && typeof explicit === "object") return explicit;
  if (moduleObj?.[namedExportKey] && typeof moduleObj[namedExportKey] === "object") {
    return moduleObj[namedExportKey];
  }
  if (typeof window !== "undefined") {
    if (window.VbApi?.[globalKey]) return window.VbApi[globalKey];
    if (window[`${globalKey}Api`]) return window[`${globalKey}Api`];
  }
  return moduleObj;
}

function resolveStoreValue(value, storeKey) {
  if (value !== undefined) {
    return normalizeId(value);
  }

  const alpineVal =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.[storeKey] : undefined;
  if (alpineVal !== undefined && alpineVal !== null && alpineVal !== "") {
    return normalizeId(alpineVal);
  }

  const stateVal = store?.getState?.()?.[storeKey];
  if (stateVal !== undefined && stateVal !== null && stateVal !== "") {
    return normalizeId(stateVal);
  }

  if (storeKey === "chatId") {
    return normalizeId(getStoredChatId());
  }

  return null;
}

function buildChatQuery(resolvedChatId) {
  return resolvedChatId !== null && resolvedChatId !== undefined
    ? { chat_id: resolvedChatId }
    : undefined;
}

function withResolvedChatId(payload = {}, explicitChatId = undefined) {
  const base = payload && typeof payload === "object" ? payload : {};
  const sourceChatId = explicitChatId !== undefined ? explicitChatId : base.chat_id;
  const resolvedChatId = resolveStoreValue(
    sourceChatId === undefined ? undefined : sourceChatId,
    "chatId"
  );
  return {
    ...base,
    ...(resolvedChatId !== null ? { chat_id: resolvedChatId } : {}),
  };
}

function callOrThrow(apiObj, methodName, args, fallbackError) {
  if (apiObj && typeof apiObj[methodName] === "function") {
    return apiObj[methodName](...args);
  }
  throw new Error(fallbackError);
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

export function createSettingsGateway(deps = {}) {
  const games = resolveApi(deps.gamesApi, "gamesApi", gamesMod, "games");
  const groups = resolveApi(deps.groupsApi, "groupsApi", groupsMod, "groups");
  const players = resolveApi(deps.playersApi, "playersApi", playersMod, "players");
  const scoreboard = resolveApi(deps.scoreboardApi, "scoreboardApi", scoreboardMod, "scoreboard");
  const matches = resolveApi(deps.matchesApi, "matchesApi", matchesMod, "matches");
  const payments = resolveApi(deps.paymentsApi, "paymentsApi", paymentsMod, "payments");

  const gateway = {
    // Groups & Group Config
    getGroup(chatId = undefined) {
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      return callOrThrow(
        groups,
        "getGroup",
        [resolvedChatId],
        "Получение данных группы не поддерживается текущим API"
      );
    },
    upsertGroup(payload = {}) {
      return callOrThrow(
        groups,
        "upsertGroup",
        [withResolvedChatId(payload)],
        "Сохранение группы не поддерживается текущим API"
      );
    },
    updateGroup(chatId = undefined, payload = {}) {
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof groups?.updateGroup === "function") {
        return groups.updateGroup(resolvedChatId, payload);
      }
      return callOrThrow(
        groups,
        "upsertGroup",
        [withResolvedChatId(payload, resolvedChatId)],
        "Обновление группы не поддерживается текущим API"
      );
    },
    getDefaultGroupSettings() {
      if (typeof groups?.getDefaultGroupSettings === "function") {
        return groups.getDefaultGroupSettings();
      }
      return apiRequest("/api/groups/settings/defaults", { method: "GET" });
    },
    getGroupSettings(chatId = undefined) {
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof groups?.getGroupSettings === "function") {
        return groups.getGroupSettings(resolvedChatId);
      }
      return apiRequest(`/api/groups/${requireId(resolvedChatId, "chat_id")}/settings`, {
        method: "GET",
      });
    },
    updateGroupSettings(chatId = undefined, payload = {}) {
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      const body = payload && typeof payload === "object" ? payload : {};
      if (typeof groups?.updateGroupSettings === "function") {
        return groups.updateGroupSettings(resolvedChatId, body);
      }
      return apiRequest(`/api/groups/${requireId(resolvedChatId, "chat_id")}/settings`, {
        method: "PATCH",
        body,
      });
    },

    // Venues
    listVenues(chatId = undefined) {
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      return callOrThrow(
        groups,
        "listVenues",
        [resolvedChatId],
        "Получение списка площадок не поддерживается текущим API"
      );
    },
    createVenue(payload = {}) {
      return callOrThrow(
        groups,
        "createVenue",
        [withResolvedChatId(payload)],
        "Создание площадки не поддерживается текущим API"
      );
    },
    updateVenue(venueId, payload = {}) {
      const normalizedId = normalizeId(venueId);
      const body = withResolvedChatId(payload);
      if (typeof groups?.updateVenue === "function") {
        return groups.updateVenue(normalizedId, body);
      }
      return apiRequest(`/api/groups/venues/${requireId(normalizedId, "venue_id")}`, {
        method: "PATCH",
        body,
      });
    },
    deleteVenue(venueId) {
      return callOrThrow(
        groups,
        "deleteVenue",
        [normalizeId(venueId)],
        "Удаление площадок не поддерживается текущим API"
      );
    },

    // Activities
    listActivities(chatId = undefined) {
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof groups?.listActivities === "function") {
        return groups.listActivities(resolvedChatId);
      }
      return apiRequest("/api/groups/activities", {
        method: "GET",
        query: buildChatQuery(resolvedChatId),
      });
    },
    createActivity(payload = {}) {
      const body = withResolvedChatId(payload);
      if (typeof groups?.createActivity === "function") {
        return groups.createActivity(body);
      }
      return apiRequest("/api/groups/activities", {
        method: "POST",
        body,
      });
    },
    updateActivity(activityId, payload = {}) {
      const normalizedId = normalizeId(activityId);
      const body = withResolvedChatId(payload);
      if (typeof groups?.updateActivity === "function") {
        return groups.updateActivity(normalizedId, body);
      }
      const encodedId = requireId(normalizedId, "activity_id");
      return requestWith405Fallback([
        {
          path: `/api/groups/activities/${encodedId}`,
          options: { method: "PATCH", body },
        },
        {
          path: `/api/groups/activities/${encodedId}`,
          options: { method: "PUT", body },
        },
      ]);
    },
    deleteActivity(activityId, chatId = undefined) {
      const normalizedId = normalizeId(activityId);
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof groups?.deleteActivity === "function") {
        return groups.deleteActivity(normalizedId, resolvedChatId);
      }
      const encodedId = requireId(normalizedId, "activity_id");
      const query = buildChatQuery(resolvedChatId);

      return requestWith405Fallback([
        {
          path: `/api/groups/activities/${encodedId}`,
          options: { method: "DELETE", query },
        },
        {
          path: `/api/groups/activities/${encodedId}`,
          options: {
            method: "PATCH",
            query,
            body: withResolvedChatId({ is_active: false }, resolvedChatId),
          },
        },
      ]);
    },

    // Games, Signups, SubGames, Match Activities & Announcements
    listGames(chatId = undefined) {
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      return callOrThrow(
        games,
        "listGames",
        [resolvedChatId],
        "Получение списка игр не поддерживается текущим API"
      );
    },
    getGame(gameId = undefined) {
      const resolvedGameId = resolveStoreValue(gameId, "gameId");
      return callOrThrow(
        games,
        "getGame",
        [resolvedGameId],
        "Получение игры не поддерживается текущим API"
      );
    },
    getGameDetails(gameId = undefined, chatId = undefined) {
      const resolvedGameId = resolveStoreValue(gameId, "gameId");
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof games?.getGameDetails === "function") {
        return games.getGameDetails(resolvedGameId, resolvedChatId);
      }
      if (typeof games?.getGame === "function" && resolvedChatId === null) {
        return games.getGame(resolvedGameId);
      }
      return apiRequest(`/api/games/${requireId(resolvedGameId, "game_id")}`, {
        method: "GET",
        query: buildChatQuery(resolvedChatId),
      });
    },
    signupForGame(gameId = undefined, payload = {}, chatId = undefined) {
      const resolvedGameId = resolveStoreValue(gameId, "gameId");
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      const body = withResolvedChatId(payload, resolvedChatId);
      if (typeof games?.signupForGame === "function") {
        return games.signupForGame(resolvedGameId, body, resolvedChatId);
      }
      return apiRequest(`/api/games/${requireId(resolvedGameId, "game_id")}/signup`, {
        method: "POST",
        query: buildChatQuery(resolvedChatId),
        body,
      });
    },
    cancelGameSignup(gameId = undefined, chatId = undefined) {
      const resolvedGameId = resolveStoreValue(gameId, "gameId");
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof games?.cancelGameSignup === "function") {
        return games.cancelGameSignup(resolvedGameId, resolvedChatId);
      }
      return apiRequest(`/api/games/${requireId(resolvedGameId, "game_id")}/signup`, {
        method: "DELETE",
        query: buildChatQuery(resolvedChatId),
      });
    },
    createGame(payload = {}) {
      return callOrThrow(
        games,
        "createGame",
        [withResolvedChatId(payload)],
        "Создание игры не поддерживается текущим API"
      );
    },
    updateGame(gameId = undefined, payload = {}) {
      const resolvedGameId = resolveStoreValue(gameId, "gameId");
      return callOrThrow(
        games,
        "updateGame",
        [resolvedGameId, payload],
        "Обновление игры не поддерживается текущим API"
      );
    },
    deleteGame(gameId = undefined, chatId = undefined) {
      const resolvedGameId = resolveStoreValue(gameId, "gameId");
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof games?.deleteGame === "function") {
        return games.deleteGame(resolvedGameId, resolvedChatId);
      }
      return apiRequest(`/api/games/${requireId(resolvedGameId, "game_id")}`, {
        method: "DELETE",
        query: buildChatQuery(resolvedChatId),
      });
    },
    listSubGames(gameDayId = undefined, chatId = undefined) {
      const resolvedGameId = resolveStoreValue(gameDayId, "gameId");
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof games?.listSubGames === "function") {
        return games.listSubGames(resolvedGameId, resolvedChatId);
      }
      return apiRequest(`/api/games/${requireId(resolvedGameId, "game_id")}/matches`, {
        method: "GET",
        query: buildChatQuery(resolvedChatId),
      });
    },
    createSubGame(gameDayId = undefined, payload = {}, chatId = undefined) {
      const resolvedGameId = resolveStoreValue(gameDayId, "gameId");
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof games?.createSubGame === "function") {
        return games.createSubGame(resolvedGameId, payload, resolvedChatId);
      }
      return apiRequest(`/api/games/${requireId(resolvedGameId, "game_id")}/matches`, {
        method: "POST",
        query: buildChatQuery(resolvedChatId),
        body: payload,
      });
    },
    updateSubGame(gameDayId, subGameId, payload = {}, chatId = undefined) {
      const resolvedGameId = resolveStoreValue(gameDayId, "gameId");
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof games?.updateSubGame === "function") {
        return games.updateSubGame(resolvedGameId, subGameId, payload, resolvedChatId);
      }
      return apiRequest(
        `/api/games/${requireId(resolvedGameId, "game_id")}/matches/${requireId(subGameId, "match_id")}`,
        {
          method: "PATCH",
          query: buildChatQuery(resolvedChatId),
          body: payload,
        }
      );
    },
    deleteSubGame(gameDayId, subGameId, chatId = undefined) {
      const resolvedGameId = resolveStoreValue(gameDayId, "gameId");
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof games?.deleteSubGame === "function") {
        return games.deleteSubGame(resolvedGameId, subGameId, resolvedChatId);
      }
      return apiRequest(
        `/api/games/${requireId(resolvedGameId, "game_id")}/matches/${requireId(subGameId, "match_id")}`,
        {
          method: "DELETE",
          query: buildChatQuery(resolvedChatId),
        }
      );
    },
    listMatchActivities(gameDayId, subGameId, chatId = undefined) {
      const resolvedGameId = resolveStoreValue(gameDayId, "gameId");
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof games?.listMatchActivities === "function") {
        return games.listMatchActivities(resolvedGameId, subGameId, resolvedChatId);
      }
      return apiRequest(
        `/api/games/${requireId(resolvedGameId, "game_id")}/matches/${requireId(subGameId, "match_id")}/activities`,
        {
          method: "GET",
          query: buildChatQuery(resolvedChatId),
        }
      );
    },
    createMatchActivity(gameDayId, subGameId, payload = {}, chatId = undefined) {
      const resolvedGameId = resolveStoreValue(gameDayId, "gameId");
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof games?.createMatchActivity === "function") {
        return games.createMatchActivity(resolvedGameId, subGameId, payload, resolvedChatId);
      }
      return apiRequest(
        `/api/games/${requireId(resolvedGameId, "game_id")}/matches/${requireId(subGameId, "match_id")}/activities`,
        {
          method: "POST",
          query: buildChatQuery(resolvedChatId),
          body: payload,
        }
      );
    },
    updateMatchActivity(gameDayId, subGameId, activityId, payload = {}, chatId = undefined) {
      const resolvedGameId = resolveStoreValue(gameDayId, "gameId");
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof games?.updateMatchActivity === "function") {
        return games.updateMatchActivity(
          resolvedGameId,
          subGameId,
          activityId,
          payload,
          resolvedChatId
        );
      }
      return apiRequest(
        `/api/games/${requireId(resolvedGameId, "game_id")}/matches/${requireId(subGameId, "match_id")}/activities/${requireId(activityId, "activity_id")}`,
        {
          method: "PATCH",
          query: buildChatQuery(resolvedChatId),
          body: payload,
        }
      );
    },
    deleteMatchActivity(gameDayId, subGameId, activityId, chatId = undefined) {
      const resolvedGameId = resolveStoreValue(gameDayId, "gameId");
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof games?.deleteMatchActivity === "function") {
        return games.deleteMatchActivity(resolvedGameId, subGameId, activityId, resolvedChatId);
      }
      return apiRequest(
        `/api/games/${requireId(resolvedGameId, "game_id")}/matches/${requireId(subGameId, "match_id")}/activities/${requireId(activityId, "activity_id")}`,
        {
          method: "DELETE",
          query: buildChatQuery(resolvedChatId),
        }
      );
    },
    getAnnouncement(gameId = undefined) {
      const resolvedGameId = resolveStoreValue(gameId, "gameId");
      if (typeof games?.getAnnouncement === "function") {
        return games.getAnnouncement(resolvedGameId);
      }
      return apiRequest(`/api/games/${requireId(resolvedGameId, "game_id")}/announcement`, {
        method: "GET",
      });
    },
    saveAnnouncement(gameId = undefined, payload = {}) {
      const resolvedGameId = resolveStoreValue(gameId, "gameId");
      const body = payload && typeof payload === "object" ? payload : {};
      if (typeof games?.saveAnnouncement === "function") {
        return games.saveAnnouncement(resolvedGameId, body);
      }
      const encodedId = requireId(resolvedGameId, "game_id");
      return requestWith405Fallback([
        {
          path: `/api/games/${encodedId}/announcement`,
          options: { method: "POST", body },
        },
        {
          path: `/api/games/${encodedId}/announcement`,
          options: { method: "PATCH", body },
        },
      ]);
    },
    publishAnnouncement(gameId = undefined, payload = {}) {
      const resolvedGameId = resolveStoreValue(gameId, "gameId");
      if (typeof games?.publishAnnouncement === "function") {
        return games.publishAnnouncement(resolvedGameId, payload);
      }
      const body = payload && typeof payload === "object" ? payload : {};
      return gateway.saveAnnouncement(resolvedGameId, {
        ...body,
        status: body.status || "published",
      });
    },

    // Players
    listPlayers(chatId = undefined) {
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      return callOrThrow(
        players,
        "listPlayers",
        [resolvedChatId],
        "Получение списка игроков не поддерживается текущим API"
      );
    },
    createPlayer(payload = {}) {
      return callOrThrow(
        players,
        "createPlayer",
        [withResolvedChatId(payload)],
        "Добавление игрока не поддерживается текущим API"
      );
    },
    updatePlayer(playerId, payload, chatId = undefined) {
      const normalizedId = normalizeId(playerId);
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      const body = withResolvedChatId(payload, resolvedChatId);
      if (typeof players?.updatePlayer === "function") {
        return players.updatePlayer(normalizedId, body, resolvedChatId);
      }
      return apiRequest(`/api/players/${requireId(normalizedId, "player_id")}`, {
        method: "PATCH",
        query: buildChatQuery(resolvedChatId),
        body,
      });
    },
    deletePlayer(playerId, chatId = undefined) {
      const normalizedId = normalizeId(playerId);
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      if (typeof players?.deletePlayer === "function") {
        return players.deletePlayer(normalizedId, resolvedChatId);
      }
      const encodedId = requireId(normalizedId, "player_id");
      const query = buildChatQuery(resolvedChatId);

      return requestWith405Fallback([
        {
          path: `/api/players/${encodedId}`,
          options: { method: "DELETE", query },
        },
        {
          path: `/api/players/${encodedId}`,
          options: {
            method: "PATCH",
            query,
            body: withResolvedChatId({ is_active: false }, resolvedChatId),
          },
        },
      ]);
    },

    // Scoreboard
    listScoreboardDevices(activeGameId = undefined) {
      const resolvedGameId = resolveStoreValue(activeGameId, "gameId");
      return callOrThrow(
        scoreboard,
        "listDevices",
        [resolvedGameId],
        "Получение списка табло не поддерживается текущим API"
      );
    },
    bindScoreboardGame(scoreboardId, gameId = undefined) {
      const resolvedGameId = resolveStoreValue(gameId, "gameId");
      return callOrThrow(
        scoreboard,
        "bindGame",
        [normalizeId(scoreboardId), resolvedGameId],
        "Привязка игры к табло не поддерживается текущим API"
      );
    },
    unbindScoreboardGame(scoreboardId) {
      return callOrThrow(
        scoreboard,
        "unbindGame",
        [normalizeId(scoreboardId)],
        "Отвязка игры от табло не поддерживается текущим API"
      );
    },
    syncScoreboardDevice(scoreboardId, payload = {}) {
      return callOrThrow(
        scoreboard,
        "syncDevice",
        [normalizeId(scoreboardId), payload],
        "Синхронизация табло не поддерживается текущим API"
      );
    },

    // Optional related domains for future extension
    recalculateRatings(gameId = undefined, payload = {}) {
      const resolvedGameId = resolveStoreValue(gameId, "gameId");
      return callOrThrow(
        matches,
        "recalculateRatings",
        [resolvedGameId, payload],
        "Пересчёт рейтингов не поддерживается текущим API"
      );
    },
    listReceipts(chatId = undefined, gameId = undefined) {
      const resolvedChatId = resolveStoreValue(chatId, "chatId");
      const resolvedGameId = resolveStoreValue(gameId, "gameId");
      return callOrThrow(
        payments,
        "listReceipts",
        [resolvedChatId, resolvedGameId],
        "Получение списка чеков не поддерживается текущим API"
      );
    },
  };

  if (typeof window !== "undefined") {
    window.VbApi = window.VbApi || {};
    window.VbApi.settingsGateway = gateway;
    window.settingsGateway = gateway;
  }

  return gateway;
}

export const settingsGateway = createSettingsGateway();