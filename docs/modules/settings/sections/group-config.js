import { apiRequest } from "../../../shared/api/client.js";
import { store } from "../../../app/store.js";
import { registerAlpineComponent } from "../../../app/alpine.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";
let groupConfigComponentRegistered = false;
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

function pickField(sources, keys, fallback = "") {
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    for (const key of keys) {
      if (src[key] !== undefined && src[key] !== null) {
        return src[key];
      }
    }
  }
  return fallback;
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

function buildConfigFromSources(draft, state) {
  const safeDraft = draft && typeof draft === "object" ? draft : {};
  const safeState = state && typeof state === "object" ? state : {};
  const dCfg = safeDraft.groupConfig && typeof safeDraft.groupConfig === "object" ? safeDraft.groupConfig : {};
  const sCfg = safeState.groupConfig && typeof safeState.groupConfig === "object" ? safeState.groupConfig : {};
  const gSettings =
    safeState.group?.settings && typeof safeState.group.settings === "object"
      ? safeState.group.settings
      : {};
  const rootSettings =
    safeState.settings && typeof safeState.settings === "object" ? safeState.settings : {};

  const sources = [dCfg, sCfg, gSettings, rootSettings, safeState];
  const rawVenueId = pickField(sources, ["venueId", "venue_id"], "");

  return {
    basePrice: toNonNegativeNumber(pickField(sources, ["basePrice", "base_price"], 0), 0),
    spotsCount: toPositiveInt(pickField(sources, ["spotsCount", "spots_count"], 18), 18),
    startTime: normalizeTimeValue(pickField(sources, ["startTime", "start_time"], "")),
    endTime: normalizeTimeValue(pickField(sources, ["endTime", "end_time"], "")),
    venueId:
      rawVenueId !== undefined && rawVenueId !== null && rawVenueId !== ""
        ? String(rawVenueId)
        : "",
    organizer: String(pickField(sources, ["organizer"], "") ?? ""),
    requisites: String(pickField(sources, ["requisites"], "") ?? ""),
  };
}

function createGroupConfigSectionFactory() {
  return () => {
    const currentState = store.getState() || fallbackState || {};
    const currentDraft = fallbackDraft || {};
    const initialValues = buildConfigFromSources(currentDraft, currentState);
    const initialChatId = resolveChatId(currentState?.chatId);

    return {
      ...initialValues,
      venues: normalizeVenuesList(currentState?.venues, initialChatId),
      isLoading: false,
      submitting: false,
      error: "",
      statusMessage: "",
      _activeChatId: initialChatId,
      _unsubscribeStore: null,
      _requestSeq: 0,

      _isMounted() {
        return Boolean(this.$root && this.$root.isConnected);
      },

      applySettings(rawSettings = {}) {
        const merged = buildConfigFromSources({}, { settings: rawSettings });
        this.basePrice = merged.basePrice;
        this.spotsCount = merged.spotsCount;
        this.startTime = merged.startTime;
        this.endTime = merged.endTime;
        this.venueId = merged.venueId;
        this.organizer = merged.organizer;
        this.requisites = merged.requisites;
      },

      async loadGroupConfigData(explicitChatId = undefined) {
        const seq = ++this._requestSeq;
        const chatId =
          explicitChatId !== undefined
            ? resolveChatId(explicitChatId)
            : resolveChatId(this._activeChatId);

        this._activeChatId = chatId;
        if (chatId === null || typeof apiRequest !== "function") {
          this.venues = normalizeVenuesList(store.getState()?.venues, chatId);
          return;
        }

        this.isLoading = true;
        try {
          const [settingsRes, venuesRes] = await Promise.allSettled([
            apiRequest(`/api/groups/${encodeURIComponent(String(chatId))}/settings`, {
              method: "GET",
            }),
            apiRequest(`/api/groups/venues?chat_id=${encodeURIComponent(String(chatId))}`, {
              method: "GET",
            }),
          ]);

          if (seq !== this._requestSeq || !this._isMounted()) return;

          if (settingsRes.status === "fulfilled" && settingsRes.value?.settings) {
            this.applySettings(settingsRes.value.settings);
          }

          if (venuesRes.status === "fulfilled") {
            const list = Array.isArray(venuesRes.value)
              ? venuesRes.value
              : Array.isArray(venuesRes.value?.venues)
                ? venuesRes.value.venues
                : [];
            this.venues = normalizeVenuesList(list, chatId);
          }
        } catch (err) {
          if (seq !== this._requestSeq || !this._isMounted()) return;
          console.warn("Failed to load group config:", err);
        } finally {
          if (seq === this._requestSeq) {
            this.isLoading = false;
          }
        }
      },

      init() {
        this.isLoading = false;
        const chatId = resolveChatId(null);
        this.loadGroupConfigData(chatId);

        if (typeof this._unsubscribeStore === "function") {
          this._unsubscribeStore();
        }
        this._unsubscribeStore = store.subscribe((nextState) => {
          if (!this._isMounted()) return;
          const nextChatId = toValidChatId(nextState?.chatId);
          if (nextChatId !== null && String(nextChatId) !== String(this._activeChatId)) {
            this.error = "";
            this.statusMessage = "";
            this.loadGroupConfigData(nextChatId);
          } else if (Array.isArray(nextState?.venues)) {
            this.venues = normalizeVenuesList(nextState.venues, this._activeChatId);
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

      async saveGroupConfig() {
        if (this.submitting) return;

        this.error = "";
        this.statusMessage = "";

        const basePrice = toNonNegativeNumber(this.basePrice, 0);
        const spotsCount = toPositiveInt(this.spotsCount, 18);
        const startTime = normalizeTimeValue(this.startTime) || null;
        const endTime = normalizeTimeValue(this.endTime) || null;
        const venueId = this.venueId ? String(this.venueId).trim() : null;
        const organizer = String(this.organizer || "").trim();
        const requisites = String(this.requisites || "").trim();

        const apiSettings = {
          base_price: basePrice,
          spots_count: spotsCount,
          start_time: startTime,
          end_time: endTime,
          venue_id: venueId,
          organizer,
          requisites,
        };

        const payload = {
          basePrice,
          spotsCount,
          startTime: startTime || "",
          endTime: endTime || "",
          venueId: venueId || "",
          organizer,
          requisites,
          settings: apiSettings,
        };

        const chatId = resolveChatId(this._activeChatId);
        if (chatId === null) {
          this.error = "Не выбрана группа (chat_id)";
          return;
        }

        this.submitting = true;
        try {
          const res = await apiRequest(
            `/api/groups/${encodeURIComponent(String(chatId))}/settings`,
            {
              method: "PATCH",
              body: { settings: apiSettings },
            }
          );

          const savedGroup = res?.group && typeof res.group === "object" ? res.group : null;
          const nextSettings =
            savedGroup?.settings && typeof savedGroup.settings === "object"
              ? savedGroup.settings
              : apiSettings;

          this.applySettings(nextSettings);
          this.statusMessage = "Настройки группы сохранены";

          if (typeof store?.setState === "function") {
            const prevState = store.getState() || {};
            const prevGroup = prevState.group && typeof prevState.group === "object" ? prevState.group : {};
            store.setState({
              group: {
                ...prevGroup,
                ...(savedGroup || {}),
                settings: {
                  ...(prevGroup.settings || {}),
                  ...nextSettings,
                },
              },
            });
          }

          window.dispatchEvent(
            new CustomEvent("settings:action", {
              detail: {
                action: "save-group-config",
                payload,
                group: savedGroup,
                settings: nextSettings,
              },
            })
          );
        } catch (err) {
          this.error = err?.message || "Не удалось сохранить настройки группы";
          console.error("Failed to save group config:", err);
        } finally {
          this.submitting = false;
        }
      },
    };
  };
}

export function registerGroupConfigAlpineData(draft, state = {}) {
  if (draft !== undefined) fallbackDraft = draft;
  if (state !== undefined) fallbackState = state;
  if (groupConfigComponentRegistered) return;
  groupConfigComponentRegistered = true;
  registerAlpineComponent("settingsGroupConfigSection", createGroupConfigSectionFactory());
}

export function renderGroupConfigSection(draft, state = {}) {
  registerGroupConfigAlpineData(draft, state);

  return `
    <form class="card bg-body-tertiary border rounded-4" x-data="settingsGroupConfigSection()" @submit.prevent="saveGroupConfig()">
      <div class="card-body d-flex flex-column gap-3">
        <template x-if="error">
          <div class="alert alert-danger py-2 px-3 small mb-0" role="alert" x-text="error"></div>
        </template>

        <template x-if="statusMessage">
          <div class="alert alert-success py-2 px-3 small mb-0" role="status" x-text="statusMessage"></div>
        </template>

        <template x-if="isLoading">
          <div class="d-flex justify-content-center py-1">
            <span class="spinner-border spinner-border-sm text-body-secondary" role="status" aria-hidden="true"></span>
          </div>
        </template>

        <div class="row g-2">
          <div class="col-12 col-sm-6">
            <label class="form-label small text-body-secondary mb-1">Базовая стоимость игры</label>
            <input
              type="number"
              min="0"
              step="any"
              class="form-control form-control-sm"
              name="cfgBasePrice"
              x-model.number="basePrice"
              :disabled="submitting"
              placeholder="0"
            />
          </div>

          <div class="col-12 col-sm-6">
            <label class="form-label small text-body-secondary mb-1">Количество мест</label>
            <input
              type="number"
              min="1"
              max="200"
              class="form-control form-control-sm"
              name="cfgSpotsCount"
              x-model.number="spotsCount"
              :disabled="submitting"
              placeholder="18"
            />
          </div>

          <div class="col-6 col-sm-6">
            <label class="form-label small text-body-secondary mb-1">Время начала</label>
            <input
              type="time"
              class="form-control form-control-sm"
              name="cfgStartTime"
              x-model="startTime"
              :disabled="submitting"
            />
          </div>

          <div class="col-6 col-sm-6">
            <label class="form-label small text-body-secondary mb-1">Время окончания</label>
            <input
              type="time"
              class="form-control form-control-sm"
              name="cfgEndTime"
              x-model="endTime"
              :disabled="submitting"
            />
          </div>

          <div class="col-12 col-sm-6">
            <label class="form-label small text-body-secondary mb-1">Площадка</label>
            <select
              class="form-select form-select-sm"
              name="cfgVenueId"
              x-model="venueId"
              :disabled="submitting"
            >
              <option value="">Выберите площадку</option>
              <template x-for="v in venues" :key="v.id">
                <option :value="v.id" x-text="v.name"></option>
              </template>
            </select>
          </div>

          <div class="col-12 col-sm-6">
            <label class="form-label small text-body-secondary mb-1">Организатор</label>
            <input
              type="text"
              class="form-control form-control-sm"
              name="cfgOrganizer"
              x-model="organizer"
              :disabled="submitting"
              placeholder="Имя или @username организатора"
            />
          </div>

          <div class="col-12">
            <label class="form-label small text-body-secondary mb-1">Реквизиты</label>
            <input
              type="text"
              class="form-control form-control-sm"
              name="cfgRequisites"
              x-model="requisites"
              :disabled="submitting"
              placeholder="Карта, Kaspi, телефон или реквизиты"
            />
          </div>
        </div>

        <div class="d-flex justify-content-end">
          <button
            type="submit"
            class="btn btn-primary btn-sm px-3"
            data-settings-action="save-group-config"
            :disabled="submitting"
          >
            <span x-show="!submitting">Сохранить</span>
            <span x-show="submitting">Сохранение...</span>
          </button>
        </div>
      </div>
    </form>
  `;
}

registerGroupConfigAlpineData();