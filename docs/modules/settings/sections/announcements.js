import { apiRequest } from "../../../shared/api/client.js";
import { store } from "../../../app/store.js";
import { registerAlpineComponent } from "../../../app/alpine.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";
let announcementsComponentRegistered = false;
let fallbackDraft = null;
let fallbackState = null;

function toValidChatId(value) {
  if (value === undefined || value === null || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) && num !== 0 ? Math.trunc(num) : null;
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

function toNonNegativeNumber(value, fallback = 0) {
  if (value === "" || value === null || value === undefined) return fallback;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function toPositiveInt(value, fallback = 18) {
  if (value === "" || value === null || value === undefined) return fallback;
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : fallback;
}

function normalizeTimeValue(value) {
  if (!value) return "";
  const str = String(value).trim();
  const match = str.match(/^(\d{2}:\d{2})/);
  return match ? match[1] : str;
}

function normalizeReminders(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((rem) => rem && typeof rem === "object")
    .map((rem, idx) => ({
      id: rem?.id ?? `rem_${Date.now()}_${idx}`,
      day: rem?.day ?? "",
      time: normalizeTimeValue(rem?.time ?? ""),
    }));
}

function normalizeVenuesList(list, chatId = null) {
  if (!Array.isArray(list)) return [];
  const selectedChatStr = chatId !== null && chatId !== undefined ? String(chatId) : "";
  const filtered = selectedChatStr
    ? list.filter((v) => {
        const vChat = v?.chat_id ?? v?.chatId ?? v?.group_id;
        return vChat === undefined || vChat === null || String(vChat) === selectedChatStr;
      })
    : list;

  return filtered.map((v, idx) => ({
    id: String(v?.id ?? v?.venue_id ?? idx),
    name: v?.name || v?.title || `Площадка #${idx + 1}`,
  }));
}

function pickFirst(sources, keys, fallback = "") {
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    for (const key of keys) {
      if (src[key] !== undefined && src[key] !== null && src[key] !== "") {
        return src[key];
      }
    }
  }
  return fallback;
}

function buildAnnouncementInitialValues(draft, state) {
  const safeDraft = draft && typeof draft === "object" ? draft : {};
  const safeState = state && typeof state === "object" ? state : {};
  const dAnn =
    safeDraft.announcements && typeof safeDraft.announcements === "object"
      ? safeDraft.announcements
      : {};
  const sAnn =
    safeState.announcements && typeof safeState.announcements === "object"
      ? safeState.announcements
      : {};
  const gSettings =
    safeState.group?.settings && typeof safeState.group.settings === "object"
      ? safeState.group.settings
      : safeState.settings && typeof safeState.settings === "object"
        ? safeState.settings
        : {};

  const rawVenueId = pickFirst(
    [dAnn, sAnn, gSettings, safeState],
    ["venueId", "venue_id"],
    ""
  );

  const rawReminders = Array.isArray(dAnn.reminders)
    ? dAnn.reminders
    : Array.isArray(sAnn.reminders)
      ? sAnn.reminders
      : Array.isArray(gSettings.payment_reminders)
        ? gSettings.payment_reminders
        : [];

  return {
    editingId: dAnn.editingId ?? sAnn.editingId ?? null,
    date: String(pickFirst([dAnn, sAnn], ["date"], "") ?? ""),
    startTime: normalizeTimeValue(
      pickFirst([dAnn, sAnn, gSettings], ["startTime", "start_time"], "")
    ),
    endTime: normalizeTimeValue(
      pickFirst([dAnn, sAnn, gSettings], ["endTime", "end_time"], "")
    ),
    venueId:
      rawVenueId !== undefined && rawVenueId !== null && rawVenueId !== ""
        ? String(rawVenueId)
        : "",
    price: toNonNegativeNumber(
      pickFirst([dAnn, sAnn, gSettings], ["price", "entry_fee", "basePrice", "base_price"], 0),
      0
    ),
    spotsLimit: toPositiveInt(
      pickFirst(
        [dAnn, sAnn, gSettings],
        ["spotsLimit", "player_limit", "spotsCount", "spots_count"],
        18
      ),
      18
    ),
    organizerName: String(
      pickFirst([dAnn, sAnn, gSettings], ["organizerName", "organizer_name", "organizer"], "") ??
        ""
    ),
    organizerRequisites: String(
      pickFirst(
        [dAnn, sAnn, gSettings],
        ["organizerRequisites", "payment_details", "requisites"],
        ""
      ) ?? ""
    ),
    reminders: normalizeReminders(rawReminders),
  };
}

function createAnnouncementsSectionFactory() {
  return () => {
    const currentState = store.getState() || fallbackState || {};
    const currentDraft = fallbackDraft || {};
    const initialValues = buildAnnouncementInitialValues(currentDraft, currentState);
    const initialChatId = resolveChatId(currentState?.chatId);

    return {
      ...initialValues,
      venues: normalizeVenuesList(currentState?.venues, initialChatId),
      submitting: false,
      error: "",
      statusMessage: "",
      _activeChatId: initialChatId,
      _unsubscribeStore: null,

      _isMounted() {
        return Boolean(this.$root && this.$root.isConnected);
      },

      applyGroupDefaults(rawSettings = {}) {
        if (!rawSettings || typeof rawSettings !== "object") return;
        if (!this.startTime && rawSettings.start_time) {
          this.startTime = normalizeTimeValue(rawSettings.start_time);
        }
        if (!this.endTime && rawSettings.end_time) {
          this.endTime = normalizeTimeValue(rawSettings.end_time);
        }
        if (!this.venueId && rawSettings.venue_id) {
          this.venueId = String(rawSettings.venue_id);
        }
        if (
          (this.price === 0 || this.price === "" || this.price == null) &&
          rawSettings.base_price !== undefined &&
          rawSettings.base_price !== null
        ) {
          this.price = toNonNegativeNumber(rawSettings.base_price, 0);
        }
        if (
          (this.spotsLimit === 18 || this.spotsLimit === "" || this.spotsLimit == null) &&
          rawSettings.spots_count !== undefined &&
          rawSettings.spots_count !== null
        ) {
          this.spotsLimit = toPositiveInt(rawSettings.spots_count, 18);
        }
        if (!this.organizerName && rawSettings.organizer) {
          this.organizerName = String(rawSettings.organizer);
        }
        if (!this.organizerRequisites && rawSettings.requisites) {
          this.organizerRequisites = String(rawSettings.requisites);
        }
      },

      async loadVenuesForChat(explicitChatId = undefined) {
        const chatId =
          explicitChatId !== undefined
            ? resolveChatId(explicitChatId)
            : resolveChatId(this._activeChatId);
        this._activeChatId = chatId;

        if (chatId === null || typeof apiRequest !== "function") {
          this.venues = normalizeVenuesList(store.getState()?.venues, chatId);
          return;
        }

        try {
          const res = await apiRequest(
            `/api/groups/venues?chat_id=${encodeURIComponent(String(chatId))}`,
            { method: "GET" }
          );
          if (!this._isMounted()) return;
          const list = Array.isArray(res)
            ? res
            : Array.isArray(res?.venues)
              ? res.venues
              : [];
          this.venues = normalizeVenuesList(list, chatId);
        } catch (err) {
          if (!this._isMounted()) return;
          console.warn("Failed to load venues for announcement:", err);
        }
      },

      init() {
        const latestState = store.getState() || {};
        this.applyGroupDefaults(latestState.group?.settings || latestState.settings || {});
        this.loadVenuesForChat(latestState.chatId);

        if (typeof this._unsubscribeStore === "function") {
          this._unsubscribeStore();
        }

        this._unsubscribeStore = store.subscribe((nextState) => {
          if (!this._isMounted()) return;
          const nextChatId = toValidChatId(nextState?.chatId);
          if (nextChatId !== null && String(nextChatId) !== String(this._activeChatId)) {
            this.error = "";
            this.statusMessage = "";
            this.loadVenuesForChat(nextChatId);
          } else if (Array.isArray(nextState?.venues)) {
            this.venues = normalizeVenuesList(nextState.venues, this._activeChatId);
          }

          if (nextState?.group?.settings) {
            this.applyGroupDefaults(nextState.group.settings);
          }
        });
      },

      destroy() {
        if (typeof this._unsubscribeStore === "function") {
          this._unsubscribeStore();
          this._unsubscribeStore = null;
        }
      },

      addReminder() {
        const nextIndex = this.reminders.length + 1;
        this.reminders = [
          ...this.reminders,
          {
            id: `rem_${Date.now()}_${nextIndex}`,
            day: this.date || "",
            time: normalizeTimeValue(this.startTime) || "",
          },
        ];
        window.dispatchEvent(
          new CustomEvent("settings:action", {
            detail: { action: "add-reminder", reminders: this.reminders },
          })
        );
      },

      removeReminder(reminderId) {
        this.reminders = this.reminders.filter((r) => String(r.id) !== String(reminderId));
        window.dispatchEvent(
          new CustomEvent("settings:action", {
            detail: { action: "remove-reminder", reminderId, reminders: this.reminders },
          })
        );
      },

      resetAnnouncement() {
        this.error = "";
        this.statusMessage = "";
        this.editingId = null;
        this.date = "";
        this.startTime = "";
        this.endTime = "";
        this.venueId = "";
        this.price = 0;
        this.spotsLimit = 18;
        this.organizerName = "";
        this.organizerRequisites = "";
        this.reminders = [];
        window.dispatchEvent(
          new CustomEvent("settings:action", {
            detail: { action: "reset-announcement" },
          })
        );
      },

      async saveAnnouncement() {
        if (this.submitting) return;

        this.error = "";
        this.statusMessage = "";

        const chatId = resolveChatId(this._activeChatId);
        if (chatId === null) {
          this.error = "Не выбрана группа (chat_id)";
          return;
        }

        const dateVal = String(this.date || "").trim();
        const startVal = normalizeTimeValue(this.startTime);
        const endVal = normalizeTimeValue(this.endTime);

        if (!dateVal) {
          this.error = "Укажите дату игры";
          return;
        }
        if (!startVal || !endVal) {
          this.error = "Укажите время начала и окончания игры";
          return;
        }
        if (endVal <= startVal) {
          this.error = "Время окончания должно быть позже времени начала";
          return;
        }

        const entryFee = toNonNegativeNumber(this.price, 0);
        const playerLimit = toPositiveInt(this.spotsLimit, 18);
        const organizerName = String(this.organizerName || "").trim();
        const paymentDetails = String(this.organizerRequisites || "").trim();
        const venueId = this.venueId ? String(this.venueId).trim() : null;

        const cleanReminders = this.reminders
          .map((r) => ({
            day: String(r?.day || "").trim(),
            time: normalizeTimeValue(r?.time || ""),
          }))
          .filter((r) => r.day || r.time);

        const gamePayload = {
          chat_id: chatId,
          venue_id: venueId,
          date: dateVal,
          start_time: startVal,
          end_time: endVal,
          entry_fee: entryFee,
          player_limit: playerLimit,
          organizer_name: organizerName,
          payment_details: paymentDetails,
          status: "draft",
          payment_reminders: cleanReminders,
          target_chat_ids: [chatId],
        };

        const uiPayload = {
          editingId: this.editingId || null,
          date: dateVal,
          startTime: startVal,
          endTime: endVal,
          venueId: venueId || "",
          price: entryFee,
          spotsLimit: playerLimit,
          organizerName,
          organizerRequisites: paymentDetails,
          reminders: this.reminders.map((r) => ({
            id: r.id,
            day: r.day,
            time: normalizeTimeValue(r.time),
          })),
        };

        this.submitting = true;
        try {
          const gameRes = this.editingId
            ? await apiRequest(`/api/games/${encodeURIComponent(String(this.editingId))}`, {
                method: "PATCH",
                body: gamePayload,
              })
            : await apiRequest("/api/games", {
                method: "POST",
                body: gamePayload,
              });

          const savedGame = gameRes?.game && typeof gameRes.game === "object" ? gameRes.game : gameRes;
          const gameId = savedGame?.id ?? savedGame?.game_id ?? this.editingId ?? null;

          let savedAnnouncement = null;
          if (gameId) {
            this.editingId = String(gameId);
            uiPayload.editingId = this.editingId;

            const annRes = await apiRequest(
              `/api/games/${encodeURIComponent(String(gameId))}/announcement`,
              {
                method: "POST",
                body: {
                  target_chat_ids: [chatId],
                  publish_mode: "immediate",
                  publish_at: null,
                  status: "draft",
                  payment_reminders: cleanReminders,
                },
              }
            );
            savedAnnouncement =
              annRes?.announcement && typeof annRes.announcement === "object"
                ? annRes.announcement
                : annRes;
          }

          this.statusMessage = "Анонс сохранён";

          if (typeof store?.setState === "function") {
            const prevState = store.getState() || {};
            const prevGames = Array.isArray(prevState.games) ? prevState.games : [];
            const nextGames =
              savedGame && typeof savedGame === "object" && gameId
                ? (() => {
                    const exists = prevGames.some(
                      (g) => String(g?.id ?? g?.game_id) === String(gameId)
                    );
                    return exists
                      ? prevGames.map((g) =>
                          String(g?.id ?? g?.game_id) === String(gameId)
                            ? { ...g, ...savedGame }
                            : g
                        )
                      : [savedGame, ...prevGames];
                  })()
                : prevGames;

            store.setState({
              ...(gameId ? { gameId } : {}),
              games: nextGames,
            });
          }

          window.dispatchEvent(
            new CustomEvent("settings:action", {
              detail: {
                action: "save-announcement",
                payload: uiPayload,
                game: savedGame,
                announcement: savedAnnouncement,
                handled: true,
              },
            })
          );
        } catch (err) {
          this.error = err?.message || "Не удалось сохранить анонс";
          console.error("Failed to save announcement:", err);
        } finally {
          this.submitting = false;
        }
      },
    };
  };
}

export function registerAnnouncementsAlpineData(draft, state = {}) {
  if (draft !== undefined) fallbackDraft = draft;
  if (state !== undefined) fallbackState = state;
  if (announcementsComponentRegistered) return;
  announcementsComponentRegistered = true;
  registerAlpineComponent("settingsAnnouncementsSection", createAnnouncementsSectionFactory());
}

export function renderAnnouncementsSection(draft, state = {}) {
  registerAnnouncementsAlpineData(draft, state);

  return `
    <form class="d-flex flex-column gap-3" x-data="settingsAnnouncementsSection()" @submit.prevent="saveAnnouncement()">
      <template x-if="error">
        <div class="alert alert-danger py-2 px-3 small mb-0" role="alert" x-text="error"></div>
      </template>

      <template x-if="statusMessage">
        <div class="alert alert-success py-2 px-3 small mb-0" role="status" x-text="statusMessage"></div>
      </template>

      <section class="card bg-body-tertiary border rounded-4">
        <div class="card-body">
          <div class="row g-2">
            <div class="col-12 col-sm-6 col-md-4">
              <label class="form-label small text-body-secondary mb-1">Дата</label>
              <input
                type="date"
                class="form-control form-control-sm"
                name="annDate"
                x-model="date"
                :disabled="submitting"
              />
            </div>

            <div class="col-6 col-sm-3 col-md-4">
              <label class="form-label small text-body-secondary mb-1">Время начала</label>
              <input
                type="time"
                class="form-control form-control-sm"
                name="annStartTime"
                x-model="startTime"
                :disabled="submitting"
              />
            </div>

            <div class="col-6 col-sm-3 col-md-4">
              <label class="form-label small text-body-secondary mb-1">Время окончания</label>
              <input
                type="time"
                class="form-control form-control-sm"
                name="annEndTime"
                x-model="endTime"
                :disabled="submitting"
              />
            </div>

            <div class="col-12 col-sm-6">
              <label class="form-label small text-body-secondary mb-1">Площадка группы</label>
              <select
                class="form-select form-select-sm"
                name="annVenueId"
                x-model="venueId"
                :disabled="submitting"
              >
                <option value="">Выберите площадку</option>
                <template x-for="v in venues" :key="v.id">
                  <option :value="v.id" x-text="v.name"></option>
                </template>
              </select>
            </div>

            <div class="col-6 col-sm-3">
              <label class="form-label small text-body-secondary mb-1">Стоимость</label>
              <input
                type="number"
                min="0"
                step="any"
                class="form-control form-control-sm"
                name="annPrice"
                x-model.number="price"
                :disabled="submitting"
                placeholder="0"
              />
            </div>

            <div class="col-6 col-sm-3">
              <label class="form-label small text-body-secondary mb-1">Лимит мест</label>
              <input
                type="number"
                min="1"
                max="200"
                class="form-control form-control-sm"
                name="annSpotsLimit"
                x-model.number="spotsLimit"
                :disabled="submitting"
              />
            </div>

            <div class="col-12 col-sm-6">
              <label class="form-label small text-body-secondary mb-1">Имя организатора</label>
              <input
                type="text"
                class="form-control form-control-sm"
                name="annOrganizerName"
                x-model="organizerName"
                :disabled="submitting"
                placeholder="Имя или @username"
              />
            </div>

            <div class="col-12 col-sm-6">
              <label class="form-label small text-body-secondary mb-1">Реквизиты организатора</label>
              <input
                type="text"
                class="form-control form-control-sm"
                name="annOrganizerRequisites"
                x-model="organizerRequisites"
                :disabled="submitting"
                placeholder="Карта, Kaspi, телефон или реквизиты"
              />
            </div>
          </div>
        </div>
      </section>

      <section class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom d-flex align-items-center justify-content-between pt-3 pb-2">
          <h3 class="h6 fw-bold mb-0">Напоминания</h3>
          <button
            type="button"
            class="btn btn-outline-secondary btn-sm"
            data-settings-action="add-reminder"
            :disabled="submitting"
            @click="addReminder()"
          >
            + Добавить
          </button>
        </div>
        <div class="card-body d-flex flex-column gap-2">
          <template x-if="reminders.length === 0">
            <div class="text-center text-body-secondary py-2 small">
              Напоминания не добавлены
            </div>
          </template>

          <template x-for="(rem, idx) in reminders" :key="String(rem.id)">
            <div class="row g-2 align-items-center" :data-reminder-id="rem.id">
              <div class="col-12 col-sm-5">
                <input
                  type="date"
                  class="form-control form-control-sm"
                  :data-reminder-day="rem.id"
                  x-model="rem.day"
                  :disabled="submitting"
                  :aria-label="'День напоминания #' + (idx + 1)"
                />
              </div>
              <div class="col-8 col-sm-5">
                <input
                  type="time"
                  class="form-control form-control-sm"
                  :data-reminder-time="rem.id"
                  x-model="rem.time"
                  :disabled="submitting"
                  :aria-label="'Время напоминания #' + (idx + 1)"
                />
              </div>
              <div class="col-4 col-sm-2 d-flex justify-content-end">
                <button
                  type="button"
                  class="btn btn-outline-danger btn-sm w-100"
                  data-settings-action="remove-reminder"
                  :data-reminder-id="rem.id"
                  :disabled="submitting"
                  @click="removeReminder(rem.id)"
                >
                  Удалить
                </button>
              </div>
            </div>
          </template>
        </div>
      </section>

      <div class="d-flex flex-wrap justify-content-end gap-2">
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          data-settings-action="reset-announcement"
          :disabled="submitting"
          @click="resetAnnouncement()"
        >
          Сбросить
        </button>
        <button
          type="submit"
          class="btn btn-primary btn-sm px-3"
          data-settings-action="save-announcement"
          :disabled="submitting"
        >
          <span x-show="!submitting">Сохранить анонс</span>
          <span x-show="submitting">Сохранение...</span>
        </button>
      </div>
    </form>
  `;
}

registerAnnouncementsAlpineData();