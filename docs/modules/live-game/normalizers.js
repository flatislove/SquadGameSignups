import { store } from "../../app/store.js";
import { canManageLineups, formatGameOption } from "./helpers.js";

export function getGameEntityId(game) {
  if (!game || typeof game !== "object") return "";
  const rawId = game.id ?? game.game_id ?? "";
  return rawId === undefined || rawId === null ? "" : String(rawId).trim();
}

export function extractItems(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.games)) return data.games;
  if (Array.isArray(data?.announcements)) return data.announcements;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

export function isActiveAnnouncementGame(game) {
  if (!game || typeof game !== "object") return false;
  if (game.is_closed || game.is_finished) return false;
  const st = String(game.status || "").trim().toLowerCase();
  return !["closed", "finished", "cancelled", "canceled", "archived"].includes(st);
}

export function normalizePlayer(player, idx = 0) {
  const nested = player?.players && typeof player.players === "object" ? player.players : player;
  const id = nested?.id ?? player?.player_id ?? player?.id ?? `p-${idx}`;
  const name =
    nested?.name ||
    nested?.full_name ||
    [nested?.first_name, nested?.last_name].filter(Boolean).join(" ") ||
    nested?.username ||
    `Игрок #${id}`;
  return {
    ...player,
    id: String(id),
    name: String(name),
    actionsCount: Number(player?.actionsCount ?? player?.actions_count ?? 0),
  };
}

export function extractSignedUpPlayers(game) {
  const rawList =
    game?.signups ||
    game?.participants ||
    game?.players ||
    game?.registered_players ||
    [];
  if (!Array.isArray(rawList)) return [];
  return rawList.map((item, idx) => normalizePlayer(item, idx));
}

export function extractTeams(game) {
  const rawTeams = Array.isArray(game?.teams) ? game.teams : [];
  return rawTeams.map((t, idx) => ({
    id: String(t.id ?? t.team_id ?? `team-${idx + 1}`),
    name: String(t.name || t.title || `Команда ${idx + 1}`),
    players: Array.isArray(t.players) ? t.players.map((p, pIdx) => normalizePlayer(p, pIdx)) : [],
  }));
}

export function extractTeamPlayers(teams, teamId) {
  const team = (teams || []).find((t) => String(t.id) === String(teamId));
  const list = Array.isArray(team?.players) ? team.players : [];
  return list.map((p, idx) => normalizePlayer(p, idx));
}

export function resolveCurrentRoleInfo() {
  const state = store.getState() || {};
  const groupRole = state.groupRole || "";
  const canManage = typeof state.canManageGroupUi === "boolean" ? state.canManageGroupUi : false;
  const fallbackRole =
    groupRole ||
    state.user?.role ||
    (typeof window !== "undefined"
      ? window.__APP_USER__?.role ||
        window.__CURRENT_USER__?.role ||
        new URLSearchParams(window.location.search).get("role")
      : "") ||
    "member";

  return {
    role: fallbackRole,
    isAdminOrOwner: canManage || canManageLineups(groupRole || fallbackRole),
  };
}

export function buildGameAppliedPatch(game, selectedGameId) {
  const safeGame = game && typeof game === "object" ? game : {};
  const teams = extractTeams(safeGame);
  const leftTeamId = teams.length > 0 ? String(safeGame.left_team_id || teams[0].id) : "";
  const rightTeamId = teams.length > 1 ? String(safeGame.right_team_id || teams[1].id) : "";

  return {
    currentGame: safeGame,
    currentGameTitle: formatGameOption(safeGame) || `Игра #${selectedGameId}`,
    gameFinished: Boolean(safeGame?.is_finished || safeGame?.status === "finished"),
    lineupsOpen: false,
    playerModal: null,
    signedUpPlayers: extractSignedUpPlayers(safeGame),
    teams,
    leftTeamId,
    rightTeamId,
    leftPlayers: leftTeamId ? extractTeamPlayers(teams, leftTeamId) : [],
    rightPlayers: rightTeamId ? extractTeamPlayers(teams, rightTeamId) : [],
    selectedLeftPlayerId: "",
    selectedRightPlayerId: "",
    leftScore: Number(safeGame.left_score ?? 0),
    rightScore: Number(safeGame.right_score ?? 0),
    logs: [],
    historyStack: [],
  };
}