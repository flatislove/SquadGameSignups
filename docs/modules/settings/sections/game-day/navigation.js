import { store } from "../../../../app/store.js";
import { normalizeGames } from "./helpers.js";

function ensureArray(val) {
  return Array.isArray(val) ? val : [];
}

export function createNavigationMethods() {
  return {
    get selectedDay() {
      if (this.selectedGameDayId === null || this.selectedGameDayId === undefined) return null;
      return ensureArray(this.games).find((g) => g?._gid === String(this.selectedGameDayId)) || null;
    },

    get selectedDayTitle() {
      if (!this.selectedDay) return "";
      return (
        this.selectedDay.title ||
        this.selectedDay.name ||
        this.selectedDay.date ||
        `Игровой день #${this.selectedGameDayId}`
      );
    },

    get dayGames() {
      if (!this.selectedDay || !Array.isArray(this.selectedDay._matches)) return [];
      return this.selectedDay._matches;
    },

    get selectedGame() {
      if (this.selectedGameId === null || this.selectedGameId === undefined) return null;
      return (
        ensureArray(this.dayGames).find((m) => String(m?.id) === String(this.selectedGameId)) || null
      );
    },

    get selectedGameTitle() {
      if (!this.selectedGame) return "";
      return this.selectedGame.title || `Игра #${this.selectedGame.id}`;
    },

    get gameActivities() {
      if (!this.selectedGame || !Array.isArray(this.selectedGame.activities)) return [];
      return this.selectedGame.activities;
    },

    get activeGames() {
      return ensureArray(this.games).filter((g) => !g?._closed);
    },

    get closedGames() {
      return ensureArray(this.games).filter((g) => Boolean(g?._closed));
    },

    get activeMatch() {
      if (!this.selectedDay || !this.activeMatchId) return null;
      return (
        ensureArray(this.selectedDay._matches).find(
          (m) => String(m?.id) === String(this.activeMatchId)
        ) || null
      );
    },

    _refreshCatalogsFromStore() {
      const latest = store?.getState?.() || {};
      const nextChatId = latest.chatId ?? latest.chat_id;
      if (nextChatId !== undefined && nextChatId !== null && nextChatId !== "") {
        this.chatId = nextChatId;
      }
      if (Array.isArray(latest.activities)) {
        this.availableActivities = latest.activities;
      }
      if (Array.isArray(latest.players)) {
        this.availablePlayers = latest.players;
      }
    },

    _refreshMatchMeta(match) {
      const timeRange = [match.startTime, match.endTime].filter(Boolean).join(" – ");
      const actCount = Array.isArray(match.activities) ? match.activities.length : 0;
      const parts = [
        timeRange || this.selectedDay?.date || "",
        match.scoreText ? `Счёт: ${match.scoreText}` : "",
        `${actCount} акт.`,
      ].filter(Boolean);
      const statusText =
        match.status === "closed" || match.status === "finished" ? "Завершена" : "Активна";
      return {
        ...match,
        statusText,
        meta: parts.join(" · "),
      };
    },

    _syncGameInStoreAndList(updatedGame) {
      this.games = normalizeGames(
        ensureArray(this.games).map((g) => (g?._gid === updatedGame._gid ? updatedGame : g))
      );
      if (typeof store?.setState === "function") {
        const prev = store.getState() || {};
        const prevGames = Array.isArray(prev.games) ? prev.games : [];
        const nextGames = prevGames.map((g, idx) => {
          const gid = String(g?.id ?? g?.game_id ?? `game_${idx}`);
          if (gid !== updatedGame._gid) return g;
          return {
            ...g,
            ...updatedGame,
            matches: updatedGame._matches,
          };
        });
        store.setState({ games: nextGames });
      }
    },

    openGameDay(gid) {
      this.selectedGameDayId = String(gid);
      this.selectedGameId = null;
      this.level = 2;
      this.confirmCloseId = null;
      this.gameFormOpen = false;
      this.activityFormOpen = false;
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "open-gameday", gameId: gid },
        })
      );
    },

    backToGameDays() {
      this.selectedGameDayId = null;
      this.selectedGameId = null;
      this.level = 1;
      this.confirmCloseId = null;
      this.gameFormOpen = false;
      this.activityFormOpen = false;
      this.matchModalOpen = false;
      this.activitiesModalOpen = false;
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "back-to-gamedays" },
        })
      );
    },

    openGameActivities(match) {
      if (!match || match.id === undefined || match.id === null) return;
      this._refreshCatalogsFromStore();
      this.selectedGameId = String(match.id);
      this.level = 3;
      this.activityFormOpen = false;
      this.activityFormError = "";
    },

    backToDayGames() {
      this.selectedGameId = null;
      this.level = 2;
      this.activityFormOpen = false;
      this.activityFormError = "";
    },

    askCloseGame(gid) {
      this.confirmCloseId = String(gid);
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "ask-close-game", gameId: gid },
        })
      );
    },

    cancelCloseGame() {
      this.confirmCloseId = null;
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "cancel-close-game" },
        })
      );
    },

    confirmCloseGame(gid) {
      const targetId = String(gid);
      const currentList = ensureArray(this.games);
      const current = currentList.find((g) => g?._gid === targetId);
      if (current) {
        this._syncGameInStoreAndList({
          ...current,
          _closed: true,
          closed: true,
          is_closed: true,
          status: "closed",
        });
      } else {
        this.games = normalizeGames(
          currentList.map((g) => {
            if (g?._gid !== targetId) return g;
            return {
              ...g,
              _closed: true,
              closed: true,
              is_closed: true,
              status: "closed",
            };
          })
        );
      }
      this.confirmCloseId = null;
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "confirm-close-game", gameId: gid },
        })
      );
    },

    handleStepBack(event) {
      if (this.matchModalOpen && !this.savingMatch) {
        event?.preventDefault?.();
        this.closeMatchModal?.();
        return;
      }
      if (this.activitiesModalOpen && !this.savingActivities) {
        event?.preventDefault?.();
        this.closeActivitiesModal?.();
        return;
      }
      if (this.activityFormOpen && !this.savingActivityForm) {
        event?.preventDefault?.();
        this.cancelActivityForm?.();
        return;
      }
      if (this.gameFormOpen && !this.savingGameForm) {
        event?.preventDefault?.();
        this.cancelGameForm?.();
        return;
      }
      if (this.level === 3) {
        event?.preventDefault?.();
        this.backToDayGames();
        return;
      }
      if (this.level === 2) {
        event?.preventDefault?.();
        this.backToGameDays();
      }
    },
  };
}