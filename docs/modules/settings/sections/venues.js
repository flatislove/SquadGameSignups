import { apiRequest } from "../../../shared/api/client.js";
import { groupsApi } from "../../groups/api.js";
import { store } from "../../../app/store.js";
import { registerAlpineComponent } from "../../../app/alpine.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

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
  const alpineChatId = window.Alpine?.store?.("app")?.chatId;
  if (alpineChatId !== undefined && alpineChatId !== null && alpineChatId !== "") {
    const num = Number(alpineChatId);
    if (Number.isFinite(num) && num !== 0) return num;
  }

  const stateChatId = store.getState()?.chatId;
  if (stateChatId !== undefined && stateChatId !== null && stateChatId !== "") {
    const num = Number(stateChatId);
    if (Number.isFinite(num) && num !== 0) return num;
  }

  try {
    const saved = localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY);
    if (saved) {
      const num = Number(saved);
      if (Number.isFinite(num) && num !== 0) return num;
    }
  } catch {
    // игнорируем недоступность localStorage
  }

  if (fallbackChatId !== undefined && fallbackChatId !== null && fallbackChatId !== "") {
    const num = Number(fallbackChatId);
    if (Number.isFinite(num) && num !== 0) return num;
  }

  return null;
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

export function registerVenuesAlpineData(draft, state = {}) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  const initialDraft =
    draft?.venues && typeof draft.venues === "object" ? draft.venues : {};
  const normalizedVenues = normalizeVenues(state?.venues);
  const initialChatId = resolveChatId(state?.chatId);

  alpine.data("settingsVenuesSection", () => ({
    name: initialDraft.name ?? "",
    mapUrl: initialDraft.map_link ?? initialDraft.mapUrl ?? initialDraft.map_url ?? "",
    venues: [...normalizedVenues],
    loadingVenues: false,
    submitting: false,
    error: "",
    _currentChatId: initialChatId,
    _unsubscribeStore: null,

    async loadVenues(targetChatId = undefined) {
      const chatId =
        targetChatId !== undefined ? resolveChatId(targetChatId) : resolveChatId(initialChatId);
      this._currentChatId = chatId;

      if (chatId === null) {
        this.venues = [];
        return;
      }

      this.loadingVenues = true;
      try {
        const res = await groupsApi.listVenues(chatId);
        const list = extractVenuesList(res);
        this.venues = normalizeVenues(list);
      } catch (err) {
        console.warn("Failed to load venues:", err);
      } finally {
        this.loadingVenues = false;
      }
    },

    init() {
      const chatId = resolveChatId(initialChatId);
      this._currentChatId = chatId;
      this.loadVenues(chatId);

      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
      }
      this._unsubscribeStore = store.subscribe(() => {
        const nextChatId = resolveChatId(initialChatId);
        if (String(nextChatId) !== String(this._currentChatId)) {
          this.loadVenues(nextChatId);
        }
      });
    },

    destroy() {
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
        this._unsubscribeStore = null;
      }
    },

    resetVenue() {
      this.name = "";
      this.mapUrl = "";
      this.error = "";
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "reset-venue" },
        })
      );
    },

    async saveVenue() {
      if (this.submitting) return;

      this.error = "";
      const cleanName = String(this.name || "").trim();
      if (!cleanName) return;

      const rawMapUrl = String(this.mapUrl || "").trim();
      const safeMapUrl = isSafeHttpUrl(rawMapUrl) ? rawMapUrl : "";
      const activeChatId = resolveChatId(this._currentChatId ?? initialChatId);

      const requestBody = {
        name: cleanName,
        map_link: safeMapUrl || "",
      };
      if (activeChatId !== null) {
        requestBody.chat_id = activeChatId;
      }

      this.submitting = true;
      try {
        const response = await apiRequest("/api/groups/venues", {
          method: "POST",
          body: requestBody,
        });

        const createdVenue =
          response?.venue && typeof response.venue === "object"
            ? response.venue
            : {
                ...requestBody,
              };

        const normalizedCreated = normalizeVenueItem(createdVenue, this.venues.length);
        this.venues = [...this.venues, normalizedCreated];

        this.name = "";
        this.mapUrl = "";

        window.dispatchEvent(
          new CustomEvent("settings:action", {
            detail: { action: "save-venue", payload: createdVenue },
          })
        );
      } catch (err) {
        this.error = err?.message || "Не удалось сохранить площадку";
        console.error("Failed to save venue:", err);
      } finally {
        this.submitting = false;
      }
    },
  }));
}

export function renderVenuesSection(draft, state = {}) {
  registerVenuesAlpineData(draft, state);

  return `
    <div class="d-flex flex-column gap-3" x-data="settingsVenuesSection()" x-init="init()">
      <form class="card bg-body-tertiary border rounded-4" @submit.prevent="saveVenue()">
        <div class="card-body d-flex flex-column gap-3">
          <template x-if="error">
            <div class="alert alert-danger py-2 px-3 small mb-0" role="alert" x-text="error"></div>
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
              Очистить
            </button>
            <button
              type="submit"
              class="btn btn-primary btn-sm px-3"
              data-settings-action="save-venue"
              :disabled="submitting"
            >
              <span x-show="!submitting">Сохранить</span>
              <span x-show="submitting">Сохранение...</span>
            </button>
          </div>
        </div>
      </form>

      <section class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2">
          <h3 class="h6 fw-bold mb-0">Список площадок</h3>
        </div>
        <div class="card-body">
          <template x-if="loadingVenues && venues.length === 0">
            <div class="text-center text-body-secondary py-2 small">
              Загрузка площадок...
            </div>
          </template>

          <template x-if="!loadingVenues && venues.length === 0">
            <div class="text-center text-body-secondary py-2 small">
              Площадки пока не добавлены
            </div>
          </template>

          <div class="list-group list-group-flush" x-show="venues.length > 0">
            <template x-for="(v, idx) in venues" :key="String(v.id ?? v.venue_id ?? idx)">
              <div class="list-group-item bg-transparent d-flex flex-column gap-1 px-0">
                <span class="fw-semibold" x-text="v._title"></span>
                <span
                  class="small text-body-secondary text-break"
                  x-show="v._mapUrl"
                  x-text="v._mapUrl"
                ></span>
              </div>
            </template>
          </div>
        </div>
      </section>
    </div>
  `;
}

registerAlpineComponent("settingsVenuesSection", () => ({}));