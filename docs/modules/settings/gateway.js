import { store } from "../../app/store.js";
import * as gamesMod from "../games/api.js";
import * as groupsMod from "../groups/api.js";
import * as playersMod from "../players/api.js";
import * as scoreboardMod from "../scoreboard/api.js";
import * as matchesMod from "../matches/api.js";
import * as paymentsMod from "../payments/api.js";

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
  if (value !== undefined && value !== null && value !== "") {
    return value;
  }
  const alpineVal =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.[storeKey] : undefined;
  if (alpineVal !== undefined && alpineVal !== null && alpineVal !== "") {
    return alpineVal;
  }
  const stateVal = store?.getState?.()?.[storeKey];
  return stateVal !== undefined && stateVal !== null && stateVal !== "" ? stateVal : null;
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
      const resolvedChatId = chatId === undefined ? resolveStoreValue(null, "chatId") : chatId;
      return groups.getGroup(resolvedChatId);
    },
    upsertGroup(payload) {
      const chatId = payload?.chat_id ?? resolveStoreValue(null, "chatId");
      return groups.upsertGroup({ ...payload, ...(chatId != null ? { chat_id: chatId } : {}) });
    },
    updateGroup(chatId = undefined, payload = {}) {
      const resolvedChatId = chatId === undefined ? resolveStoreValue(null, "chatId") : chatId;
      if (typeof groups.updateGroup === "function") {
        return groups.updateGroup(resolvedChatId, payload);
      }
      return groups.upsertGroup({ chat_id: resolvedChatId, ...payload });
    },

    // Venues
    listVenues(chatId = undefined) {
      const resolvedChatId = chatId === undefined ? resolveStoreValue(null, "chatId") : chatId;
      return groups.listVenues(resolvedChatId);
    },
    createVenue(payload) {
      const chatId = payload?.chat_id ?? resolveStoreValue(null, "chatId");
      return groups.createVenue({ ...payload, ...(chatId != null ? { chat_id: chatId } : {}) });
    },
    deleteVenue(venueId) {
      if (typeof groups.deleteVenue === "function") {
        return groups.deleteVenue(venueId);
      }
      throw new Error("Удаление площадок не поддерживается текущим API");
    },

    // Games & Announcements
    listGames(chatId = undefined) {
      const resolvedChatId = chatId === undefined ? resolveStoreValue(null, "chatId") : chatId;
      return games.listGames(resolvedChatId);
    },
    getGame(gameId = undefined) {
      const resolvedGameId = gameId === undefined ? resolveStoreValue(null, "gameId") : gameId;
      return games.getGame(resolvedGameId);
    },
    createGame(payload) {
      const chatId = payload?.chat_id ?? resolveStoreValue(null, "chatId");
      return games.createGame({ ...payload, ...(chatId != null ? { chat_id: chatId } : {}) });
    },
    updateGame(gameId = undefined, payload = {}) {
      const resolvedGameId = gameId === undefined ? resolveStoreValue(null, "gameId") : gameId;
      return games.updateGame(resolvedGameId, payload);
    },
    publishAnnouncement(gameId = undefined, payload = {}) {
      const resolvedGameId = gameId === undefined ? resolveStoreValue(null, "gameId") : gameId;
      return games.publishAnnouncement(resolvedGameId, payload);
    },

    // Players
    listPlayers(chatId = undefined) {
      const resolvedChatId = chatId === undefined ? resolveStoreValue(null, "chatId") : chatId;
      return players.listPlayers(resolvedChatId);
    },
    createPlayer(payload) {
      const chatId = payload?.chat_id ?? resolveStoreValue(null, "chatId");
      return players.createPlayer({ ...payload, ...(chatId != null ? { chat_id: chatId } : {}) });
    },
    updatePlayer(playerId, payload) {
      return players.updatePlayer(playerId, payload);
    },
    deletePlayer(playerId) {
      return players.deletePlayer(playerId);
    },

    // Scoreboard
    listScoreboardDevices(activeGameId = undefined) {
      const resolvedGameId =
        activeGameId === undefined ? resolveStoreValue(null, "gameId") : activeGameId;
      return scoreboard.listDevices(resolvedGameId);
    },
    bindScoreboardGame(scoreboardId, gameId = undefined) {
      const resolvedGameId = gameId === undefined ? resolveStoreValue(null, "gameId") : gameId;
      return scoreboard.bindGame(scoreboardId, resolvedGameId);
    },
    unbindScoreboardGame(scoreboardId) {
      return scoreboard.unbindGame(scoreboardId);
    },
    syncScoreboardDevice(scoreboardId, payload = {}) {
      return scoreboard.syncDevice(scoreboardId, payload);
    },

    // Optional related domains for future extension
    recalculateRatings(gameId = undefined, payload = {}) {
      const resolvedGameId = gameId === undefined ? resolveStoreValue(null, "gameId") : gameId;
      return matches.recalculateRatings(resolvedGameId, payload);
    },
    listReceipts(chatId = undefined, gameId = undefined) {
      const resolvedChatId = chatId === undefined ? resolveStoreValue(null, "chatId") : chatId;
      const resolvedGameId = gameId === undefined ? resolveStoreValue(null, "gameId") : gameId;
      return payments.listReceipts(resolvedChatId, resolvedGameId);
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