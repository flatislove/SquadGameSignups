import { apiRequest } from "../../../shared/api/client.js";
import { groupsApi } from "../../groups/api.js";
import { store } from "../../../app/store.js";
import { registerAlpineComponent } from "../../../app/alpine.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";
let venuesComponentRegistered = false;

function toValidChatId(value) {
  if (value === undefined || value === null || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) && num !== 0 ? num : null;
}

function isSafeHttpUrl(rawUrl) {
  const clean = String(rawUrl || "").trim();
  if (!clean) return false;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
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

function getVenueId(v) {
  return v?.id ?? v?.venue_id ?? null;
}

function normalizeVenueItem(v, idx = 0) {
  const title = v?.name || v?.title || `Площадка #${idx + 1}`;
  const rawUrl = v?.map_link ?? v?.mapUrl ?? v?.map_url ?? "";
  const mapUrl = isSafeHttpUrl(rawUrl) ? String(rawUrl).trim() : "";
  return {
    ...v,
    _title: title,
    _mapUrl: mapUrl,
  };
}

function normalizeVenues(list) {
  if (!Array.isArray(list)) return [];
  return list.map((v, idx) => normalizeVenueItem(v, idx));
}

function extractVenuesList(response) {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.venues)) return response.venues;
  if (Array.isArray(response?.items)) return response.items;
  return [];
}

function hideUnavailableGamesNotices(rootEl) {
  if (!rootEl || typeof rootEl.querySelectorAll !== "function") return;
  const candidates = rootEl.querySelectorAll("span, div, p, small");
  candidates.forEach((el) => {
    if (el.children.length > 0) return;
    const text = String(el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
    if (
      text === "нет актуальных игр" ||
      text === "нет доступных игр" ||
      text === "нет доступных игр." ||
      text === "нет актуальных игр."
    ) {
      el.style.display = "none";
    }
  });
}

function createVenuesSectionFactory() {
  return () => {
    const settingsStore = window.Alpine?.store?.("settings");
    const initialDraft =
      settingsStore?.draft?.venues && typeof settingsStore.draft.venues === "object"
        ? settingsStore.draft.venues
        : {};
    const initialChatId = resolveChatId(null);

    return {
      editingId: initialDraft.editingVenueId ?? initialDraft.id ?? null,
      name: initialDraft.name ?? "",
      mapUrl: initialDraft.map_link ?? initialDraft.mapUrl ?? initialDraft.map_url ?? "",
      venues: [],
      loadingVenues: false,
      refreshingVenues: false,
      submitting: false,
      deletingId: null,
      error: "",
      statusMessage: "",
      _currentChatId: initialChatId,
      _loadedChatId: null,
      _inflightPromise: null,
      _inflightChatId: null,
      _lastStoreChatId: toValidChatId(store.getState()?.chatId),
      _initialized: false,
      _unsubscribeStore: null,

      setIdleFlags() {
        this.loadingVenues = false;
        this.refreshingVenues = false;
      },

      async loadVenues(targetChatId = undefined, { silent = false, force = false } = {}) {
        const chatId =
          targetChatId !== undefined
            ? resolveChatId(targetChatId)
            : resolveChatId(this._currentChatId);

        if (chatId === null) {
          this._currentChatId = null;
          this._loadedChatId = null;
          this._inflightPromise = null;
          this._inflightChatId = null;
          this.venues = [];
          this.setIdleFlags();
          return [];
        }

        if (
          !force &&
          this._loadedChatId !== null &&
          String(this._loadedChatId) === String(chatId)
        ) {
          this.setIdleFlags();
          return this.venues;
        }

        if (
          !force &&
          this._inflightPromise &&
          String(this._inflightChatId) === String(chatId)
        ) {
          return this._inflightPromise;
        }

        const hasExisting = Array.isArray(this.venues) && this.venues.length > 0;
        if (!silent && !hasExisting) {
          this.loadingVenues = true;
          this.refreshingVenues = false;
        } else {
          this.refreshingVenues = true;
          this.loadingVenues = false;
        }

        this._inflightChatId = chatId;
        const promise = (async () => {
          try {
            const res = await groupsApi.listVenues(chatId);
            const list = extractVenuesList(res);
            this._currentChatId = chatId;
            this._loadedChatId = chatId;
            this.venues = normalizeVenues(list);
            return this.venues;
          } catch (err) {
            console.warn("Failed to load venues:", err);
            this._loadedChatId = chatId;
            return this.venues;
          } finally {
            if (this._inflightPromise === promise) {
              this._inflightPromise = null;
              this._inflightChatId = null;
            }
            this.setIdleFlags();
          }
        })();

        this._inflightPromise = promise;
        return promise;
      },

      init() {
        if (this._initialized) return;
        this._initialized = true;
        this.setIdleFlags();

        hideUnavailableGamesNotices(document.body);

        const chatId = resolveChatId(null);
        this._currentChatId = chatId;
        this._lastStoreChatId = toValidChatId(store.getState()?.chatId);
        this.loadVenues(chatId);

        if (typeof this._unsubscribeStore === "function") {
          this._unsubscribeStore();
        }
        this._unsubscribeStore = store.subscribe((nextState) => {
          const nextStoreChatId = toValidChatId(nextState?.chatId);
          if (String(nextStoreChatId) === String(this._lastStoreChatId)) {
            return;
          }
          this._lastStoreChatId = nextStoreChatId;
          const resolved = resolveChatId(nextStoreChatId);
          if (String(resolved) !== String(this._currentChatId)) {
            this._currentChatId = resolved;
            this._loadedChatId = null;
            this.loadVenues(resolved);
          }
        });
      },

      destroy() {
        this._initialized = false;
        this._inflightPromise = null;
        this._inflightChatId = null;
        this.setIdleFlags();
        if (typeof this._unsubscribeStore === "function") {
          this._unsubscribeStore();
          this._unsubscribeStore = null;
        }
      },

      startEditVenue(venue) {
        if (!venue) return;
        this.editingId = getVenueId(venue);
        this.name = venue.name ?? venue._title ?? "";
        this.mapUrl = venue.map_link ?? venue._mapUrl ?? venue.mapUrl ?? venue.map_url ?? "";
        this.error = "";
        this.statusMessage = "";
      },

      resetVenue() {
        this.editingId = null;
        this.name = "";
        this.mapUrl = "";
        this.error = "";
        this.statusMessage = "";
        window.dispatchEvent(
          new CustomEvent("settings:action", {
            detail: { action: "reset-venue" },
          })
        );
      },

      async saveVenue() {
        if (this.submitting) return;

        this.error = "";
        this.statusMessage = "";
        const cleanName = String(this.name || "").trim();
        if (!cleanName) return;

        const rawMapUrl = String(this.mapUrl || "").trim();
        const safeMapUrl = isSafeHttpUrl(rawMapUrl) ? rawMapUrl : "";
        const activeChatId = resolveChatId(this._currentChatId);
        const isEditing =
          this.editingId !== null && this.editingId !== undefined && this.editingId !== "";

        const requestBody = {
          name: cleanName,
          map_link: safeMapUrl || "",
        };
        if (activeChatId !== null) {
          requestBody.chat_id = activeChatId;
        }

        this.submitting = true;
        try {
          let response;
          if (isEditing) {
            response = await apiRequest(
              `/api/groups/venues/${encodeURIComponent(String(this.editingId))}`,
              {
                method: "PATCH",
                body: requestBody,
              }
            );
          } else {
            response = await apiRequest("/api/groups/venues", {
              method: "POST",
              body: requestBody,
            });
          }

          const savedVenue =
            response?.venue && typeof response.venue === "object"
              ? response.venue
              : {
                  ...(isEditing ? { id: this.editingId } : {}),
                  ...requestBody,
                };

          this.editingId = null;
          this.name = "";
          this.mapUrl = "";
          this.statusMessage = isEditing ? "Площадка обновлена" : "Площадка добавлена";

          await this.loadVenues(activeChatId, { silent: true, force: true });

          window.dispatchEvent(
            new CustomEvent("settings:action", {
              detail: { action: "save-venue", payload: savedVenue },
            })
          );
        } catch (err) {
          this.error = err?.message || "Не удалось сохранить площадку";
          console.error("Failed to save venue:", err);
        } finally {
          this.submitting = false;
        }
      },

      async deleteVenue(venue) {
        const venueId = getVenueId(venue);
        if (!venueId || this.deletingId !== null) return;

        this.error = "";
        this.statusMessage = "";
        this.deletingId = venueId;

        try {
          await groupsApi.deleteVenue(venueId);
          if (String(this.editingId) === String(venueId)) {
            this.editingId = null;
            this.name = "";
            this.mapUrl = "";
          }
          this.statusMessage = "Площадка удалена";
          const activeChatId = resolveChatId(this._currentChatId);
          await this.loadVenues(activeChatId, { silent: true, force: true });
        } catch (err) {
          this.error = err?.message || "Не удалось удалить площадку";
          console.error("Failed to delete venue:", err);
        } finally {
          this.deletingId = null;
        }
      },
    };
  };
}

export function registerVenuesAlpineData() {
  if (venuesComponentRegistered) return;
  venuesComponentRegistered = true;
  registerAlpineComponent("settingsVenuesSection", createVenuesSectionFactory());
}

export function renderVenuesSection() {
  registerVenuesAlpineData();

  return `
    <div class="d-flex flex-column gap-3" x-data="settingsVenuesSection()">
      <form class="card bg-body-tertiary border rounded-4" @submit.prevent="saveVenue()">
        <div class="card-body d-flex flex-column gap-3">
          <template x-if="error">
            <div class="alert alert-danger py-2 px-3 small mb-0" role="alert" x-text="error"></div>
          </template>

          <template x-if="statusMessage">
            <div class="alert alert-success py-2 px-3 small mb-0" role="status" x-text="statusMessage"></div>
          </template>

          <div class="row g-2">
            <div class="col-12 col-sm-6">
              <label class="form-label small text-body-secondary mb-1" for="settingsVenueName">Название</label>
              <input
                id="settingsVenueName"
                type="text"
                class="form-control form-control-sm"
                name="venueName"
                x-model="name"
                :disabled="submitting"
                placeholder="Название площадки"
              />
            </div>

            <div class="col-12 col-sm-6">
              <label class="form-label small text-body-secondary mb-1" for="settingsVenueMapUrl">Ссылка на карте</label>
              <input
                id="settingsVenueMapUrl"
                type="url"
                class="form-control form-control-sm"
                name="venueMapUrl"
                x-model="mapUrl"
                :disabled="submitting"
                placeholder="https://..."
              />
            </div>
          </div>

          <div class="d-flex flex-wrap justify-content-end gap-2">
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              data-settings-action="reset-venue"
              :disabled="submitting"
              @click="resetVenue()"
            >
              <span x-text="editingId !== null ? 'Отмена' : 'Очистить'"></span>
            </button>
            <button
              type="submit"
              class="btn btn-primary btn-sm px-3"
              data-settings-action="save-venue"
              :disabled="submitting"
            >
              <span x-show="!submitting" x-text="editingId !== null ? 'Обновить' : 'Сохранить'"></span>
              <span x-show="submitting">Сохранение...</span>
            </button>
          </div>
        </div>
      </form>

      <section class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2 d-flex align-items-center justify-content-between gap-2">
          <h3 class="h6 fw-bold mb-0">Список площадок</h3>
          <div class="d-flex align-items-center gap-2 text-body-secondary small" x-show="refreshingVenues">
            <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
            <span>Обновление...</span>
          </div>
        </div>
        <div class="card-body">
          <div
            class="d-flex align-items-center justify-content-center gap-2 text-body-secondary py-2 small"
            x-show="loadingVenues && venues.length === 0"
          >
            <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
            <span>Загрузка площадок...</span>
          </div>

          <div
            class="text-center text-body-secondary py-2 small"
            x-show="!loadingVenues && !refreshingVenues && venues.length === 0"
          >
            Площадки пока не добавлены
          </div>

          <div class="list-group list-group-flush" x-show="venues.length > 0">
            <template x-for="(v, idx) in venues" :key="String(v.id ?? v.venue_id ?? idx)">
              <div class="list-group-item bg-transparent d-flex align-items-center justify-content-between gap-2 px-0">
                <div class="d-flex flex-column gap-1 min-w-0">
                  <span class="fw-semibold" x-text="v._title"></span>
                  <span
                    class="small text-body-secondary text-break"
                    x-show="v._mapUrl"
                    x-text="v._mapUrl"
                  ></span>
                </div>

                <div class="d-flex align-items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    class="btn btn-outline-secondary btn-sm"
                    title="Редактировать площадку"
                    aria-label="Редактировать площадку"
                    :disabled="submitting || deletingId !== null"
                    @click="startEditVenue(v)"
                  >
                    ✏️
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline-danger btn-sm"
                    title="Удалить площадку"
                    aria-label="Удалить площадку"
                    :disabled="submitting || deletingId !== null"
                    @click="deleteVenue(v)"
                  >
                    <span
                      class="spinner-border spinner-border-sm"
                      role="status"
                      aria-hidden="true"
                      x-show="String(deletingId) === String(v.id ?? v.venue_id)"
                    ></span>
                    <span x-show="String(deletingId) !== String(v.id ?? v.venue_id)">🗑️</span>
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

registerVenuesAlpineData();