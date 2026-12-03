import { store } from "../../app/store.js";
import { playersApi } from "./api.js";
import { formatPlayerName, formatRating } from "../../shared/lib/format.js";
import { canManageGroup } from "../../shared/lib/permissions.js";
import { escapeHtml } from "../../shared/ui/layout.js";

function buildEnrichedPlayers(players, ratings) {
  const ratingsMap = new Map(ratings.map((r) => [String(r.player_id), r]));
  return players.map((p) => {
    const r = ratingsMap.get(String(p.id));
    const cleanUsername = p.telegram_username
      ? String(p.telegram_username).replace(/^@/, "").trim()
      : "";
    return {
      ...p,
      _displayName: formatPlayerName(p),
      _telegramText: cleanUsername ? `@${cleanUsername}` : "—",
      _muText: r ? formatRating(r.mu, 2) : "25.00",
      _wlText: r ? `${Number(r.wins || 0)}W / ${Number(r.losses || 0)}L` : "0W / 0L",
    };
  });
}

function parseTelegramId(raw) {
  const clean = String(raw ?? "").trim();
  if (!clean) return null;
  const num = Number(clean);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function registerPlayersComponent(payload) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  alpine.data("playersView", () => ({
    chatId: payload.chatId ?? null,
    canManage: Boolean(payload.canManage),
    loading: payload.loading ?? false,
    submitting: false,
    savingEdit: false,
    deletingId: null,
    ratingsWarning: payload.ratingsWarning || "",
    players: Array.isArray(payload.players) ? payload.players : [],
    editingId: null,
    editForm: {
      name: "",
      telegram_username: "",
      telegram_id: "",
    },
    _unsubscribeStore: null,
    form: {
      name: "",
      telegram_username: "",
      telegram_id: "",
    },

    init() {
      this.syncContext();
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
      }
      this._unsubscribeStore = store.subscribe(() => {
        this.syncContext({ reloadOnChatChange: true });
      });
    },

    destroy() {
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
        this._unsubscribeStore = null;
      }
    },

    syncContext({ reloadOnChatChange = false } = {}) {
      const st = store.getState();
      const nextChatId = st.chatId ?? null;
      const chatChanged = String(nextChatId) !== String(this.chatId);

      this.chatId = nextChatId;
      this.canManage = canManageGroup(st.user);

      if (reloadOnChatChange && chatChanged && st.route === "players") {
        this.editingId = null;
        this.reloadData();
      }
    },

    async reloadData() {
      this.syncContext();
      this.loading = true;
      this.ratingsWarning = "";
      try {
        const [playersRes, ratingsRes] = await Promise.allSettled([
          playersApi.listPlayers(this.chatId),
          this.chatId ? playersApi.listRatings(this.chatId) : Promise.resolve({ ratings: [] }),
        ]);

        if (playersRes.status === "rejected") {
          store.setError(playersRes.reason?.message || "Не удалось загрузить игроков");
          return;
        }

        const rawPlayers = Array.isArray(playersRes.value?.players)
          ? playersRes.value.players
          : [];
        const rawRatings =
          ratingsRes.status === "fulfilled" && Array.isArray(ratingsRes.value?.ratings)
            ? ratingsRes.value.ratings
            : [];

        this.ratingsWarning =
          ratingsRes.status === "rejected"
            ? `Рейтинг не загружен: ${ratingsRes.reason?.message || "ошибка"}`
            : "";
        this.players = buildEnrichedPlayers(rawPlayers, rawRatings);
      } finally {
        this.loading = false;
      }
    },

    async createPlayer() {
      this.syncContext();
      const cleanName = String(this.form.name || "").trim();
      if (!cleanName || !this.canManage || this.submitting) return;

      const username = String(this.form.telegram_username || "")
        .trim()
        .replace(/^@/, "");
      const parsedTelegramId = parseTelegramId(this.form.telegram_id);
      const activeChatId = store.getState().chatId ?? this.chatId;

      const payload = {
        name: cleanName,
        telegram_username: username || null,
        telegram_id: parsedTelegramId,
      };
      if (activeChatId) {
        payload.chat_id = activeChatId;
      }

      this.submitting = true;
      try {
        await playersApi.createPlayer(payload);
        store.setInfo("Игрок добавлен");
        this.form.name = "";
        this.form.telegram_username = "";
        this.form.telegram_id = "";
        await this.reloadData();
      } catch (err) {
        store.setError(err?.message || "Не удалось добавить игрока");
      } finally {
        this.submitting = false;
      }
    },

    startEdit(player) {
      if (!this.canManage || !player || player.id === undefined || player.id === null) return;
      this.editingId = player.id;
      this.editForm = {
        name: String(player.name || ""),
        telegram_username: player.telegram_username
          ? String(player.telegram_username).replace(/^@/, "").trim()
          : "",
        telegram_id:
          player.telegram_id !== undefined && player.telegram_id !== null
            ? String(player.telegram_id)
            : "",
      };
    },

    cancelEdit() {
      this.editingId = null;
      this.editForm = {
        name: "",
        telegram_username: "",
        telegram_id: "",
      };
    },

    async saveEdit(player) {
      if (!this.canManage || !player || this.savingEdit) return;
      const cleanName = String(this.editForm.name || "").trim();
      if (!cleanName) {
        store.setError("Укажите имя игрока");
        return;
      }

      const username = String(this.editForm.telegram_username || "")
        .trim()
        .replace(/^@/, "");
      const parsedTelegramId = parseTelegramId(this.editForm.telegram_id);
      const activeChatId = store.getState().chatId ?? this.chatId;

      const payload = {
        name: cleanName,
        telegram_username: username || null,
        telegram_id: parsedTelegramId,
      };
      if (activeChatId) {
        payload.chat_id = activeChatId;
      }

      this.savingEdit = true;
      try {
        await playersApi.updatePlayer(player.id, payload);
        store.setInfo("Данные игрока обновлены");
        this.editingId = null;
        await this.reloadData();
      } catch (err) {
        store.setError(err?.message || "Не удалось обновить игрока");
      } finally {
        this.savingEdit = false;
      }
    },

    async deletePlayer(player) {
      if (!this.canManage || !player || this.deletingId !== null) return;
      const playerId = player.id;
      if (playerId === undefined || playerId === null) return;

      const activeChatId = store.getState().chatId ?? this.chatId;
      this.deletingId = playerId;
      try {
        await playersApi.deletePlayer(playerId, activeChatId);
        if (String(this.editingId) === String(playerId)) {
          this.cancelEdit();
        }
        store.setInfo("Игрок удалён");
        await this.reloadData();
      } catch (err) {
        store.setError(err?.message || "Не удалось удалить игрока");
      } finally {
        this.deletingId = null;
      }
    },
  }));
}

export async function renderPlayersView(container) {
  const targetContainer = container || document.getElementById("route-content");
  if (!targetContainer) return;

  const { chatId, user } = store.getState();

  targetContainer.innerHTML = `
    <div class="container px-0">
      <div class="card bg-body-tertiary border rounded-4">
        <div class="card-body d-flex align-items-center gap-2 text-body-secondary">
          <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
          <span>Загрузка игроков и рейтинга...</span>
        </div>
      </div>
    </div>
  `;

  const [playersRes, ratingsRes] = await Promise.allSettled([
    playersApi.listPlayers(chatId),
    chatId ? playersApi.listRatings(chatId) : Promise.resolve({ ratings: [] }),
  ]);

  if (playersRes.status === "rejected") {
    targetContainer.innerHTML = `
      <div class="container px-0">
        <div class="alert alert-danger border rounded-4 mb-0" role="alert">
          Не удалось загрузить игроков: ${escapeHtml(playersRes.reason?.message || "ошибка сети")}
        </div>
      </div>
    `;
    return;
  }

  const rawPlayers = Array.isArray(playersRes.value?.players) ? playersRes.value.players : [];
  const rawRatings =
    ratingsRes.status === "fulfilled" && Array.isArray(ratingsRes.value?.ratings)
      ? ratingsRes.value.ratings
      : [];
  const ratingsWarning =
    ratingsRes.status === "rejected"
      ? `Рейтинг не загружен: ${ratingsRes.reason?.message || "ошибка"}`
      : "";

  registerPlayersComponent({
    chatId,
    canManage: canManageGroup(user),
    loading: false,
    ratingsWarning,
    players: buildEnrichedPlayers(rawPlayers, rawRatings),
  });

  targetContainer.innerHTML = `
    <div class="container px-0 d-flex flex-column gap-3" x-data="playersView()" x-init="init()">
      <div class="d-flex align-items-center justify-content-between gap-2">
        <h3 class="h4 fw-bold mb-0">Игроки и рейтинг</h3>
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          @click="reloadData()"
          :disabled="loading"
        >
          <span x-show="loading" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
          <span>Обновить</span>
        </button>
      </div>

      <template x-if="ratingsWarning">
        <div class="alert alert-warning border rounded-4 mb-0" role="alert" x-text="ratingsWarning"></div>
      </template>

      <template x-if="canManage">
        <form class="card bg-body-tertiary border rounded-4" @submit.prevent="createPlayer()">
          <div class="card-header bg-transparent border-bottom pt-3 pb-2">
            <h4 class="h6 fw-bold mb-0">Добавить игрока</h4>
          </div>
          <div class="card-body">
            <div class="row g-2 align-items-center">
              <div class="col-12 col-sm-5">
                <input
                  type="text"
                  class="form-control form-control-sm"
                  placeholder="Имя"
                  x-model="form.name"
                  required
                />
              </div>
              <div class="col-12 col-sm-4 col-md-3">
                <input
                  type="text"
                  class="form-control form-control-sm"
                  placeholder="username (без @)"
                  x-model="form.telegram_username"
                />
              </div>
              <div class="col-12 col-sm-3 col-md-2">
                <input
                  type="number"
                  class="form-control form-control-sm"
                  placeholder="Telegram ID"
                  x-model="form.telegram_id"
                />
              </div>
              <div class="col-12 col-md-2 d-flex justify-content-end">
                <button type="submit" class="btn btn-primary btn-sm w-100" :disabled="submitting">
                  <span x-show="submitting" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                  <span>Добавить</span>
                </button>
              </div>
            </div>
          </div>
        </form>
      </template>

      <div class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2">
          <h4 class="h6 fw-bold mb-0">Список игроков</h4>
        </div>
        <div class="card-body">
          <template x-if="players.length === 0">
            <div class="text-center text-body-secondary py-3 small">Список игроков пуст</div>
          </template>
          <div class="table-responsive" x-show="players.length > 0">
            <table class="table table-dark table-hover table-sm align-middle mb-0">
              <thead>
                <tr>
                  <th>Имя</th>
                  <th>Telegram</th>
                  <th>Mu</th>
                  <th>Победы/Поражения</th>
                  <th x-show="canManage" class="text-end">Действия</th>
                </tr>
              </thead>
              <tbody>
                <template x-for="(p, idx) in players" :key="String(p.id ?? idx)">
                  <tr>
                    <td>
                      <template x-if="String(editingId) === String(p.id)">
                        <input
                          type="text"
                          class="form-control form-control-sm"
                          placeholder="Имя"
                          x-model="editForm.name"
                        />
                      </template>
                      <template x-if="String(editingId) !== String(p.id)">
                        <span class="fw-semibold" x-text="p._displayName"></span>
                      </template>
                    </td>
                    <td>
                      <template x-if="String(editingId) === String(p.id)">
                        <div class="d-flex flex-column flex-sm-row gap-1">
                          <input
                            type="text"
                            class="form-control form-control-sm"
                            placeholder="username"
                            x-model="editForm.telegram_username"
                          />
                          <input
                            type="number"
                            class="form-control form-control-sm"
                            placeholder="TG ID"
                            x-model="editForm.telegram_id"
                          />
                        </div>
                      </template>
                      <template x-if="String(editingId) !== String(p.id)">
                        <span class="text-body-secondary small" x-text="p._telegramText"></span>
                      </template>
                    </td>
                    <td class="font-monospace" x-text="p._muText"></td>
                    <td class="text-body-secondary small" x-text="p._wlText"></td>
                    <td x-show="canManage" class="text-end text-nowrap">
                      <template x-if="String(editingId) === String(p.id)">
                        <div class="d-inline-flex gap-1">
                          <button
                            type="button"
                            class="btn btn-success btn-sm"
                            :disabled="savingEdit"
                            @click="saveEdit(p)"
                          >
                            Сохранить
                          </button>
                          <button
                            type="button"
                            class="btn btn-outline-secondary btn-sm"
                            :disabled="savingEdit"
                            @click="cancelEdit()"
                          >
                            Отмена
                          </button>
                        </div>
                      </template>
                      <template x-if="String(editingId) !== String(p.id)">
                        <div class="d-inline-flex gap-1">
                          <button
                            type="button"
                            class="btn btn-outline-primary btn-sm"
                            @click="startEdit(p)"
                          >
                            Редактировать
                          </button>
                          <button
                            type="button"
                            class="btn btn-outline-danger btn-sm"
                            :disabled="deletingId === p.id"
                            @click="deletePlayer(p)"
                          >
                            <span x-show="deletingId === p.id" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                            <span>Удалить</span>
                          </button>
                        </div>
                      </template>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;
}