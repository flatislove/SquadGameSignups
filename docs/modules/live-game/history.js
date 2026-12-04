import { formatTimeNow } from "./helpers.js";

export function pushGameLog(state, text) {
  state.logs.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    text,
    time: formatTimeNow(),
  });
  if (state.logs.length > 100) {
    state.logs.pop();
  }
}

export function createSnapshot(state) {
  return {
    teams: JSON.parse(JSON.stringify(state.teams)),
    leftTeamId: state.leftTeamId,
    rightTeamId: state.rightTeamId,
    leftPlayers: JSON.parse(JSON.stringify(state.leftPlayers)),
    rightPlayers: JSON.parse(JSON.stringify(state.rightPlayers)),
    selectedLeftPlayerId: state.selectedLeftPlayerId,
    selectedRightPlayerId: state.selectedRightPlayerId,
    leftScore: state.leftScore,
    rightScore: state.rightScore,
    gameFinished: state.gameFinished,
    logs: JSON.parse(JSON.stringify(state.logs)),
  };
}

export function recordGameHistory(state, actionText) {
  state.historyStack.push(createSnapshot(state));
  pushGameLog(state, actionText);
}

export function undoGameHistory(state) {
  const prev = state.historyStack.pop();
  if (!prev) return false;
  Object.assign(state, prev);
  state.playerModal = null;
  pushGameLog(state, "Действие отменено");
  return true;
}