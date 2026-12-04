import { store } from "../../app/store.js";
import { settingsGateway } from "../settings/gateway.js";
import { canManageLineups, formatGameOption, formatTimeNow } from "./helpers.js";
import { renderLiveGameTemplate } from "./template.js";

function getGameEntityId(game) {
  if (!game || typeof game !== "object") return "";
  const rawId = game.id ?? game.game_id ?? "";
  return rawId === undefined || rawId === null ? "" : String(rawId).trim();
}

function extractItems(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.games)) return data.games;
  if (Array.isArray(data?.announcements)) return data.announcements;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

function isActiveAnnouncementGame(game) {
  if (!game || typeof game !== "object") return false;
  if (game.is_closed || game.is_finished) return false;
  const st = String(game.status || "").trim().toLowerCase();
  return !["closed", "finished", "cancelled", "canceled", "archived"].includes(st);
}

function normalizePlayer(player, idx = 0) {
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

function extractSignedUpPlayers(game) {
  const rawList =
    game?.signups ||
    game?.participants ||
    game?.players ||
    game?.registered_players ||
    [];
  if (!Array.isArray(rawList)) return [];
  return rawList.map((item, idx) => normalizePlayer(item, idx));
}

function extractTeams(game) {
  const rawTeams = Array.isArray(game?.teams) ? game.teams : [];
  return rawTeams.map((t, idx) => ({
    id: String(t.id ?? t.team_id ?? `team-${idx + 1}`),
    name: String(t.name || t.title || `Команда ${idx + 1}`),
    players: Array.isArray(t.players) ? t.players.map((p, pIdx) => normalizePlayer(p, pIdx)) : [],
  }));
}

function resolveCurrentRoleInfo() {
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

export function createLiveGameController(container) {
  const state = {
    pickerOpen: true,
    loading: false,
    errorMsg: "",
    gameFinished: false,

    activeGames: [],
    selectedGameId: "",
    currentGame: null,
    currentGameTitle: "",

    userRole: "member",
    isAdminOrOwner: false,

    lineupsOpen: false,
    signedUpPlayers: [],

    teams: [],
    leftTeamId: "",
    rightTeamId: "",
    leftPlayers: [],
    rightPlayers: [],
    selectedLeftPlayerId: "",
    selectedRightPlayerId: "",

    leftScore: 0,
    rightScore: 0,
    presetLeftScore: 0,
    presetRightScore: 0,

    logs: [],
    historyStack: [],
  };

  let activeChatId = null;
  let swipeStartX = null;
  let swipeSide = null;
  let unsubscribeStore = null;
  let destroyed = false;

  function render() {
    if (destroyed || !container) return;
    container.innerHTML = renderLiveGameTemplate(state);
  }

  function getChatId() {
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

  function resolvePresetGameId() {
    const params =
      typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    return params?.get("game_id") || params?.get("gameId") || "";
  }

  function syncRoleFromContext() {
    const info = resolveCurrentRoleInfo();
    state.userRole = info.role;
    state.isAdminOrOwner = info.isAdminOrOwner;
  }

  function pushLog(text) {
    state.logs.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      text,
      time: formatTimeNow(),
    });
    if (state.logs.length > 100) {
      state.logs.pop();
    }
  }

  function snapshot() {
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

  function recordHistory(actionText) {
    state.historyStack.push(snapshot());
    pushLog(actionText);
  }

  function undoLastAction() {
    const prev = state.historyStack.pop();
    if (!prev) return;
    Object.assign(state, prev);
    pushLog("Действие отменено");
    render();
  }

  function extractTeamPlayers(teamId) {
    const team = state.teams.find((t) => String(t.id) === String(teamId));
    const list = Array.isArray(team?.players) ? team.players : [];
    return list.map((p, idx) => normalizePlayer(p, idx));
  }

  function syncSidePlayersFromTeams() {
    if (state.leftTeamId) {
      state.leftPlayers = extractTeamPlayers(state.leftTeamId);
    }
    if (state.rightTeamId) {
      state.rightPlayers = extractTeamPlayers(state.rightTeamId);
    }
  }

  function applyGameData(game) {
    const safeGame = game && typeof game === "object" ? game : {};
    state.currentGame = safeGame;
    state.currentGameTitle = formatGameOption(safeGame) || `Игра #${state.selectedGameId}`;
    state.gameFinished = Boolean(safeGame?.is_finished || safeGame?.status === "finished");
    state.lineupsOpen = false;
    state.signedUpPlayers = extractSignedUpPlayers(safeGame);
    state.teams = extractTeams(safeGame);
    state.leftScore = Number(safeGame.left_score ?? 0);
    state.rightScore = Number(safeGame.right_score ?? 0);
    state.presetLeftScore = 0;
    state.presetRightScore = 0;
    state.logs = [];
    state.historyStack = [];

    if (state.teams.length > 0) {
      state.leftTeamId = String(safeGame.left_team_id || state.teams[0].id);
      state.leftPlayers = extractTeamPlayers(state.leftTeamId);
    } else {
      state.leftTeamId = "";
      state.leftPlayers = [];
    }

    if (state.teams.length > 1) {
      state.rightTeamId = String(safeGame.right_team_id || state.teams[1].id);
      state.rightPlayers = extractTeamPlayers(state.rightTeamId);
    } else {
      state.rightTeamId = "";
      state.rightPlayers = [];
    }

    pushLog(`Открыта игра: ${state.currentGameTitle}`);
  }

  async function loadActiveGames(force = false) {
    const chatId = getChatId();
    if (!force && String(chatId || "") === String(activeChatId || "") && state.activeGames.length > 0) {
      return state.activeGames;
    }

    activeChatId = chatId;
    state.loading = true;
    state.errorMsg = "";
    render();

    try {
      const data = await settingsGateway.listGames(chatId ?? undefined);
      const list = extractItems(data)
        .filter(isActiveAnnouncementGame)
        .map((g) => ({
          ...g,
          id: getGameEntityId(g),
        }))
        .filter((g) => Boolean(g.id));

      state.activeGames = list;

      const presetId = String(resolvePresetGameId() || "").trim();
      if (presetId && list.some((g) => String(g.id) === presetId)) {
        state.selectedGameId = presetId;
      } else if (list.length > 0 && !state.selectedGameId) {
        state.selectedGameId = String(list[0].id);
      }
      return list;
    } catch (_) {
      state.activeGames = [];
      return [];
    } finally {
      state.loading = false;
      render();
    }
  }

  async function applyGameSelection() {
    const targetId = String(state.selectedGameId || "").trim();
    if (!targetId) {
      state.errorMsg = "Выберите игру из списка";
      render();
      return;
    }

    state.selectedGameId = targetId;
    state.loading = true;
    state.errorMsg = "";
    render();

    const fallback = state.activeGames.find((g) => getGameEntityId(g) === targetId) || null;
    const chatId = getChatId();

    try {
      let game = null;
      if (typeof settingsGateway?.getGameDetails === "function") {
        try {
          game = await settingsGateway.getGameDetails(targetId, chatId ?? undefined);
        } catch (_) {
          game = null;
        }
      }
      if (!game && typeof settingsGateway?.getGame === "function") {
        try {
          game = await settingsGateway.getGame(targetId);
        } catch (_) {
          game = null;
        }
      }

      const resolvedGame = game?.game && typeof game.game === "object" ? game.game : game;
      applyGameData(
        resolvedGame ||
          fallback || {
            id: targetId,
            title: `Игра #${targetId}`,
          }
      );

      if (typeof store?.setState === "function") {
        store.setState({
          gameId: targetId,
          ...(chatId ? { chatId } : {}),
        });
      }

      state.lineupsOpen = false;
      state.pickerOpen = false;
    } catch (err) {
      if (fallback) {
        applyGameData(fallback);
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

  function closePicker() {
    state.errorMsg = "";
    state.pickerOpen = false;
    render();
  }

  function cancelPicker() {
    closePicker();
    if (state.currentGame) return;

    const stepEvent = new CustomEvent("shell:step-back", {
      cancelable: true,
      detail: { source: "live-game-picker-cancel" },
    });
    if (
      typeof window !== "undefined" &&
      (!window.dispatchEvent(stepEvent) || stepEvent.defaultPrevented)
    ) {
      return;
    }
    if (typeof window !== "undefined" && window.location?.pathname?.endsWith("live-game.html")) {
      window.location.assign("./menu.html");
    }
  }

  async function openLineupsView() {
    if (state.pickerOpen) return;
    state.lineupsOpen = true;
    pushLog("Открыты составы");
    render();

    const gameId = getGameEntityId(state.currentGame) || state.selectedGameId;
    if (!gameId) return;
    try {
      const chatId = getChatId();
      const details = await settingsGateway.getGameDetails(gameId, chatId ?? undefined);
      if (details && typeof details === "object") {
        const freshSignups = extractSignedUpPlayers(details);
        if (freshSignups.length > 0) {
          state.signedUpPlayers = freshSignups;
        }
        const freshTeams = extractTeams(details);
        if (freshTeams.length > 0) {
          state.teams = freshTeams;
          if (!state.leftTeamId && state.teams.length > 0) {
            state.leftTeamId = String(state.teams[0].id);
          }
          if (!state.rightTeamId && state.teams.length > 1) {
            state.rightTeamId = String(state.teams[1].id);
          }
          syncSidePlayersFromTeams();
        }
        render();
      }
    } catch (_) {
      // Оставляем уже загруженные данные
    }
  }

  function closeLineupsView() {
    state.lineupsOpen = false;
    syncSidePlayersFromTeams();
    render();
  }

  function assignPlayerToTeam(playerId, targetTeamId) {
    const pid = String(playerId);
    const playerObj = state.signedUpPlayers.find((p) => String(p.id) === pid);
    if (!playerObj) return;

    const targetTeam = state.teams.find((t) => String(t.id) === String(targetTeamId));
    const targetName = targetTeam ? targetTeam.name : "Без команды";
    recordHistory(`Игрок ${playerObj.name} → ${targetName}`);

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

    syncSidePlayersFromTeams();
    render();
  }

  function removePlayerFromTeam(teamId, playerId) {
    const pid = String(playerId);
    const team = state.teams.find((t) => String(t.id) === String(teamId));
    const playerObj = (team?.players || []).find((p) => String(p.id) === pid);
    if (playerObj) {
      recordHistory(`Убран из ${team.name}: ${playerObj.name}`);
    }
    state.teams = state.teams.map((t) => {
      if (String(t.id) !== String(teamId)) return t;
      return {
        ...t,
        players: (t.players || []).filter((p) => String(p.id) !== pid),
      };
    });
    syncSidePlayersFromTeams();
    render();
  }

  function onTeamChange(side, teamId) {
    const team = state.teams.find((t) => String(t.id) === String(teamId));
    const teamName = team?.name || "—";
    recordHistory(side === "left" ? `Левая команда: ${teamName}` : `Правая команда: ${teamName}`);
    if (side === "left") {
      state.leftTeamId = String(teamId || "");
      state.leftPlayers = extractTeamPlayers(teamId);
      state.selectedLeftPlayerId = "";
    } else {
      state.rightTeamId = String(teamId || "");
      state.rightPlayers = extractTeamPlayers(teamId);
      state.selectedRightPlayerId = "";
    }
    render();
  }

  function onPlayerClick(side, playerId) {
    const pid = String(playerId);
    const list = side === "left" ? state.leftPlayers : state.rightPlayers;
    const player = list.find((p) => String(p.id) === pid);
    if (!player) return;

    if (side === "left") {
      state.selectedLeftPlayerId = pid;
      state.leftPlayers = state.leftPlayers.map((item) =>
        String(item.id) === pid
          ? { ...item, actionsCount: Number(item.actionsCount || 0) + 1 }
          : item
      );
    } else {
      state.selectedRightPlayerId = pid;
      state.rightPlayers = state.rightPlayers.map((item) =>
        String(item.id) === pid
          ? { ...item, actionsCount: Number(item.actionsCount || 0) + 1 }
          : item
      );
    }
    recordHistory(`Активность (${side === "left" ? "левая" : "правая"}): ${player.name}`);
    render();
  }

  function substitutePlayer(side) {
    const isLeft = side === "left";
    const selectedId = isLeft ? state.selectedLeftPlayerId : state.selectedRightPlayerId;
    if (!selectedId) return;

    const list = isLeft ? state.leftPlayers : state.rightPlayers;
    const idx = list.findIndex((p) => String(p.id) === String(selectedId));
    if (idx === -1) return;

    const currentPlayer = list[idx];
    const replacementName = window.prompt(`Заменить игрока "${currentPlayer.name}" на:`, "");
    if (!replacementName || !replacementName.trim()) return;

    const nextId = `${currentPlayer.id}-sub-${Date.now()}`;
    const nextPlayer = {
      ...currentPlayer,
      id: nextId,
      name: replacementName.trim(),
      actionsCount: 0,
    };

    recordHistory(
      `Замена (${isLeft ? "левая" : "правая"}): ${currentPlayer.name} → ${nextPlayer.name}`
    );

    if (isLeft) {
      state.leftPlayers = state.leftPlayers.map((p, i) => (i === idx ? nextPlayer : p));
      state.selectedLeftPlayerId = nextId;
    } else {
      state.rightPlayers = state.rightPlayers.map((p, i) => (i === idx ? nextPlayer : p));
      state.selectedRightPlayerId = nextId;
    }
    render();
  }

  async function createAndStartGame() {
    const startLeft = Math.max(0, Number(state.presetLeftScore) || 0);
    const startRight = Math.max(0, Number(state.presetRightScore) || 0);
    recordHistory(`Заведена новая партия со счётом ${startLeft}:${startRight}`);
    state.leftScore = startLeft;
    state.rightScore = startRight;
    state.gameFinished = false;
    render();

    const gameDayId = getGameEntityId(state.currentGame) || state.selectedGameId;
    if (!gameDayId) return;
    try {
      await settingsGateway.createSubGame(gameDayId, {
        left_team_id: state.leftTeamId || null,
        right_team_id: state.rightTeamId || null,
        left_score: startLeft,
        right_score: startRight,
      });
    } catch (_) {
      // Локальный старт партии остаётся активным
    }
  }

  async function finishGame() {
    if (state.gameFinished) return;
    recordHistory(`Игра завершена (${state.leftScore}:${state.rightScore})`);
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

  function handleClick(event) {
    const backdrop = event.target.closest("[data-role='picker-backdrop']");
    if (backdrop && event.target === backdrop) {
      closePicker();
      return;
    }

    const actionEl = event.target.closest("[data-action]");
    if (!actionEl) return;
    const action = actionEl.dataset.action;

    if (action === "select-game") {
      state.selectedGameId = String(actionEl.dataset.gameId || "");
      render();
    } else if (action === "open-game") {
      void applyGameSelection();
    } else if (action === "cancel-picker") {
      cancelPicker();
    } else if (action === "back-to-selector") {
      swipeStartX = null;
      swipeSide = null;
      state.lineupsOpen = false;
      state.pickerOpen = true;
      render();
    } else if (action === "open-lineups") {
      void openLineupsView();
    } else if (action === "close-lineups") {
      closeLineupsView();
    } else if (action === "finish-game") {
      void finishGame();
    } else if (action === "player-click") {
      onPlayerClick(actionEl.dataset.side, actionEl.dataset.playerId);
    } else if (action === "substitute") {
      substitutePlayer(actionEl.dataset.side);
    } else if (action === "remove-player") {
      removePlayerFromTeam(actionEl.dataset.teamId, actionEl.dataset.playerId);
    } else if (action === "undo") {
      undoLastAction();
    } else if (action === "start-subgame") {
      void createAndStartGame();
    }
  }

  function handleChange(event) {
    const actionEl = event.target.closest("[data-action]");
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === "team-change") {
        onTeamChange(actionEl.dataset.side, event.target.value);
      } else if (action === "assign-player") {
        assignPlayerToTeam(actionEl.dataset.playerId, event.target.value);
      }
      return;
    }

    const fieldEl = event.target.closest("[data-field]");
    if (fieldEl) {
      const field = fieldEl.dataset.field;
      if (field === "presetLeftScore") {
        state.presetLeftScore = Math.max(0, Number(event.target.value) || 0);
      } else if (field === "presetRightScore") {
        state.presetRightScore = Math.max(0, Number(event.target.value) || 0);
      }
    }
  }

  function handlePointerDown(event) {
    const swipeZone = event.target.closest("[data-swipe-side]");
    if (!swipeZone) return;
    swipeStartX = event.clientX;
    swipeSide = swipeZone.dataset.swipeSide;
  }

  function handlePointerUp(event) {
    if (swipeStartX === null || !swipeSide) return;
    const deltaX = event.clientX - swipeStartX;
    const side = swipeSide;
    swipeStartX = null;
    swipeSide = null;

    if (Math.abs(deltaX) < 24) return;
    const delta = deltaX > 0 ? 1 : -1;

    if (side === "left") {
      const next = Math.max(0, state.leftScore + delta);
      if (next === state.leftScore) return;
      recordHistory(`Счёт левой команды: ${state.leftScore} → ${next}`);
      state.leftScore = next;
    } else {
      const next = Math.max(0, state.rightScore + delta);
      if (next === state.rightScore) return;
      recordHistory(`Счёт правой команды: ${state.rightScore} → ${next}`);
      state.rightScore = next;
    }
    render();
  }

  function handleKeyDown(event) {
    if (event.key === "Escape" && state.pickerOpen) {
      closePicker();
    }
  }

  container.addEventListener("click", handleClick);
  container.addEventListener("change", handleChange);
  container.addEventListener("pointerdown", handlePointerDown);
  container.addEventListener("pointerup", handlePointerUp);
  window.addEventListener("keydown", handleKeyDown);

  async function init() {
    syncRoleFromContext();
    render();

    if (typeof store?.subscribe === "function") {
      unsubscribeStore = store.subscribe(() => {
        syncRoleFromContext();
        const nextChatId = getChatId();
        if (String(nextChatId || "") !== String(activeChatId || "")) {
          void loadActiveGames(true);
        } else {
          render();
        }
      });
    }

    const list = await loadActiveGames(true);
    const presetId = String(resolvePresetGameId() || "").trim();
    if (presetId) {
      state.selectedGameId = presetId;
      if (list.some((g) => String(g.id) === presetId)) {
        await applyGameSelection();
      }
    }
  }

  void init();

  return () => {
    destroyed = true;
    container.removeEventListener("click", handleClick);
    container.removeEventListener("change", handleChange);
    container.removeEventListener("pointerdown", handlePointerDown);
    container.removeEventListener("pointerup", handlePointerUp);
    window.removeEventListener("keydown", handleKeyDown);
    if (typeof unsubscribeStore === "function") {
      unsubscribeStore();
      unsubscribeStore = null;
    }
  };
}