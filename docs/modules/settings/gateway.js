import * as gamesApi from "../games/api.js";
import * as groupsApi from "../groups/api.js";
import * as playersApi from "../players/api.js";
import * as scoreboardApi from "../scoreboard/api.js";
import * as matchesApi from "../matches/api.js";
import * as paymentsApi from "../payments/api.js";

export function createSettingsGateway(deps = {}) {
  const games = deps.gamesApi || gamesApi;
  const groups = deps.groupsApi || groupsApi;
  const players = deps.playersApi || playersApi;
  const scoreboard = deps.scoreboardApi || scoreboardApi;
  const matches = deps.matchesApi || matchesApi;
  const payments = deps.paymentsApi || paymentsApi;

  return {
    // Groups & Group Config
    getGroup(chatId) {
      return groups.getGroup(chatId);
    },
    upsertGroup(payload) {
      return groups.upsertGroup(payload);
    },
    updateGroup(chatId, payload) {
      if (typeof groups.updateGroup === "function") {
        return groups.updateGroup(chatId, payload);
      }
      return groups.upsertGroup({ chat_id: chatId, ...payload });
    },

    // Venues
    listVenues(chatId = null) {
      return groups.listVenues(chatId);
    },
    createVenue(payload) {
      return groups.createVenue(payload);
    },
    deleteVenue(venueId) {
      if (typeof groups.deleteVenue === "function") {
        return groups.deleteVenue(venueId);
      }
      throw new Error("Удаление площадок не поддерживается текущим API");
    },

    // Games & Announcements
    listGames(chatId = null) {
      return games.listGames(chatId);
    },
    getGame(gameId) {
      return games.getGame(gameId);
    },
    createGame(payload) {
      return games.createGame(payload);
    },
    updateGame(gameId, payload) {
      return games.updateGame(gameId, payload);
    },
    publishAnnouncement(gameId, payload = {}) {
      return games.publishAnnouncement(gameId, payload);
    },

    // Players
    listPlayers(chatId = null) {
      return players.listPlayers(chatId);
    },
    createPlayer(payload) {
      return players.createPlayer(payload);
    },
    updatePlayer(playerId, payload) {
      return players.updatePlayer(playerId, payload);
    },
    deletePlayer(playerId) {
      return players.deletePlayer(playerId);
    },

    // Scoreboard
    listScoreboardDevices(activeGameId = null) {
      return scoreboard.listDevices(activeGameId);
    },
    bindScoreboardGame(scoreboardId, gameId) {
      return scoreboard.bindGame(scoreboardId, gameId);
    },
    unbindScoreboardGame(scoreboardId) {
      return scoreboard.unbindGame(scoreboardId);
    },
    syncScoreboardDevice(scoreboardId, payload = {}) {
      return scoreboard.syncDevice(scoreboardId, payload);
    },

    // Optional related domains for future extension
    recalculateRatings(gameId, payload = {}) {
      return matches.recalculateRatings(gameId, payload);
    },
    listReceipts(chatId, gameId = null) {
      return payments.listReceipts(chatId, gameId);
    },
  };
}

export const settingsGateway = createSettingsGateway();