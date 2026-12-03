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

function normalizeVenue(v, idx = 0) {
  const title = v?.name || v?.title || `Площадка #${idx + 1}`;
  const rawUrl = v?.map_link ?? v?.mapUrl ?? v?.map_url ?? "";
  const mapUrl = isSafeHttpUrl(rawUrl) ? String(rawUrl).trim() : "";
  return {
    ...v,
    _title: title,
    _mapUrl: mapUrl,
  };
}

function extractVenuesList(response) {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.venues)) return response.venues;
  if (Array.isArray(response?.items)) return response.items;
  return [];
}

function setSpinnerNodesVisibility(rootEl, visible) {
  const scope = rootEl && typeof rootEl.querySelectorAll === "function" ? rootEl : document;
  const nodes = scope.querySelectorAll("[data-venue-spinner]");
  nodes.forEach((el) => {
    if (visible) {
      el.style.removeProperty("display");
    } else {
      el.style.setProperty("display", "none", "important");
    }
  });
}

function createVenuesSectionFactory() {
  return () => ({
    editingId: null,
    name: "",
    mapUrl: "",
    venues: [],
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

    _syncLoading(loading) {
      this.isLoading = Boolean(loading);
      setSpinnerNodesVisibility(this.$root, this.isLoading);
    },

    async loadVenues(explicitChatId = undefined) {
      const seq = ++this._requestSeq;
      const chatId =
        explicitChatId !== undefined
          ? resolveChatId(explicitChatId)
          : resolveChatId(this._activeChatId);

      this._activeChatId = chatId;

      if (chatId === null) {
        this.venues = [];
        this._syncLoading(false);
        return;
      }

      this._syncLoading(true);
      try {
        const res = await groupsApi.listVenues(chatId);
        if (seq !== this._requestSeq || !this._isMounted()) return;
        const list = extractVenuesList(res);
        this.venues = list.map((v, idx) => normalizeVenue(v, idx));
        this._syncLoading(false);
      } catch (err) {
        if (seq !== this._requestSeq || !this._isMounted()) return;
        console.warn("Failed to load venues:", err);
        this._syncLoading(false);
      } finally {
        if (seq === this._requestSeq) {
          this._syncLoading(false);
        }
      }
    },

    init() {
      this._syncLoading(false);
      const initialChatId = resolveChatId(null);
      this.loadVenues(initialChatId);

      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
      }
      this._unsubscribeStore = store.subscribe((nextState) => {
        if (!this._isMounted()) return;
        const nextChatId = toValidChatId(nextState?.chatId);
        if (nextChatId !== null && String(nextChatId) !== String(this._activeChatId)) {
          this.loadVenues(nextChatId);
        }
      });
    },

    destroy() {
      this._requestSeq++;
      this._syncLoading(false);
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
      const chatId = resolveChatId(this._activeChatId);
      const isEditing =
        this.editingId !== null && this.editingId !== undefined && this.editingId !== "";

      const payload = {
        name: cleanName,
        map_link: safeMapUrl || "",
      };
      if (chatId !== null) {
        payload.chat_id = chatId;
      }

      this.submitting = true;
      try {
        let response;
        if (isEditing) {
          response = await apiRequest(
            `/api/groups/venues/${encodeURIComponent(String(this.editingId))}`,
            { method: "PATCH", body: payload }
          );
        } else {
          response = await apiRequest("/api/groups/venues", {
            method: "POST",
            body: payload,
          });
        }

        const savedVenue =
          response?.venue && typeof response.venue === "object"
            ? response.venue
            : { ...(isEditing ? { id: this.editingId } : {}), ...payload };

        this.editingId = null;
        this.name = "";
        this.mapUrl = "";
        this.statusMessage = isEditing ? "Площадка обновлена" : "Площадка добавлена";

        await this.loadVenues(chatId);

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
        await this.loadVenues(this._activeChatId);
      } catch (err) {
        this.error = err?.message || "Не удалось удалить площадку";
        console.error("Failed to delete venue:", err);
      } finally {
        this.deletingId = null;
      }
    },
  });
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
          <div
            data-venue-spinner="refresh"
            class="d-flex align-items-center gap-2 text-body-secondary small"
            x-show="isLoading && venues.length > 0"
          >
            <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
            <span>Обновление...</span>
          </div>
        </div>
        <div class="card-body">
          <div
            data-venue-spinner="initial"
            class="d-flex align-items-center justify-content-center gap-2 text-body-secondary py-2 small"
            x-show="isLoading && venues.length === 0"
          >
            <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
            <span>Загрузка площадок...</span>
          </div>

          <div
            class="text-center text-body-secondary py-2 small"
            x-show="!isLoading && venues.length === 0"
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