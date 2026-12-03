import { store } from "../../app/store.js";
import { gamesApi } from "./api.js";
import { formatDate, formatMoney, formatTimeRange } from "../../shared/lib/format.js";
import { canEditGame, canManageGroup, isAuthenticated } from "../../shared/lib/permissions.js";
import { escapeHtml } from "../../shared/ui/layout.js";

function registerGamesComponent(payload) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  alpine.data("gamesView", () => ({
    chatId: payload.chatId ?? null,
    canManage: Boolean(payload.canManage),
    canSignupBase: Boolean(payload.canSignupBase),
    loading: payload.loading ?? false,
    errorMessage: payload.errorMessage || "",
    creating: false,
    showCreateForm: Boolean(payload.canManage && payload.chatId),
    signedUpMap: {},
    pendingSignupMap: {},
    signupCounts: {},
    games: Array.isArray(payload.games) ? payload.games : [],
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

    syncFromStore() {
      const st = store.getState();
      const nextChatId = st.chatId ?? null;
      const chatChanged = nextChatId !== this.chatId;

      this.chatId = nextChatId;
      this.canManage = canManageGroup(st.user);
      this.canSignupBase = isAuthenticated(st.user);
      this.showCreateForm = Boolean(this.canManage && this.chatId);

      if (chatChanged && st.route === "games") {
        this.reloadGames();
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
    },

    destroy() {
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
        this._unsubscribeStore = null;
      }
    },

    canSignup(game) {
      return this.canSignupBase && game?.status !== "cancelled";
    },

    isSignedUp(gameId) {
      return Boolean(this.signedUpMap[String(gameId)]);
    },

    isSigningUp(gameId) {
      return Boolean(this.pendingSignupMap[String(gameId)]);
    },

    signupText(game) {
      const count = this.signupCounts[String(game.id)];
      if (typeof count === "number") {
        return `Записано игроков: ${count}`;
      }
      return `Лимит игроков: ${game.player_limit ?? "-"}`;
    },

    statusBadgeClass(status) {
      if (status === "cancelled") return "text-bg-danger";
      if (status === "finished" || status === "completed") return "text-bg-secondary";
      return "text-bg-info";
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

    async signup(gameId) {
      const key = String(gameId ?? "");
      if (!key || this.isSignedUp(key) || this.isSigningUp(key)) return;
      const currentUser = store.getState().user;

      this.pendingSignupMap = { ...this.pendingSignupMap, [key]: true };
      try {
        await gamesApi.upsertSignup({
          game_id: gameId,
          telegram_id: currentUser?.id,
          status: "going",
        });
        this.signedUpMap = { ...this.signedUpMap, [key]: true };

        const signupsRes = await gamesApi.listSignups(gameId).catch(() => null);
        if (Array.isArray(signupsRes?.signups)) {
          this.signupCounts = {
            ...this.signupCounts,
            [key]: signupsRes.signups.length,
          };
        }
      } catch (err) {
        store.setError(err?.message || "Не удалось записаться на игру");
      } finally {
        const nextPending = { ...this.pendingSignupMap };
        delete nextPending[key];
        this.pendingSignupMap = nextPending;
      }
    },

    openMatches(game) {
      store.setState({
        gameId: game.id,
        chatId: Number(game?.chat_id) || store.getState().chatId,
        route: "matches",
      });
    },
  }));
}

export async function renderGamesView(container) {
  const targetContainer = container || document.getElementById("route-content");
  if (!targetContainer) return;

  const state = store.getState();
  const { chatId, user } = state;

  targetContainer.innerHTML = `
    <div class="container px-0">
      <div class="d-flex align-items-center justify-content-between mb-3">
        <h3 class="h4 fw-bold mb-0">Игровые дни</h3>
      </div>
      <div class="card bg-body-tertiary border rounded-4">
        <div class="card-body d-flex align-items-center gap-2 text-body-secondary">
          <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
          <span>Загрузка...</span>
        </div>
      </div>
    </div>
  `;

  let games = [];
  let loadError = "";

  try {
    const data = await gamesApi.listGames(chatId);
    games = Array.isArray(data?.games) ? data.games : [];
  } catch (err) {
    loadError = err?.message || "ошибка сети";
  }

  const enrichedGames = games.map((g) => ({
    ...g,
    _canEdit: canEditGame(user, g),
  }));

  registerGamesComponent({
    chatId,
    canManage: canManageGroup(user),
    canSignupBase: isAuthenticated(user),
    loading: false,
    errorMessage: loadError,
    games: enrichedGames,
  });

  if (loadError) {
    targetContainer.innerHTML = `
      <div class="container px-0">
        <h3 class="h4 fw-bold mb-3">Игровые дни</h3>
        <div class="alert alert-danger border rounded-4 mb-0" role="alert">
          Не удалось загрузить игры: ${escapeHtml(loadError)}
        </div>
      </div>
    `;
    return;
  }

  targetContainer.innerHTML = `
    <div class="container px-0 d-flex flex-column gap-3" x-data="gamesView()" x-init="init()">
      <div class="d-flex align-items-center justify-content-between gap-2">
        <h3 class="h4 fw-bold mb-0">Игровые дни</h3>
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          @click="reloadGames()"
          :disabled="loading"
        >
          <span x-show="loading" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
          <span>Обновить</span>
        </button>
      </div>

      <template x-if="showCreateForm">
        <form class="card bg-body-tertiary border rounded-4" @submit.prevent="createGame()">
          <div class="card-header bg-transparent border-bottom pt-3 pb-2">
            <h4 class="h6 fw-bold mb-0">Новый игровой день</h4>
          </div>
          <div class="card-body">
            <div class="row g-2 align-items-end">
              <div class="col-12 col-sm-6 col-md-4">
                <label class="form-label small text-body-secondary mb-1">Дата</label>
                <input type="date" class="form-control form-control-sm" x-model="form.date" required />
              </div>
              <div class="col-6 col-sm-3 col-md-2">
                <label class="form-label small text-body-secondary mb-1">Начало</label>
                <input type="time" class="form-control form-control-sm" x-model="form.start_time" required />
              </div>
              <div class="col-6 col-sm-3 col-md-2">
                <label class="form-label small text-body-secondary mb-1">Конец</label>
                <input type="time" class="form-control form-control-sm" x-model="form.end_time" required />
              </div>
              <div class="col-6 col-sm-4 col-md-2">
                <label class="form-label small text-body-secondary mb-1">Взнос</label>
                <input type="number" min="0" step="100" class="form-control form-control-sm" x-model.number="form.entry_fee" placeholder="Взнос" />
              </div>
              <div class="col-6 col-sm-4 col-md-2">
                <label class="form-label small text-body-secondary mb-1">Лимит</label>
                <input type="number" min="1" max="60" class="form-control form-control-sm" x-model.number="form.player_limit" placeholder="Лимит" />
              </div>
              <div class="col-12 col-sm-4 col-md-12 d-flex justify-content-end pt-1">
                <button type="submit" class="btn btn-primary btn-sm px-4" :disabled="creating">
                  <span x-show="creating" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                  <span>Создать</span>
                </button>
              </div>
            </div>
          </div>
        </form>
      </template>

      <template x-if="!loading && errorMessage">
        <div class="alert alert-danger border rounded-4 mb-0" role="alert">
          Не удалось загрузить игры: <span x-text="errorMessage"></span>
        </div>
      </template>

      <template x-if="!loading && !errorMessage && games.length === 0">
        <div class="card bg-body-tertiary border rounded-4">
          <div class="card-body text-center text-body-secondary py-4">
            Игры не найдены
          </div>
        </div>
      </template>

      <div class="d-flex flex-column gap-2" x-show="!loading && !errorMessage && games.length > 0">
        <template x-for="g in games" :key="String(g.id)">
          <div class="card bg-body-tertiary border rounded-4">
            <div class="card-body d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3 py-3">
              <div>
                <div class="d-flex flex-wrap align-items-center gap-2 mb-1">
                  <strong x-text="formatDate(g.date)"></strong>
                  <span class="text-body-secondary small" x-text="formatTimeRange(g.start_time, g.end_time)"></span>
                  <span class="badge" :class="statusBadgeClass(g.status)" x-text="g.status"></span>
                  <span class="badge text-bg-success" x-show="g._canEdit">Редактор</span>
                </div>
                <div class="small text-body-secondary" x-text="signupText(g)"></div>
              </div>

              <div class="d-flex flex-wrap align-items-center gap-2">
                <span class="text-body-secondary small me-1" x-text="formatMoney(g.entry_fee)"></span>
                <button
                  type="button"
                  class="btn btn-sm"
                  :class="isSignedUp(g.id) ? 'btn-success' : 'btn-outline-secondary'"
                  x-show="canSignup(g)"
                  :disabled="isSignedUp(g.id) || isSigningUp(g.id)"
                  @click="signup(g.id)"
                >
                  <span x-show="isSigningUp(g.id)" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                  <span x-text="isSignedUp(g.id) ? 'Записан' : 'Записаться'"></span>
                </button>
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  @click="openMatches(g)"
                >
                  К матчам
                </button>
              </div>
            </div>
          </div>
        </template>
      </div>
    </div>
  `;
}