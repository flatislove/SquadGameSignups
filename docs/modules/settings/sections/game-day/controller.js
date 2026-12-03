import { apiRequest } from "../../../../shared/api/client.js";
import { store } from "../../../../app/store.js";
import {
  normalizeNullableId,
  normalizeActivitiesList,
  normalizeGames,
} from "./helpers.js";

export function createGameDaySectionFactory(getContext) {
  return () => {
    const { draft, state } = getContext();
    const initialDraft = draft?.gameDay && typeof draft.gameDay === "object" ? draft.gameDay : {};
    const normalized = normalizeGames(state?.games);
    const catalogActivities = Array.isArray(state?.activities) ? state.activities : [];
    const catalogPlayers = Array.isArray(state?.players) ? state.players : [];

    return {
      selectedGameDayId: normalizeNullableId(initialDraft.selectedGameDayId),
      confirmCloseId: normalizeNullableId(initialDraft.confirmCloseId),
      games: normalized,
      availableActivities: catalogActivities,
      availablePlayers: catalogPlayers,

      // Попап редактирования матча
      matchModalOpen: false,
      editingMatchId: null,
      matchTitle: "",
      matchStartTime: "",
      matchEndTime: "",
      matchScore: "",
      matchStatus: "active",
      matchError: "",
      savingMatch: false,

      // Попап редактирования активностей матча
      activitiesModalOpen: false,
      activeMatchId: null,
      matchActivitiesDraft: [],
      newActivityTitle: "",
      newActivityPlayer: "",
      newActivityPoints: 1,
      activitiesError: "",
      savingActivities: false,

      get selectedDay() {
        if (this.selectedGameDayId === null) return null;
        return this.games.find((g) => g._gid === String(this.selectedGameDayId)) || null;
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

      get activeGames() {
        return this.games.filter((g) => !g._closed);
      },

      get closedGames() {
        return this.games.filter((g) => g._closed);
      },

      get activeMatch() {
        if (!this.selectedDay || !this.activeMatchId) return null;
        return (
          (this.selectedDay._matches || []).find(
            (m) => String(m.id) === String(this.activeMatchId)
          ) || null
        );
      },

      _refreshCatalogsFromStore() {
        const latest = store?.getState?.() || {};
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
          match.status === "closed" || match.status === "finished" ? "Завершён" : "Активен";
        return {
          ...match,
          statusText,
          meta: parts.join(" · "),
        };
      },

      _syncGameInStoreAndList(updatedGame) {
        this.games = normalizeGames(
          this.games.map((g) => (g._gid === updatedGame._gid ? updatedGame : g))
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
        this.confirmCloseId = null;
        window.dispatchEvent(
          new CustomEvent("settings:action", {
            detail: { action: "open-gameday", gameId: gid },
          })
        );
      },

      backToGameDays() {
        this.selectedGameDayId = null;
        this.confirmCloseId = null;
        this.matchModalOpen = false;
        this.activitiesModalOpen = false;
        window.dispatchEvent(
          new CustomEvent("settings:action", {
            detail: { action: "back-to-gamedays" },
          })
        );
      },

      handleStepBack(event) {
        if (this.matchModalOpen && !this.savingMatch) {
          event?.preventDefault?.();
          this.closeMatchModal();
          return;
        }
        if (this.activitiesModalOpen && !this.savingActivities) {
          event?.preventDefault?.();
          this.closeActivitiesModal();
        }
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
        this.games = normalizeGames(
          this.games.map((g) => {
            if (g._gid !== targetId) return g;
            return {
              ...g,
              _closed: true,
              closed: true,
              is_closed: true,
              status: "closed",
            };
          })
        );
        this.confirmCloseId = null;
        window.dispatchEvent(
          new CustomEvent("settings:action", {
            detail: { action: "confirm-close-game", gameId: gid },
          })
        );
      },

      // --- Попап редактирования матча ---
      openEditMatchModal(match) {
        if (!match) return;
        this._refreshCatalogsFromStore();
        this.matchError = "";
        this.editingMatchId = String(match.id);
        this.matchTitle = match.title || "";
        this.matchStartTime = match.startTime || "";
        this.matchEndTime = match.endTime || "";
        this.matchScore = match.scoreText || "";
        this.matchStatus =
          match.status === "closed" || match.status === "finished" ? "closed" : "active";
        this.matchModalOpen = true;
      },

      closeMatchModal() {
        if (this.savingMatch) return;
        this.matchError = "";
        this.matchModalOpen = false;
        this.editingMatchId = null;
      },

      async saveMatchModal() {
        if (!this.selectedDay || !this.editingMatchId || this.savingMatch) return;
        const cleanTitle = String(this.matchTitle || "").trim();
        if (!cleanTitle) {
          this.matchError = "Укажите название матча";
          return;
        }
        if (
          this.matchStartTime &&
          this.matchEndTime &&
          String(this.matchEndTime) <= String(this.matchStartTime)
        ) {
          this.matchError = "Время окончания должно быть позже времени начала";
          return;
        }

        this.savingMatch = true;
        this.matchError = "";

        const payload = {
          title: cleanTitle,
          start_time: this.matchStartTime || null,
          end_time: this.matchEndTime || null,
          score: String(this.matchScore || "").trim(),
          status: this.matchStatus,
        };

        try {
          if (typeof apiRequest === "function") {
            try {
              await apiRequest(
                `/api/games/${encodeURIComponent(this.selectedDay._gid)}/matches/${encodeURIComponent(this.editingMatchId)}`,
                { method: "PATCH", body: payload }
              );
            } catch {
              // если отдельного роута матча нет, сохраняем через состояние игры
            }
          }

          const nextMatches = (this.selectedDay._matches || []).map((m) => {
            if (String(m.id) !== String(this.editingMatchId)) return m;
            return this._refreshMatchMeta({
              ...m,
              title: cleanTitle,
              startTime: this.matchStartTime || "",
              endTime: this.matchEndTime || "",
              scoreText: String(this.matchScore || "").trim(),
              status: this.matchStatus,
            });
          });

          this._syncGameInStoreAndList({
            ...this.selectedDay,
            _matches: nextMatches,
            matches: nextMatches,
          });

          this.matchModalOpen = false;
          this.editingMatchId = null;
        } catch (err) {
          this.matchError = err?.message || "Не удалось сохранить матч";
        } finally {
          this.savingMatch = false;
        }
      },

      // --- Попап редактирования активностей в матче ---
      openMatchActivitiesModal(match) {
        if (!match) return;
        this._refreshCatalogsFromStore();
        this.activitiesError = "";
        this.activeMatchId = String(match.id);
        this.matchActivitiesDraft = Array.isArray(match.activities)
          ? match.activities.map((a) => ({ ...a }))
          : [];
        this.newActivityTitle =
          this.availableActivities[0]?.title || this.availableActivities[0]?.name || "";
        this.newActivityPlayer = "";
        this.newActivityPoints = 1;
        this.activitiesModalOpen = true;
      },

      closeActivitiesModal() {
        if (this.savingActivities) return;
        this.activitiesError = "";
        this.activitiesModalOpen = false;
        this.activeMatchId = null;
        this.matchActivitiesDraft = [];
      },

      addMatchActivity() {
        const title = String(this.newActivityTitle || "").trim();
        if (!title) {
          this.activitiesError = "Укажите название активности";
          return;
        }
        this.activitiesError = "";
        const pts = Number(this.newActivityPoints);
        this.matchActivitiesDraft = [
          ...this.matchActivitiesDraft,
          {
            id: `act_${Date.now()}_${this.matchActivitiesDraft.length + 1}`,
            title,
            playerName: String(this.newActivityPlayer || "").trim(),
            points: Number.isFinite(pts) ? pts : 1,
          },
        ];
        this.newActivityPlayer = "";
        this.newActivityPoints = 1;
      },

      removeMatchActivity(activityId) {
        this.matchActivitiesDraft = this.matchActivitiesDraft.filter(
          (a) => String(a.id) !== String(activityId)
        );
      },

      async saveMatchActivities() {
        if (!this.selectedDay || !this.activeMatchId || this.savingActivities) return;
        this.savingActivities = true;
        this.activitiesError = "";

        const cleanActs = this.matchActivitiesDraft.map((a) => ({
          id: a.id,
          title: String(a.title || "").trim() || "Активность",
          player_name: String(a.playerName || "").trim(),
          points: Number(a.points) || 0,
        }));

        try {
          if (typeof apiRequest === "function") {
            try {
              await apiRequest(
                `/api/games/${encodeURIComponent(this.selectedDay._gid)}/matches/${encodeURIComponent(this.activeMatchId)}/activities`,
                { method: "PUT", body: { activities: cleanActs } }
              );
            } catch {
              // сохраняем в состояние игры при отсутствии отдельного эндпоинта
            }
          }

          const nextMatches = (this.selectedDay._matches || []).map((m) => {
            if (String(m.id) !== String(this.activeMatchId)) return m;
            return this._refreshMatchMeta({
              ...m,
              activities: normalizeActivitiesList(cleanActs),
            });
          });

          this._syncGameInStoreAndList({
            ...this.selectedDay,
            _matches: nextMatches,
            matches: nextMatches,
          });

          this.activitiesModalOpen = false;
          this.activeMatchId = null;
          this.matchActivitiesDraft = [];
        } catch (err) {
          this.activitiesError = err?.message || "Не удалось сохранить активности матча";
        } finally {
          this.savingActivities = false;
        }
      },
    };
  };
}