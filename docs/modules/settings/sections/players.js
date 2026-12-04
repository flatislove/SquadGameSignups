import { apiRequest } from "../../../shared/api/client.js";
import { settingsGateway } from "../gateway.js";
import { store } from "../../../app/store.js";
import { registerAlpineComponent } from "../../../app/alpine.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";
let playersComponentRegistered = false;
let fallbackDraft = null;
let fallbackState = null;

function toValidChatId(value) {
  if (value === undefined || value === null || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) && num !== 0 ? num : null;
}

function resolveChatId(fallbackChatId = null) {
  const fromFallback = toValidChatId(fallbackChatId);
  if (fromFallback !== null) return fromFallback;

  const fromState = toValidChatId(store.getState()?.chatId);
  if (fromState !== null) return fromState;

  try {
    const saved = localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY);
    const fromStorage = toValidChatId(saved);
    if (fromStorage !== null) return fromStorage;
  } catch {
    // игнорируем недоступность localStorage
  }

  return null;
}

function parseTelegramId(raw) {
  const clean = String(raw ?? "").trim();
  if (!clean) return null;
  const num = Number(clean);
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : null;
}

function normalizeGender(value, fallback = "unknown") {
  const clean = String(value ?? "").trim().toLowerCase();
  if (clean === "male" || clean === "female" || clean === "unknown") {
    return clean;
  }
  return fallback;
}

function getPlayerId(player) {
  return player?.id ?? player?.player_id ?? null;
}

function buildPlayerSubline(username, tgIdStr, gender = "unknown") {
  const genderLabel = gender === "male" ? "М" : gender === "female" ? "Ж" : "";
  return (
    [
      username ? `@${username}` : "",
      tgIdStr ? `ID: ${tgIdStr}` : "",
      genderLabel ? `Пол: ${genderLabel}` : "",
    ]
      .filter(Boolean)
      .join(" · ") || "Без данных"
  );
}

function normalizePlayer(p, idx = 0) {
  const title = p?.name || p?.first_name || `Участник #${idx + 1}`;
  const rawUsername = String(p?.telegram_username ?? p?.username ?? "")
    .replace(/^@/, "")
    .trim();
  const tgId = p?.telegram_id ?? p?.telegramId ?? "";
  const tgIdStr =
    tgId !== "" && tgId !== null && tgId !== undefined ? String(tgId).trim() : "";
  const gender = normalizeGender(p?.gender, "unknown");

  return {
    ...p,
    name: title,
    telegram_username: rawUsername || null,
    telegram_id: parseTelegramId(tgIdStr),
    gender,
    _index: idx,
    _title: title,
    _username: rawUsername ? `@${rawUsername}` : "",
    _telegramId: tgIdStr,
    _gender: gender,
    _sub: buildPlayerSubline(rawUsername, tgIdStr, gender),
  };
}

function normalizePlayers(list) {
  if (!Array.isArray(list)) return [];
  return list.map((p, idx) => normalizePlayer(p, idx));
}

function extractPlayersList(response) {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.players)) return response.players;
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response?.items)) return response.items;
  return [];
}

async function fetchPlayers(chatId) {
  if (typeof settingsGateway?.listPlayers === "function") {
    return settingsGateway.listPlayers(chatId ?? undefined);
  }
  if (typeof apiRequest !== "function") return [];
  const query = chatId !== null ? `?chat_id=${encodeURIComponent(String(chatId))}` : "";
  return apiRequest(`/api/players${query}`, { method: "GET" });
}

function createPlayersSectionFactory() {
  return () => {
    const initialDraft =
      fallbackDraft?.players && typeof fallbackDraft.players === "object"
        ? fallbackDraft.players
        : {};
    const initialList = normalizePlayers(fallbackState?.players);

    return {
      editingId: null,
      name: initialDraft.name ?? "",
      username: initialDraft.username ?? "",
      telegramId: initialDraft.telegramId ?? "",
      gender: normalizeGender(initialDraft.gender, "unknown"),
      players: initialList,
      isLoading: false,
      submitting: false,
      deletingId: null,
      error: "",
      statusMessage: "",
      _activeChatId: null,
      _unsubscribeStore: null,
      _requestSeq: 0,

      _isMounted() {
        return Boolean(this.$root && this.$root.isConnected);
      },

      _clearForm() {
        this.editingId = null;
        this.name = "";
        this.username = "";
        this.telegramId = "";
        this.gender = "unknown";
      },

      async loadPlayers(explicitChatId = undefined) {
        const seq = ++this._requestSeq;
        const chatId =
          explicitChatId !== undefined
            ? resolveChatId(explicitChatId)
            : resolveChatId(this._activeChatId);

        this._activeChatId = chatId;

        if (chatId === null) {
          this.players = [];
          this.isLoading = false;
          return;
        }

        this.isLoading = true;
        try {
          const res = await fetchPlayers(chatId);
          if (seq !== this._requestSeq || !this._isMounted()) return;
          const list = extractPlayersList(res);
          this.players = normalizePlayers(list);
          if (typeof store?.setState === "function") {
            store.setState({ players: this.players });
          }
        } catch (err) {
          if (seq !== this._requestSeq || !this._isMounted()) return;
          console.warn("Failed to load players:", err);
        } finally {
          if (seq === this._requestSeq) {
            this.isLoading = false;
          }
        }
      },

      init() {
        this.isLoading = false;
        const initialChatId = resolveChatId(null);
        this.loadPlayers(initialChatId);

        if (typeof this._unsubscribeStore === "function") {
          this._unsubscribeStore();
        }
        this._unsubscribeStore = store.subscribe((nextState) => {
          if (!this._isMounted()) return;
          const nextChatId = toValidChatId(nextState?.chatId);
          if (nextChatId !== null && String(nextChatId) !== String(this._activeChatId)) {
            this.loadPlayers(nextChatId);
          }
        });
      },

      destroy() {
        this._requestSeq++;
        this.isLoading = false;
        if (typeof this._unsubscribeStore === "function") {
          this._unsubscribeStore();
          this._unsubscribeStore = null;
        }
      },

      startEditPlayer(player) {
        if (!player) return;
        this.editingId = getPlayerId(player);
        this.name = player.name ?? player._title ?? "";
        this.username =
          player._username ||
          (player.telegram_username ? `@${String(player.telegram_username).replace(/^@/, "")}` : "");
        this.telegramId =
          player._telegramId ||
          (player.telegram_id !== null && player.telegram_id !== undefined
            ? String(player.telegram_id)
            : "");
        this.gender = normalizeGender(player.gender ?? player._gender, "unknown");
        this.error = "";
        this.statusMessage = "";
      },

      resetPlayer() {
        this._clearForm();
        this.error = "";
        this.statusMessage = "";
        window.dispatchEvent(
          new CustomEvent("settings:action", {
            detail: { action: "reset-player" },
          })
        );
      },

      async deletePlayer(player) {
        if (!player || this.submitting || this.deletingId !== null) return;
        const playerId = getPlayerId(player);
        if (playerId === null || playerId === undefined || playerId === "") return;

        this.error = "";
        this.statusMessage = "";
        this.deletingId = String(playerId);
        const chatId = resolveChatId(this._activeChatId);

        try {
          if (typeof settingsGateway?.deletePlayer === "function") {
            await settingsGateway.deletePlayer(playerId, chatId ?? undefined);
          } else if (typeof apiRequest === "function") {
            const query =
              chatId !== null ? `?chat_id=${encodeURIComponent(String(chatId))}` : "";
            await apiRequest(
              `/api/players/${encodeURIComponent(String(playerId))}${query}`,
              { method: "DELETE" }
            );
          }

          if (String(this.editingId) === String(playerId)) {
            this._clearForm();
          }

          this.players = normalizePlayers(
            this.players.filter((p) => String(getPlayerId(p)) !== String(playerId))
          );
          if (typeof store?.setState === "function") {
            store.setState({ players: this.players });
          }
          this.statusMessage = "Участник удалён";

          window.dispatchEvent(
            new CustomEvent("settings:action", {
              detail: { action: "delete-player", playerId, handled: true },
            })
          );
        } catch (err) {
          this.error = err?.message || "Не удалось удалить участника";
          console.error("Failed to delete player:", err);
        } finally {
          this.deletingId = null;
        }
      },

      async savePlayer() {
        if (this.submitting) return;

        this.error = "";
        this.statusMessage = "";
        const cleanName = String(this.name || "").trim();
        if (!cleanName) {
          this.error = "Укажите имя участника";
          return;
        }

        const rawTgId = String(this.telegramId ?? "").trim();
        const parsedTgId = parseTelegramId(rawTgId);
        if (rawTgId && parsedTgId === null) {
          this.error = "Некорректный Telegram ID";
          return;
        }

        const cleanUsername = String(this.username || "")
          .trim()
          .replace(/^@/, "");
        const cleanGender = normalizeGender(this.gender, "unknown");
        const chatId = resolveChatId(this._activeChatId);
        const isEditing =
          this.editingId !== null && this.editingId !== undefined && this.editingId !== "";
        const editingPlayerId = this.editingId;

        const apiBody = {
          name: cleanName,
          telegram_username: cleanUsername || null,
          telegram_id: parsedTgId,
          gender: cleanGender,
        };
        if (chatId !== null) {
          apiBody.chat_id = chatId;
        }

        this.submitting = true;
        try {
          let response;
          if (isEditing) {
            response =
              typeof settingsGateway?.updatePlayer === "function"
                ? await settingsGateway.updatePlayer(editingPlayerId, apiBody, chatId ?? undefined)
                : await apiRequest(
                    `/api/players/${encodeURIComponent(String(editingPlayerId))}`,
                    { method: "PATCH", body: apiBody }
                  );
          } else {
            response =
              typeof settingsGateway?.createPlayer === "function"
                ? await settingsGateway.createPlayer(apiBody)
                : await apiRequest("/api/players", {
                    method: "POST",
                    body: apiBody,
                  });
          }

          const savedPlayer =
            response?.player && typeof response.player === "object"
              ? response.player
              : { ...(isEditing ? { id: editingPlayerId } : {}), ...apiBody };

          this._clearForm();
          this.statusMessage = isEditing ? "Участник обновлён" : "Участник добавлен";

          await this.loadPlayers(chatId);

          window.dispatchEvent(
            new CustomEvent("settings:action", {
              detail: { action: "save-player", payload: savedPlayer },
            })
          );
        } catch (err) {
          this.error = err?.message || "Не удалось сохранить участника";
          console.error("Failed to save player:", err);
        } finally {
          this.submitting = false;
        }
      },
    };
  };
}

export function registerPlayersAlpineData(draft, state) {
  if (draft !== undefined) fallbackDraft = draft;
  if (state !== undefined) fallbackState = state;
  if (playersComponentRegistered) return;
  playersComponentRegistered = true;
  registerAlpineComponent("settingsPlayersSection", createPlayersSectionFactory());
}

export function renderPlayersSection(draft, state) {
  registerPlayersAlpineData(draft, state);

  return `
    <div class="d-flex flex-column gap-3" x-data="settingsPlayersSection()">
      <form class="card bg-body-tertiary border rounded-4" @submit.prevent="savePlayer()">
        <div class="card-body d-flex flex-column gap-3">
          <template x-if="error">
            <div class="alert alert-danger py-2 px-3 small mb-0" role="alert" x-text="error"></div>
          </template>

          <template x-if="statusMessage">
            <div class="alert alert-success py-2 px-3 small mb-0" role="status" x-text="statusMessage"></div>
          </template>

          <div class="row g-2">
            <div class="col-12 col-sm-4">
              <label class="form-label small text-body-secondary mb-1">Имя</label>
              <input
                type="text"
                class="form-control form-control-sm"
                name="playerName"
                x-model="name"
                :disabled="submitting"
                placeholder="Имя участника"
              />
            </div>

            <div class="col-12 col-sm-3">
              <label class="form-label small text-body-secondary mb-1">Username</label>
              <input
                type="text"
                class="form-control form-control-sm"
                name="playerUsername"
                x-model="username"
                :disabled="submitting"
                placeholder="@username"
              />
            </div>

            <div class="col-12 col-sm-3">
              <label class="form-label small text-body-secondary mb-1">Телеграм ID</label>
              <input
                type="text"
                inputmode="numeric"
                class="form-control form-control-sm"
                name="playerTelegramId"
                x-model="telegramId"
                :disabled="submitting"
                placeholder="123456789"
              />
            </div>

            <div class="col-12 col-sm-2">
              <label class="form-label small text-body-secondary mb-1">Пол</label>
              <select
                class="form-select form-select-sm"
                name="playerGender"
                x-model="gender"
                :disabled="submitting"
              >
                <option value="unknown">Не указан</option>
                <option value="male">Мужской</option>
                <option value="female">Женский</option>
              </select>
            </div>
          </div>

          <div class="d-flex flex-wrap justify-content-end gap-2">
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              data-settings-action="reset-player"
              :disabled="submitting"
              @click="resetPlayer()"
            >
              <span x-text="editingId !== null ? 'Отмена' : 'Очистить'"></span>
            </button>
            <button
              type="submit"
              class="btn btn-primary btn-sm px-3"
              data-settings-action="save-player"
              :disabled="submitting"
            >
              <span x-show="!submitting" x-text="editingId !== null ? 'Обновить' : 'Сохранить'"></span>
              <span x-show="submitting">Сохранение...</span>
            </button>
          </div>
        </div>
      </form>

      <section class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2">
          <h3 class="h6 fw-bold mb-0">Участники</h3>
        </div>
        <div class="card-body">
          <template x-if="isLoading">
            <div data-player-spinner class="d-flex justify-content-center py-2">
              <span class="spinner-border spinner-border-sm text-body-secondary" role="status" aria-hidden="true"></span>
            </div>
          </template>

          <div
            class="text-center text-body-secondary py-2 small"
            x-show="!isLoading && players.length === 0"
          >
            Участники пока не добавлены
          </div>

          <div class="list-group list-group-flush" x-show="!isLoading && players.length > 0">
            <template x-for="(p, idx) in players" :key="String(p.id ?? p.player_id ?? idx)">
              <div class="list-group-item bg-transparent d-flex align-items-center justify-content-between gap-2 px-0">
                <div class="d-flex flex-column">
                  <span class="fw-semibold" x-text="p._title"></span>
                  <span class="small text-body-secondary" x-text="p._sub"></span>
                </div>
                <div class="d-flex align-items-center gap-2" x-show="p.id != null || p.player_id != null">
                  <button
                    type="button"
                    class="btn btn-outline-secondary btn-sm"
                    data-settings-action="edit-player"
                    :data-player-index="idx"
                    :disabled="submitting || deletingId !== null"
                    @click="startEditPlayer(p)"
                  >
                    Изменить
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline-danger btn-sm"
                    data-settings-action="delete-player"
                    :data-player-id="p.id ?? p.player_id"
                    :disabled="submitting || deletingId !== null"
                    @click="deletePlayer(p)"
                  >
                    <span x-show="String(deletingId) !== String(p.id ?? p.player_id)">Удалить</span>
                    <span x-show="String(deletingId) === String(p.id ?? p.player_id)">...</span>
                  </button>
                </div>
              </div>
            </template>
          </div>
        </div>
      </section>
    </div>
  `;
}

registerPlayersAlpineData();