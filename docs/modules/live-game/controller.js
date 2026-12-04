import { store } from "../../app/store.js";
import { registerAlpineComponent, ensureAlpineStore } from "../../app/alpine.js";
import { settingsGateway } from "../settings/gateway.js";
import { canManageLineups, formatGameOption, formatTimeNow } from "./helpers.js";

let liveGameComponentRegistered = false;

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
  const alpineApp = ensureAlpineStore("app");
  const groupRole = alpineApp?.groupRole || state.groupRole || "";
  const canManage =
    typeof alpineApp?.canManageGroupUi === "boolean"
      ? alpineApp.canManageGroupUi
      : typeof state.canManageGroupUi === "boolean"
        ? state.canManageGroupUi
        : false;

  const fallbackRole =
    groupRole ||
    alpineApp?.user?.role ||
    state.user?.role ||
    window.__APP_USER__?.role ||
    window.__CURRENT_USER__?.role ||
    new URLSearchParams(window.location.search).get("role") ||
    "member";

  return {
    role: fallbackRole,
    isAdminOrOwner: canManage || canManageLineups(groupRole || fallbackRole),
  };
}

export function liveGameController() {
  return {
    step: "select",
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
    _activeChatId: null,
    _swipeStartX: null,
    _swipeSide: null,
    _unsubscribeStore: null,

    formatGameOption,

    _syncRoleFromContext() {
      const info = resolveCurrentRoleInfo();
      this.userRole = info.role;
      this.isAdminOrOwner = info.isAdminOrOwner;
    },

    _resolvePresetGameId() {
      const params =
        typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
      return params?.get("game_id") || params?.get("gameId") || "";
    },

    async loadActiveGames(force = false) {
      const chatId = this._getChatId();
      if (
        !force &&
        String(chatId || "") === String(this._activeChatId || "") &&
        this.activeGames.length > 0
      ) {
        return this.activeGames;
      }

      this._activeChatId = chatId;
      this.loading = true;
      this.errorMsg = "";
      try {
        const data = await settingsGateway.listGames(chatId ?? undefined);
        const list = extractItems(data)
          .filter(isActiveAnnouncementGame)
          .map((g) => ({
            ...g,
            id: getGameEntityId(g),
          }))
          .filter((g) => Boolean(g.id));

        this.activeGames = list;

        const presetId = String(this._resolvePresetGameId() || "").trim();
        if (presetId && list.some((g) => String(g.id) === presetId)) {
          this.selectedGameId = presetId;
        } else if (list.length > 0 && !this.selectedGameId) {
          this.selectedGameId = String(list[0].id);
        }
        return list;
      } catch (_) {
        this.activeGames = [];
        return [];
      } finally {
        this.loading = false;
      }
    },

    async init() {
      this.step = "select";
      this.pickerOpen = true;
      this.lineupsOpen = false;
      this._syncRoleFromContext();

      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
      }
      if (typeof store?.subscribe === "function") {
        this._unsubscribeStore = store.subscribe(() => {
          this._syncRoleFromContext();
          const nextChatId = this._getChatId();
          if (String(nextChatId || "") !== String(this._activeChatId || "")) {
            void this.loadActiveGames(true);
          }
        });
      }

      const list = await this.loadActiveGames(true);
      const presetId = String(this._resolvePresetGameId() || "").trim();
      if (presetId) {
        this.selectedGameId = presetId;
        const matched = list.find((g) => String(g.id) === presetId);
        if (matched) {
          await this.applyGameSelection();
        }
      }
    },

    destroy() {
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
        this._unsubscribeStore = null;
      }
    },

    _getChatId() {
      const alpineChatId = ensureAlpineStore("app")?.chatId;
      if (alpineChatId !== undefined && alpineChatId !== null && String(alpineChatId).trim() !== "") {
        return String(alpineChatId).trim();
      }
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
    },

    _pushLog(text) {
      this.logs.unshift({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        text,
        time: formatTimeNow(),
      });
      if (this.logs.length > 100) {
        this.logs.pop();
      }
    },

    _snapshot() {
      return {
        teams: JSON.parse(JSON.stringify(this.teams)),
        leftTeamId: this.leftTeamId,
        rightTeamId: this.rightTeamId,
        leftPlayers: JSON.parse(JSON.stringify(this.leftPlayers)),
        rightPlayers: JSON.parse(JSON.stringify(this.rightPlayers)),
        selectedLeftPlayerId: this.selectedLeftPlayerId,
        selectedRightPlayerId: this.selectedRightPlayerId,
        leftScore: this.leftScore,
        rightScore: this.rightScore,
        gameFinished: this.gameFinished,
        logs: JSON.parse(JSON.stringify(this.logs)),
      };
    },

    _recordHistory(actionText) {
      this.historyStack.push(this._snapshot());
      this._pushLog(actionText);
    },

    undoLastAction() {
      const prev = this.historyStack.pop();
      if (!prev) return;
      this.teams = prev.teams;
      this.leftTeamId = prev.leftTeamId;
      this.rightTeamId = prev.rightTeamId;
      this.leftPlayers = prev.leftPlayers;
      this.rightPlayers = prev.rightPlayers;
      this.selectedLeftPlayerId = prev.selectedLeftPlayerId;
      this.selectedRightPlayerId = prev.selectedRightPlayerId;
      this.leftScore = prev.leftScore;
      this.rightScore = prev.rightScore;
      this.gameFinished = prev.gameFinished;
      this.logs = prev.logs;
      this._pushLog("Действие отменено");
    },

    openPicker() {
      this.errorMsg = "";
      this.pickerOpen = true;
      this.step = "select";
    },

    closePicker() {
      this.errorMsg = "";
      this.pickerOpen = false;
      this.step = "board";
    },

    cancelPicker() {
      this.errorMsg = "";
      this.pickerOpen = false;
      this.step = "board";
      if (this.currentGame) {
        return;
      }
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
      const alpineApp = ensureAlpineStore("app");
      if (alpineApp) {
        alpineApp.route = "menu";
      }
      if (typeof window !== "undefined" && window.location?.pathname?.endsWith("live-game.html")) {
        window.location.assign("./menu.html");
      }
    },

    async applyGameSelection() {
      const targetId = String(this.selectedGameId || "").trim();
      if (!targetId) {
        this.errorMsg = "Выберите игру из списка";
        return;
      }

      this.selectedGameId = targetId;
      this.loading = true;
      this.errorMsg = "";

      const fallback =
        this.activeGames.find((g) => getGameEntityId(g) === targetId) || null;
      const chatId = this._getChatId();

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
        this._applyGameData(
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
        const alpineApp = ensureAlpineStore("app");
        if (alpineApp) {
          alpineApp.gameId = targetId;
          if (chatId) alpineApp.chatId = chatId;
        }

        this.lineupsOpen = false;
        this.pickerOpen = false;
        this.step = "board";
      } catch (err) {
        if (fallback) {
          this._applyGameData(fallback);
          this.lineupsOpen = false;
          this.pickerOpen = false;
          this.step = "board";
        } else {
          this.errorMsg = err?.message || "Не удалось загрузить игру";
        }
      } finally {
        this.loading = false;
      }
    },

    _applyGameData(game) {
      const safeGame = game && typeof game === "object" ? game : {};
      this.currentGame = safeGame;
      this.currentGameTitle = formatGameOption(safeGame) || `Игра #${this.selectedGameId}`;
      this.gameFinished = Boolean(safeGame?.is_finished || safeGame?.status === "finished");
      this.lineupsOpen = false;
      this.signedUpPlayers = extractSignedUpPlayers(safeGame);
      this.teams = extractTeams(safeGame);
      this.leftScore = Number(safeGame.left_score ?? 0);
      this.rightScore = Number(safeGame.right_score ?? 0);
      this.presetLeftScore = 0;
      this.presetRightScore = 0;
      this.logs = [];
      this.historyStack = [];

      if (this.teams.length > 0) {
        this.leftTeamId = String(safeGame.left_team_id || this.teams[0].id);
        this.leftPlayers = this._extractTeamPlayers(this.leftTeamId);
      } else {
        this.leftTeamId = "";
        this.leftPlayers = [];
      }

      if (this.teams.length > 1) {
        this.rightTeamId = String(safeGame.right_team_id || this.teams[1].id);
        this.rightPlayers = this._extractTeamPlayers(this.rightTeamId);
      } else {
        this.rightTeamId = "";
        this.rightPlayers = [];
      }

      this._pushLog(`Открыта игра: ${this.currentGameTitle}`);
    },

    _extractTeamPlayers(teamId) {
      const team = this.teams.find((t) => String(t.id) === String(teamId));
      const list = Array.isArray(team?.players) ? team.players : [];
      return list.map((p, idx) => normalizePlayer(p, idx));
    },

    _syncSidePlayersFromTeams() {
      if (this.leftTeamId) {
        this.leftPlayers = this._extractTeamPlayers(this.leftTeamId);
      }
      if (this.rightTeamId) {
        this.rightPlayers = this._extractTeamPlayers(this.rightTeamId);
      }
    },

    async openLineupsView() {
      if (this.step !== "board") return;
      this.lineupsOpen = true;
      this._pushLog("Открыты составы");

      const gameId = getGameEntityId(this.currentGame) || this.selectedGameId;
      if (!gameId) return;
      try {
        const chatId = this._getChatId();
        const details = await settingsGateway.getGameDetails(gameId, chatId ?? undefined);
        if (details && typeof details === "object") {
          const freshSignups = extractSignedUpPlayers(details);
          if (freshSignups.length > 0) {
            this.signedUpPlayers = freshSignups;
          }
          const freshTeams = extractTeams(details);
          if (freshTeams.length > 0) {
            this.teams = freshTeams;
            if (!this.leftTeamId && this.teams.length > 0) {
              this.leftTeamId = String(this.teams[0].id);
            }
            if (!this.rightTeamId && this.teams.length > 1) {
              this.rightTeamId = String(this.teams[1].id);
            }
            this._syncSidePlayersFromTeams();
          }
        }
      } catch (_) {
        // Оставляем уже загруженные данные игры
      }
    },

    closeLineupsView() {
      this.lineupsOpen = false;
      this._syncSidePlayersFromTeams();
    },

    getPlayerTeamId(playerId) {
      const pid = String(playerId);
      const found = this.teams.find((t) =>
        (t.players || []).some((p) => String(p.id) === pid)
      );
      return found ? String(found.id) : "";
    },

    assignPlayerToTeam(playerId, targetTeamId) {
      const pid = String(playerId);
      const playerObj = this.signedUpPlayers.find((p) => String(p.id) === pid);
      if (!playerObj) return;

      const targetTeam = this.teams.find((t) => String(t.id) === String(targetTeamId));
      const targetName = targetTeam ? targetTeam.name : "Без команды";
      this._recordHistory(`Игрок ${playerObj.name} → ${targetName}`);

      this.teams = this.teams.map((t) => {
        const filtered = (t.players || []).filter((p) => String(p.id) !== pid);
        if (targetTeam && String(t.id) === String(targetTeam.id)) {
          return {
            ...t,
            players: [...filtered, { ...playerObj }],
          };
        }
        return { ...t, players: filtered };
      });

      this._syncSidePlayersFromTeams();
    },

    removePlayerFromTeam(teamId, playerId) {
      const pid = String(playerId);
      const team = this.teams.find((t) => String(t.id) === String(teamId));
      const playerObj = (team?.players || []).find((p) => String(p.id) === pid);
      if (playerObj) {
        this._recordHistory(`Убран из ${team.name}: ${playerObj.name}`);
      }
      this.teams = this.teams.map((t) => {
        if (String(t.id) !== String(teamId)) return t;
        return {
          ...t,
          players: (t.players || []).filter((p) => String(p.id) !== pid),
        };
      });
      this._syncSidePlayersFromTeams();
    },

    onTeamChange(side, teamId) {
      const team = this.teams.find((t) => String(t.id) === String(teamId));
      const teamName = team?.name || "—";
      this._recordHistory(
        side === "left" ? `Левая команда: ${teamName}` : `Правая команда: ${teamName}`
      );
      if (side === "left") {
        this.leftPlayers = this._extractTeamPlayers(teamId);
        this.selectedLeftPlayerId = "";
      } else {
        this.rightPlayers = this._extractTeamPlayers(teamId);
        this.selectedRightPlayerId = "";
      }
    },

    onPlayerClick(side, player) {
      if (!player) return;
      const pid = String(player.id);
      if (side === "left") {
        this.selectedLeftPlayerId = pid;
        this.leftPlayers = this.leftPlayers.map((item) =>
          String(item.id) === pid
            ? { ...item, actionsCount: Number(item.actionsCount || 0) + 1 }
            : item
        );
      } else {
        this.selectedRightPlayerId = pid;
        this.rightPlayers = this.rightPlayers.map((item) =>
          String(item.id) === pid
            ? { ...item, actionsCount: Number(item.actionsCount || 0) + 1 }
            : item
        );
      }
      this._recordHistory(`Активность (${side === "left" ? "левая" : "правая"}): ${player.name}`);
    },

    substitutePlayer(side) {
      const isLeft = side === "left";
      const selectedId = isLeft ? this.selectedLeftPlayerId : this.selectedRightPlayerId;
      if (!selectedId) return;

      const list = isLeft ? this.leftPlayers : this.rightPlayers;
      const idx = list.findIndex((p) => String(p.id) === String(selectedId));
      if (idx === -1) return;

      const currentPlayer = list[idx];
      const replacementName = window.prompt(
        `Заменить игрока "${currentPlayer.name}" на:`,
        ""
      );
      if (!replacementName || !replacementName.trim()) return;

      this._recordHistory(
        `Замена (${isLeft ? "левая" : "правая"}): ${currentPlayer.name} → ${replacementName.trim()}`
      );
      list[idx] = {
        ...currentPlayer,
        id: `${currentPlayer.id}-sub-${Date.now()}`,
        name: replacementName.trim(),
        actionsCount: 0,
      };
      if (isLeft) {
        this.selectedLeftPlayerId = String(list[idx].id);
      } else {
        this.selectedRightPlayerId = String(list[idx].id);
      }
    },

    startSwipe(event, side) {
      this._swipeStartX = event.clientX;
      this._swipeSide = side;
    },

    endSwipe(event, side) {
      if (this._swipeStartX === null || this._swipeSide !== side) return;
      const deltaX = event.clientX - this._swipeStartX;
      this._swipeStartX = null;
      this._swipeSide = null;

      const threshold = 24;
      if (Math.abs(deltaX) < threshold) return;

      const delta = deltaX > 0 ? 1 : -1;
      if (side === "left") {
        const next = Math.max(0, this.leftScore + delta);
        if (next === this.leftScore) return;
        this._recordHistory(`Счёт левой команды: ${this.leftScore} → ${next}`);
        this.leftScore = next;
      } else {
        const next = Math.max(0, this.rightScore + delta);
        if (next === this.rightScore) return;
        this._recordHistory(`Счёт правой команды: ${this.rightScore} → ${next}`);
        this.rightScore = next;
      }
    },

    async createAndStartGame() {
      const startLeft = Math.max(0, Number(this.presetLeftScore) || 0);
      const startRight = Math.max(0, Number(this.presetRightScore) || 0);
      this._recordHistory(`Заведена новая партия со счётом ${startLeft}:${startRight}`);
      this.leftScore = startLeft;
      this.rightScore = startRight;
      this.gameFinished = false;

      const gameDayId = getGameEntityId(this.currentGame) || this.selectedGameId;
      if (!gameDayId) return;
      try {
        await settingsGateway.createSubGame(gameDayId, {
          left_team_id: this.leftTeamId || null,
          right_team_id: this.rightTeamId || null,
          left_score: startLeft,
          right_score: startRight,
        });
      } catch (_) {
        // Локальный старт партии остаётся активным даже при ошибке сохранения
      }
    },

    async finishGame() {
      if (this.gameFinished) return;
      this._recordHistory(`Игра завершена (${this.leftScore}:${this.rightScore})`);
      this.gameFinished = true;

      const gameId = getGameEntityId(this.currentGame) || this.selectedGameId;
      if (!gameId) return;
      try {
        await settingsGateway.updateGame(gameId, {
          status: "finished",
          is_finished: true,
          left_score: this.leftScore,
          right_score: this.rightScore,
        });
      } catch (_) {
        // Игнорируем ошибку сохранения при оффлайн/частичном API
      }
    },

    backToSelector() {
      this._swipeStartX = null;
      this._swipeSide = null;
      this.lineupsOpen = false;
      this.pickerOpen = true;
      this.step = "select";
    },
  };
}

export function registerLiveGameAlpineData() {
  if (liveGameComponentRegistered) return;
  liveGameComponentRegistered = true;
  registerAlpineComponent("liveGameController", liveGameController);
}

registerLiveGameAlpineData();