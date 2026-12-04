import { store } from "../../app/store.js";
import { settingsGateway } from "../settings/gateway.js";
import { createSnapshot, pushGameLog, recordGameHistory } from "./history.js";
import {
  buildGameAppliedPatch,
  extractItems,
  extractTeamPlayers,
  getGameEntityId,
  isActiveAnnouncementGame,
} from "./normalizers.js";

export const STAT_LABELS = {
  goal: "ГОЛ",
  assist: "ПАС",
  save: "ОТБОР",
  foul: "ФОЛ",
};

export function resolveChatId() {
  const storeChatId = store.getState()?.chatId;
  if (storeChatId !== undefined && storeChatId !== null && String(storeChatId).trim() !== "") {
    return String(storeChatId).trim();
  }
  try {
    const stored = localStorage.getItem("activeGroupId");
    if (stored && stored.trim()) return stored.trim();
  } catch (_) {
    // Игнорируем недоступность localStorage
  }
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    return params.get("chat_id") || window.__CHAT_ID__ || null;
  }
  return null;
}

export function resolvePresetGameId() {
  const params =
    typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  return params?.get("game_id") || params?.get("gameId") || "";
}

export async function fetchActiveGames(chatId) {
  const data = await settingsGateway.listGames(chatId ?? undefined);
  return extractItems(data)
    .filter(isActiveAnnouncementGame)
    .map((g) => ({
      ...g,
      id: getGameEntityId(g),
    }))
    .filter((g) => Boolean(g.id));
}

export async function openSelectedGame(state, targetId, render) {
  const cleanId = String(targetId || "").trim();
  if (!cleanId) {
    state.errorMsg = "Выберите игру из списка";
    render();
    return;
  }

  state.selectedGameId = cleanId;
  state.loading = true;
  state.errorMsg = "";
  render();

  const fallback = state.activeGames.find((g) => getGameEntityId(g) === cleanId) || null;
  const chatId = resolveChatId();

  try {
    let game = null;
    if (typeof settingsGateway?.getGameDetails === "function") {
      try {
        game = await settingsGateway.getGameDetails(cleanId, chatId ?? undefined);
      } catch (_) {
        game = null;
      }
    }
    if (!game && typeof settingsGateway?.getGame === "function") {
      try {
        game = await settingsGateway.getGame(cleanId);
      } catch (_) {
        game = null;
      }
    }

    const resolvedGame = game?.game && typeof game.game === "object" ? game.game : game;
    const patch = buildGameAppliedPatch(
      resolvedGame || fallback || { id: cleanId, title: `Игра #${cleanId}` },
      cleanId
    );
    Object.assign(state, patch);
    pushGameLog(state, `Открыта игра: ${state.currentGameTitle}`);

    if (typeof store?.setState === "function") {
      store.setState({
        gameId: cleanId,
        ...(chatId ? { chatId } : {}),
      });
    }

    state.lineupsOpen = false;
    state.pickerOpen = false;
  } catch (err) {
    if (fallback) {
      const patch = buildGameAppliedPatch(fallback, cleanId);
      Object.assign(state, patch);
      pushGameLog(state, `Открыта игра: ${state.currentGameTitle}`);
      state.lineupsOpen = false;
      state.pickerOpen = false;
    } else {
      state.errorMsg = err?.message || "Не удалось загрузить игру";
    }
  } finally {
    state.loading = false;
    render();
  }
}

export function changeSideTeam(state, side, teamId) {
  const team = state.teams.find((t) => String(t.id) === String(teamId));
  const teamName = team?.name || "—";
  recordGameHistory(state, side === "left" ? `Левая команда: ${teamName}` : `Правая команда: ${teamName}`);

  if (side === "left") {
    state.leftTeamId = String(teamId || "");
    state.leftPlayers = extractTeamPlayers(state.teams, teamId);
    state.selectedLeftPlayerId = "";
  } else {
    state.rightTeamId = String(teamId || "");
    state.rightPlayers = extractTeamPlayers(state.teams, teamId);
    state.selectedRightPlayerId = "";
  }
}

export function applyScoreDelta(state, side, delta) {
  if (side === "left") {
    const next = Math.max(0, state.leftScore + delta);
    if (next === state.leftScore) return false;
    recordGameHistory(state, `Счёт левой команды: ${state.leftScore} → ${next}`);
    state.leftScore = next;
    return true;
  }

  const next = Math.max(0, state.rightScore + delta);
  if (next === state.rightScore) return false;
  recordGameHistory(state, `Счёт правой команды: ${state.rightScore} → ${next}`);
  state.rightScore = next;
  return true;
}

export function openPlayerModal(state, side, playerId) {
  const pid = String(playerId);
  const list = side === "left" ? state.leftPlayers : state.rightPlayers;
  const player = list.find((p) => String(p.id) === pid);
  if (!player) return false;

  if (side === "left") {
    state.selectedLeftPlayerId = pid;
  } else {
    state.selectedRightPlayerId = pid;
  }

  state.playerModal = {
    side,
    playerId: pid,
    playerName: player.name,
  };
  return true;
}

export function applyPlayerActionStat(state, statKey) {
  const modal = state.playerModal;
  const label = STAT_LABELS[statKey];
  if (!modal || !label) return false;

  const { side, playerId, playerName } = modal;
  recordGameHistory(state, `${playerName}: ${label}`);

  const bump = (arr) =>
    arr.map((item) =>
      String(item.id) === String(playerId)
        ? { ...item, actionsCount: Number(item.actionsCount || 0) + 1 }
        : item
    );

  if (side === "left") {
    state.leftPlayers = bump(state.leftPlayers);
    if (statKey === "goal") state.leftScore += 1;
  } else {
    state.rightPlayers = bump(state.rightPlayers);
    if (statKey === "goal") state.rightScore += 1;
  }

  state.playerModal = null;
  return true;
}

export function replaceSelectedPlayer(state, side) {
  const isLeft = side === "left";
  const selectedId = isLeft ? state.selectedLeftPlayerId : state.selectedRightPlayerId;
  if (!selectedId) return false;

  const list = isLeft ? state.leftPlayers : state.rightPlayers;
  const idx = list.findIndex((p) => String(p.id) === String(selectedId));
  if (idx === -1) return false;

  const currentPlayer = list[idx];
  const replacementName = window.prompt(`Заменить игрока "${currentPlayer.name}" на:`, "");
  if (!replacementName || !replacementName.trim()) return false;

  const nextId = `${currentPlayer.id}-sub-${Date.now()}`;
  const nextPlayer = {
    ...currentPlayer,
    id: nextId,
    name: replacementName.trim(),
    actionsCount: 0,
  };

  recordGameHistory(
    state,
    `Замена (${isLeft ? "левая" : "правая"}): ${currentPlayer.name} → ${nextPlayer.name}`
  );

  if (isLeft) {
    state.leftPlayers = state.leftPlayers.map((p, i) => (i === idx ? nextPlayer : p));
    state.selectedLeftPlayerId = nextId;
  } else {
    state.rightPlayers = state.rightPlayers.map((p, i) => (i === idx ? nextPlayer : p));
    state.selectedRightPlayerId = nextId;
  }
  return true;
}

export function resetGameScore(state) {
  recordGameHistory(state, `Сброс счёта (${state.leftScore}:${state.rightScore} → 0:0)`);
  state.leftScore = 0;
  state.rightScore = 0;
  state.leftPlayers = state.leftPlayers.map((p) => ({ ...p, actionsCount: 0 }));
  state.rightPlayers = state.rightPlayers.map((p) => ({ ...p, actionsCount: 0 }));
}

export async function completeGame(state, render) {
  if (state.gameFinished) return;
  recordGameHistory(state, `Игра завершена (${state.leftScore}:${state.rightScore})`);
  state.gameFinished = true;
  render();

  const gameId = getGameEntityId(state.currentGame) || state.selectedGameId;
  if (!gameId) return;
  try {
    await settingsGateway.updateGame(gameId, {
      status: "finished",
      is_finished: true,
      left_score: state.leftScore,
      right_score: state.rightScore,
    });
  } catch (_) {
    // Игнорируем ошибку сохранения при частичном API
  }
}

export { createSnapshot };