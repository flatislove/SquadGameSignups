import { settingsGateway } from "../settings/gateway.js";
import { pushGameLog, recordGameHistory } from "./history.js";
import {
  extractSignedUpPlayers,
  extractTeamPlayers,
  extractTeams,
  getGameEntityId,
} from "./normalizers.js";

export function syncSidesFromTeams(state) {
  if (state.leftTeamId) {
    state.leftPlayers = extractTeamPlayers(state.teams, state.leftTeamId);
  }
  if (state.rightTeamId) {
    state.rightPlayers = extractTeamPlayers(state.teams, state.rightTeamId);
  }
}

export async function openLineupsScreen(state, chatId, render) {
  if (state.pickerOpen) return;
  state.lineupsOpen = true;
  state.playerModal = null;
  pushGameLog(state, "Открыты составы");
  render();

  const gameId = getGameEntityId(state.currentGame) || state.selectedGameId;
  if (!gameId) return;

  try {
    const details = await settingsGateway.getGameDetails(gameId, chatId ?? undefined);
    if (details && typeof details === "object") {
      const freshSignups = extractSignedUpPlayers(details);
      if (freshSignups.length > 0) {
        state.signedUpPlayers = freshSignups;
      }
      const freshTeams = extractTeams(details);
      if (freshTeams.length > 0 && state.teams.length === 0) {
        state.teams = freshTeams;
        if (!state.leftTeamId && state.teams.length > 0) {
          state.leftTeamId = String(state.teams[0].id);
        }
        if (!state.rightTeamId && state.teams.length > 1) {
          state.rightTeamId = String(state.teams[1].id);
        }
        syncSidesFromTeams(state);
      }
      render();
    }
  } catch (_) {
    // Оставляем уже загруженные данные
  }
}

export function createNewTeam(state) {
  const name = String(state.newTeamName || "").trim();
  if (!name) return false;

  const id = `team-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  recordGameHistory(state, `Добавлена команда: ${name}`);
  state.teams = [...state.teams, { id, name, players: [] }];
  state.newTeamName = "";

  if (!state.leftTeamId) {
    state.leftTeamId = id;
    state.leftPlayers = [];
  } else if (!state.rightTeamId) {
    state.rightTeamId = id;
    state.rightPlayers = [];
  }
  return true;
}

export function assignPlayerToTeam(state, playerId, targetTeamId) {
  const pid = String(playerId);
  const playerObj = state.signedUpPlayers.find((p) => String(p.id) === pid);
  if (!playerObj) return false;

  const targetTeam = state.teams.find((t) => String(t.id) === String(targetTeamId));
  const targetName = targetTeam ? targetTeam.name : "Без команды";
  recordGameHistory(state, `Игрок ${playerObj.name} → ${targetName}`);

  state.teams = state.teams.map((t) => {
    const filtered = (t.players || []).filter((p) => String(p.id) !== pid);
    if (targetTeam && String(t.id) === String(targetTeam.id)) {
      return {
        ...t,
        players: [...filtered, { ...playerObj }],
      };
    }
    return { ...t, players: filtered };
  });

  syncSidesFromTeams(state);
  return true;
}

export function removePlayerFromTeam(state, teamId, playerId) {
  const pid = String(playerId);
  const team = state.teams.find((t) => String(t.id) === String(teamId));
  const playerObj = (team?.players || []).find((p) => String(p.id) === pid);
  if (playerObj && team) {
    recordGameHistory(state, `Убран из ${team.name}: ${playerObj.name}`);
  }

  state.teams = state.teams.map((t) => {
    if (String(t.id) !== String(teamId)) return t;
    return {
      ...t,
      players: (t.players || []).filter((p) => String(p.id) !== pid),
    };
  });

  syncSidesFromTeams(state);
}