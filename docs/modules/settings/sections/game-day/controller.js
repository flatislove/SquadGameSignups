import { store } from "../../../../app/store.js";
import { gamesApi } from "./api.js";
import { formatDate, formatMoney, formatTimeRange } from "../../../../shared/lib/format.js";
import { canEditGame, canManageGroup, isAuthenticated } from "../../../../shared/lib/permissions.js";
import {
  normalizeSubGame,
  normalizeGameActivity,
  extractSubGamesList,
  extractActivitiesFromSubGame,
  requestSubGames,
  requestSaveSubGame,
  requestDeleteSubGame,
  requestSaveSubGameActivity,
  requestDeleteSubGameActivity,
} from "./helpers.js";

function isCompletedStatus(status) {
  const s = String(status || "").trim().toLowerCase();
  return (
    s === "finished" ||
    s === "completed" ||
    s === "closed" ||
    s === "завершена" ||
    s === "завершен"
  );
}

export function formatDayStatusLabel(gameDay) {
  if (gameDay?.closed || gameDay?.is_closed || isCompletedStatus(gameDay?.status)) {
    return "Завершена";
  }
  return "Активна";
}

export function dayStatusBadgeClass(gameDay) {
  return formatDayStatusLabel(gameDay) === "Завершена"
    ? "text-bg-secondary"
    : "text-bg-success";
}

export function registerGamesComponent(payload) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  alpine.data("gamesView", () => ({
    chatId: payload.chatId ?? null,
    canManage: Boolean(payload.canManage),
    canSignupBase: Boolean(payload.canSignupBase),
    loading: payload.loading ?? false,
    errorMessage: payload.errorMessage || "",
    statusMessage: "",
    creating: false,
    showCreateForm: Boolean(payload.canManage && payload.chatId),
    games: Array.isArray(payload.games) ? payload.games : [],
    selectedDayId: null,
    subGames: [],
    selectedSubGameId: null,
    subGameActivities: [],
    loadingActivities: false,
    subGameForm: {
      editingId: null,
      title: "",
      score: "",
    },
    savingSubGame: false,
    deletingSubGameId: null,
    activityForm: {
      editingId: null,
      playerName: "",
      title: "",
      points: 1,
    },
    savingActivity: false,
    deletingActivityId: null,
    _unsubscribeStore: null,
    form: {
      date: "",
      start_time: "19:00",
      end_time: "22:00",
      entry_fee: 0,
      player_limit: 18,
    },

    formatDate,
    formatTimeRange,
    formatMoney,
    formatDayStatusLabel,
    dayStatusBadgeClass,

    get selectedDay() {
      if (this.selectedDayId === null) return null;
      return this.games.find((g) => String(g.id) === String(this.selectedDayId)) || null;
    },

    get selectedSubGame() {
      if (this.selectedSubGameId === null) return null;
      return this.subGames.find((m) => String(m.id) === String(this.selectedSubGameId)) || null;
    },

    syncFromStore() {
      const st = store.getState();
      const nextChatId = st.chatId ?? null;
      const chatChanged = nextChatId !== this.chatId;

      this.chatId = nextChatId;
      this.canManage = canManageGroup(st.user);
      this.canSignupBase = isAuthenticated(st.user);
      this.showCreateForm = Boolean(this.canManage && this.chatId);

      if (
        (chatChanged && st.route === "games") ||
        (this.chatId && !this.loading && (!Array.isArray(this.games) || this.games.length === 0))
      ) {
        if (chatChanged) {
          this.selectedDayId = null;
          this.selectedSubGameId = null;
          this.subGames = [];
          this.subGameActivities = [];
        }
        void this.reloadGames();
      }
    },

    init() {
      this.syncFromStore();
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
      }
      this._unsubscribeStore = store.subscribe(() => {
        this.syncFromStore();
      });
      if (!this.loading && (!Array.isArray(this.games) || this.games.length === 0)) {
        void this.reloadGames();
      }
    },

    destroy() {
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
        this._unsubscribeStore = null;
      }
    },

    handleStepBack(event) {
      if (this.selectedSubGameId !== null) {
        event?.preventDefault?.();
        this.backToSubGames();
        return;
      }
      if (this.selectedDayId !== null) {
        event?.preventDefault?.();
        this.backToGameDays();
      }
    },

    async reloadGames() {
      this.loading = true;
      this.errorMessage = "";
      try {
        const currentChatId = store.getState().chatId ?? this.chatId;
        this.chatId = currentChatId;

        const data = await gamesApi.listGames(currentChatId);
        const list = Array.isArray(data?.games) ? data.games : [];
        const currentUser = store.getState().user;
        this.games = list.map((g) => ({
          ...g,
          _canEdit: canEditGame(currentUser, g),
        }));

        if (this.selectedDayId !== null) {
          const day = this.selectedDay;
          if (day) {
            this.subGames = extractSubGamesList(day);
          }
        }
      } catch (err) {
        this.errorMessage = err?.message || "ошибка сети";
      } finally {
        this.loading = false;
      }
    },

    async createGame() {
      const currentChatId = store.getState().chatId ?? this.chatId;
      if (!currentChatId || !this.form.date || this.creating) return;

      this.creating = true;
      this.errorMessage = "";
      try {
        await gamesApi.createGame({
          chat_id: currentChatId,
          date: String(this.form.date),
          start_time: String(this.form.start_time || "19:00"),
          end_time: String(this.form.end_time || "22:00"),
          entry_fee: Number(this.form.entry_fee || 0),
          player_limit: Number(this.form.player_limit || 18),
        });
        store.setInfo("Игровой день создан");
        this.form.date = "";
        await this.reloadGames();
      } catch (err) {
        store.setError(err?.message || "Не удалось создать игру");
      } finally {
        this.creating = false;
      }
    },

    async openGameDay(gameDay) {
      if (!gameDay) return;
      this.errorMessage = "";
      this.statusMessage = "";
      this.selectedDayId = String(gameDay.id);
      this.selectedSubGameId = null;
      this.subGameActivities = [];
      this.resetSubGameForm();
      this.resetActivityForm();

      const fromApi = await requestSubGames(gameDay.id, this.chatId);
      if (Array.isArray(fromApi) && fromApi.length > 0) {
        this.subGames = fromApi.map((item, idx) => normalizeSubGame(item, idx));
      } else {
        this.subGames = extractSubGamesList(gameDay);
      }
    },

    backToGameDays() {
      this.selectedDayId = null;
      this.selectedSubGameId = null;
      this.subGames = [];
      this.subGameActivities = [];
      this.errorMessage = "";
      this.statusMessage = "";
      this.resetSubGameForm();
      this.resetActivityForm();
    },

    startEditSubGame(subGame) {
      if (!subGame) return;
      this.subGameForm = {
        editingId: subGame.id,
        title: subGame.title,
        score: subGame.score,
      };
      this.errorMessage = "";
      this.statusMessage = "";
    },

    resetSubGameForm() {
      this.subGameForm = {
        editingId: null,
        title: "",
        score: "",
      };
    },

    _syncDaySubGamesInState() {
      if (this.selectedDayId === null) return;
      this.games = this.games.map((g) => {
        if (String(g.id) !== String(this.selectedDayId)) return g;
        return {
          ...g,
          sub_games: this.subGames.map((m) => m.raw || m),
        };
      });
    },

    async saveSubGame() {
      if (this.selectedDayId === null || this.savingSubGame) return;
      const title = String(this.subGameForm.title || "").trim();
      if (!title) {
        this.errorMessage = "Укажите название игры";
        return;
      }

      const score = String(this.subGameForm.score || "").trim();
      const isEditing = Boolean(this.subGameForm.editingId);
      const editId = this.subGameForm.editingId;
      this.savingSubGame = true;
      this.errorMessage = "";
      this.statusMessage = "";

      try {
        const saved = await requestSaveSubGame(
          this.selectedDayId,
          editId,
          { title, score },
          this.chatId
        );
        const normalized = normalizeSubGame(
          { id: saved?.id ?? editId ?? `sub_${Date.now()}`, title, score, ...saved },
          this.subGames.length
        );

        if (isEditing) {
          this.subGames = this.subGames.map((m) =>
            String(m.id) === String(editId)
              ? { ...normalized, raw: { ...(m.raw || {}), ...(saved || {}), title, score } }
              : m
          );
          this.statusMessage = "Игра обновлена";
        } else {
          this.subGames = [...this.subGames, normalized];
          this.statusMessage = "Игра добавлена";
        }
        this._syncDaySubGamesInState();
        this.resetSubGameForm();
      } catch (err) {
        this.errorMessage = err?.message || "Не удалось сохранить игру";
      } finally {
        this.savingSubGame = false;
      }
    },

    async deleteSubGame(subGame) {
      if (!subGame || this.selectedDayId === null || this.deletingSubGameId) return;
      this.deletingSubGameId = String(subGame.id);
      this.errorMessage = "";
      this.statusMessage = "";

      try {
        await requestDeleteSubGame(this.selectedDayId, subGame.id, this.chatId);
        this.subGames = this.subGames.filter((m) => String(m.id) !== String(subGame.id));
        if (String(this.selectedSubGameId) === String(subGame.id)) {
          this.backToSubGames();
        }
        if (String(this.subGameForm.editingId) === String(subGame.id)) {
          this.resetSubGameForm();
        }
        this._syncDaySubGamesInState();
        this.statusMessage = "Игра удалена";
      } catch (err) {
        this.errorMessage = err?.message || "Не удалось удалить игру";
      } finally {
        this.deletingSubGameId = null;
      }
    },

    async openSubGame(subGame) {
      if (!subGame || this.selectedDayId === null) return;
      this.errorMessage = "";
      this.statusMessage = "";
      this.selectedSubGameId = String(subGame.id);
      this.subGameActivities = extractActivitiesFromSubGame(subGame);
      this.resetActivityForm();

      if (typeof gamesApi.listMatchActivities === "function") {
        this.loadingActivities = true;
        try {
          const res = await gamesApi.listMatchActivities(
            this.selectedDayId,
            subGame.id,
            this.chatId
          );
          const rawList = Array.isArray(res)
            ? res
            : Array.isArray(res?.activities)
              ? res.activities
              : Array.isArray(res?.items)
                ? res.items
                : null;
          if (Array.isArray(rawList) && rawList.length > 0) {
            this.subGameActivities = rawList.map((item, idx) => normalizeGameActivity(item, idx));
            this._syncSubGameActivitiesInState();
          }
        } catch {
          // Оставляем локально извлечённые активности, если отдельный эндпоинт списка не используется
        } finally {
          this.loadingActivities = false;
        }
      }
    },

    backToSubGames() {
      this.selectedSubGameId = null;
      this.subGameActivities = [];
      this.errorMessage = "";
      this.statusMessage = "";
      this.resetActivityForm();
    },

    startEditActivity(act) {
      if (!act) return;
      this.activityForm = {
        editingId: act.id,
        playerName: act.playerName,
        title: act.title,
        points: act.points,
      };
      this.errorMessage = "";
      this.statusMessage = "";
    },

    resetActivityForm() {
      this.activityForm = {
        editingId: null,
        playerName: "",
        title: "",
        points: 1,
      };
    },

    _syncSubGameActivitiesInState() {
      if (this.selectedSubGameId === null) return;
      const rawActs = this.subGameActivities.map((a) => ({
        id: a.id,
        title: a.title,
        player_name: a.playerName,
        points: a.points,
      }));
      this.subGames = this.subGames.map((m) =>
        String(m.id) === String(this.selectedSubGameId)
          ? { ...m, raw: { ...(m.raw || {}), activities: rawActs } }
          : m
      );
      this._syncDaySubGamesInState();
    },

    async saveActivity() {
      if (this.selectedDayId === null || this.selectedSubGameId === null || this.savingActivity) {
        return;
      }
      const title = String(this.activityForm.title || "").trim();
      const playerName = String(this.activityForm.playerName || "").trim();
      const points = Number(this.activityForm.points ?? 1);

      if (!title) {
        this.errorMessage = "Укажите название активности";
        return;
      }

      const isEditing = Boolean(this.activityForm.editingId);
      const editId = this.activityForm.editingId;
      this.savingActivity = true;
      this.errorMessage = "";
      this.statusMessage = "";

      const payload = {
        title,
        player_name: playerName,
        points: Number.isFinite(points) ? points : 1,
      };

      try {
        const saved = await requestSaveSubGameActivity(
          this.selectedDayId,
          this.selectedSubGameId,
          editId,
          payload,
          this.chatId
        );
        const normalized = normalizeGameActivity(
          { id: saved?.id ?? editId ?? `act_${Date.now()}`, ...payload, ...saved },
          this.subGameActivities.length
        );

        if (isEditing) {
          this.subGameActivities = this.subGameActivities.map((a) =>
            String(a.id) === String(editId) ? normalized : a
          );
          this.statusMessage = "Активность обновлена";
        } else {
          this.subGameActivities = [...this.subGameActivities, normalized];
          this.statusMessage = "Активность добавлена";
        }
        this._syncSubGameActivitiesInState();
        this.resetActivityForm();
      } catch (err) {
        this.errorMessage = err?.message || "Не удалось сохранить активность";
      } finally {
        this.savingActivity = false;
      }
    },

    async deleteActivity(act) {
      if (
        !act ||
        this.selectedDayId === null ||
        this.selectedSubGameId === null ||
        this.deletingActivityId
      ) {
        return;
      }
      this.deletingActivityId = String(act.id);
      this.errorMessage = "";
      this.statusMessage = "";

      try {
        await requestDeleteSubGameActivity(
          this.selectedDayId,
          this.selectedSubGameId,
          act.id,
          this.chatId
        );
        this.subGameActivities = this.subGameActivities.filter(
          (a) => String(a.id) !== String(act.id)
        );
        if (String(this.activityForm.editingId) === String(act.id)) {
          this.resetActivityForm();
        }
        this._syncSubGameActivitiesInState();
        this.statusMessage = "Активность удалена";
      } catch (err) {
        this.errorMessage = err?.message || "Не удалось удалить активность";
      } finally {
        this.deletingActivityId = null;
      }
    },
  }));
}