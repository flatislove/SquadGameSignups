import { store } from "../../app/store.js";
import {
  applyPlayerActionStat,
  applyScoreDelta,
  changeSideTeam,
  completeGame,
  fetchActiveGames,
  openPlayerModal,
  openSelectedGame,
  replaceSelectedPlayer,
  resetGameScore,
  resolveChatId,
  resolvePresetGameId,
} from "./game-service.js";
import { undoGameHistory } from "./history.js";
import {
  assignPlayerToTeam,
  createNewTeam,
  openLineupsScreen,
  removePlayerFromTeam,
  syncSidesFromTeams,
} from "./lineups-service.js";
import { resolveCurrentRoleInfo } from "./normalizers.js";
import { renderLiveGameTemplate } from "./template.js";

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
    newTeamName: "",
    signedUpPlayers: [],

    playerModal: null,

    teams: [],
    leftTeamId: "",
    rightTeamId: "",
    leftPlayers: [],
    rightPlayers: [],
    selectedLeftPlayerId: "",
    selectedRightPlayerId: "",

    leftScore: 0,
    rightScore: 0,
    scoreAnimSide: null,
    scoreAnimTick: 0,

    logs: [],
    historyStack: [],
  };

  let activeChatId = null;
  let swipeStartX = null;
  let swipeSide = null;
  let unsubscribeStore = null;
  let destroyed = false;
  let prevLeftScore = state.leftScore;
  let prevRightScore = state.rightScore;
  let scoreAnimTimer = null;

  function triggerScoreAnimation(side) {
    if (!side) return;
    state.scoreAnimSide = side;
    state.scoreAnimTick += 1;
    if (scoreAnimTimer) {
      clearTimeout(scoreAnimTimer);
    }
    scoreAnimTimer = setTimeout(() => {
      if (destroyed) return;
      state.scoreAnimSide = null;
      render();
    }, 260);
  }

  function syncScoreAnimationState() {
    const leftChanged = Number(state.leftScore) !== Number(prevLeftScore);
    const rightChanged = Number(state.rightScore) !== Number(prevRightScore);
    prevLeftScore = Number(state.leftScore);
    prevRightScore = Number(state.rightScore);

    if (leftChanged && rightChanged) {
      triggerScoreAnimation("both");
    } else if (leftChanged) {
      triggerScoreAnimation("left");
    } else if (rightChanged) {
      triggerScoreAnimation("right");
    }
  }

  function render() {
    if (destroyed || !container) return;
    syncScoreAnimationState();
    container.innerHTML = renderLiveGameTemplate(state);
  }

  function syncRole() {
    const info = resolveCurrentRoleInfo();
    state.userRole = info.role;
    state.isAdminOrOwner = info.isAdminOrOwner;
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

  async function loadGames(force = false) {
    const chatId = resolveChatId();
    if (!force && String(chatId || "") === String(activeChatId || "") && state.activeGames.length > 0) {
      return state.activeGames;
    }

    activeChatId = chatId;
    state.loading = true;
    state.errorMsg = "";
    render();

    try {
      const list = await fetchActiveGames(chatId);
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

  function handleClick(event) {
    const playerBackdrop = event.target.closest("[data-role='player-modal-backdrop']");
    if (playerBackdrop && event.target === playerBackdrop) {
      state.playerModal = null;
      render();
      return;
    }

    const pickerBackdrop = event.target.closest("[data-role='picker-backdrop']");
    if (pickerBackdrop && event.target === pickerBackdrop) {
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
      void openSelectedGame(state, state.selectedGameId, render);
    } else if (action === "cancel-picker") {
      cancelPicker();
    } else if (action === "back-to-selector") {
      swipeStartX = null;
      swipeSide = null;
      state.lineupsOpen = false;
      state.playerModal = null;
      state.pickerOpen = true;
      render();
    } else if (action === "open-lineups") {
      void openLineupsScreen(state, resolveChatId(), render);
    } else if (action === "close-lineups") {
      state.lineupsOpen = false;
      state.newTeamName = "";
      syncSidesFromTeams(state);
      render();
    } else if (action === "add-team") {
      if (createNewTeam(state)) render();
    } else if (action === "player-click") {
      if (openPlayerModal(state, actionEl.dataset.side, actionEl.dataset.playerId)) render();
    } else if (action === "player-stat") {
      if (applyPlayerActionStat(state, actionEl.dataset.stat)) render();
    } else if (action === "close-player-modal") {
      state.playerModal = null;
      render();
    } else if (action === "substitute") {
      if (replaceSelectedPlayer(state, actionEl.dataset.side)) render();
    } else if (action === "remove-player") {
      removePlayerFromTeam(state, actionEl.dataset.teamId, actionEl.dataset.playerId);
      render();
    } else if (action === "undo") {
      if (undoGameHistory(state)) render();
    } else if (action === "reset-score") {
      resetGameScore(state);
      render();
    } else if (action === "finish-game") {
      void completeGame(state, render);
    }
  }

  function handleChange(event) {
    const actionEl = event.target.closest("[data-action]");
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === "team-change") {
        changeSideTeam(state, actionEl.dataset.side, event.target.value);
        render();
      } else if (action === "assign-player") {
        if (assignPlayerToTeam(state, actionEl.dataset.playerId, event.target.value)) {
          render();
        }
      }
      return;
    }

    const fieldEl = event.target.closest("[data-field]");
    if (fieldEl && fieldEl.dataset.field === "newTeamName") {
      state.newTeamName = event.target.value;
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
    if (applyScoreDelta(state, side, delta)) {
      render();
    }
  }

  function handleKeyDown(event) {
    if (event.key !== "Escape") return;
    if (state.playerModal) {
      state.playerModal = null;
      render();
    } else if (state.lineupsOpen) {
      state.lineupsOpen = false;
      state.newTeamName = "";
      syncSidesFromTeams(state);
      render();
    } else if (state.pickerOpen) {
      closePicker();
    }
  }

  container.addEventListener("click", handleClick);
  container.addEventListener("change", handleChange);
  container.addEventListener("pointerdown", handlePointerDown);
  container.addEventListener("pointerup", handlePointerUp);
  window.addEventListener("keydown", handleKeyDown);

  async function init() {
    syncRole();
    render();

    if (typeof store?.subscribe === "function") {
      unsubscribeStore = store.subscribe(() => {
        syncRole();
        const nextChatId = resolveChatId();
        if (String(nextChatId || "") !== String(activeChatId || "")) {
          void loadGames(true);
        } else {
          render();
        }
      });
    }

    const list = await loadGames(true);
    const presetId = String(resolvePresetGameId() || "").trim();
    if (presetId) {
      state.selectedGameId = presetId;
      if (list.some((g) => String(g.id) === presetId)) {
        await openSelectedGame(state, presetId, render);
      }
    }
  }

  void init();

  return () => {
    destroyed = true;
    if (scoreAnimTimer) {
      clearTimeout(scoreAnimTimer);
      scoreAnimTimer = null;
    }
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