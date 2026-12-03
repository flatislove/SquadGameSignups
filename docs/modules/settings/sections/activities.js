import { apiRequest } from "../../../shared/api/client.js";
import { settingsGateway } from "../gateway.js";
import { store } from "../../../app/store.js";
import { registerAlpineComponent } from "../../../app/alpine.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";
let activitiesComponentRegistered = false;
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

  const alpineChatId =
    typeof window !== "undefined" ? toValidChatId(window.Alpine?.store?.("app")?.chatId) : null;
  if (alpineChatId !== null) return alpineChatId;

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

function normalizePoints(value, fallback = 1) {
  if (value === "" || value === null || value === undefined) return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function getActivityId(act) {
  return act?.id ?? act?.activity_id ?? null;
}

function normalizeActivity(act, idx = 0) {
  const title = act?.title || act?.name || `Активность #${idx + 1}`;
  const points = normalizePoints(act?.points ?? act?.weight, 1);
  return {
    ...act,
    title,
    points,
    _title: title,
    _points: points,
  };
}

function extractActivitiesList(response) {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response?.activities)) return response.activities;
  if (Array.isArray(response?.items)) return response.items;
  return [];
}

function isMethodNotAllowedError(err) {
  const msg = String(err?.message || "").toLowerCase();
  return msg.includes("405") || msg.includes("method not allowed");
}

async function requestWith405Fallback(candidates = []) {
  let lastError = null;
  for (let i = 0; i < candidates.length; i += 1) {
    const req = candidates[i];
    try {
      return await apiRequest(req.path, req.options);
    } catch (err) {
      lastError = err;
      const hasNext = i < candidates.length - 1;
      if (!hasNext || !isMethodNotAllowedError(err)) {
        throw err;
      }
    }
  }
  throw lastError || new Error("Ошибка запроса");
}

async function fetchActivities(chatId) {
  if (typeof settingsGateway?.listActivities === "function") {
    return settingsGateway.listActivities(chatId ?? undefined);
  }
  if (typeof apiRequest !== "function") return [];
  return apiRequest("/api/groups/activities", {
    method: "GET",
    query: chatId !== null ? { chat_id: chatId } : undefined,
  });
}

function createActivitiesSectionFactory() {
  return () => {
    const initialDraft =
      fallbackDraft?.activities && typeof fallbackDraft.activities === "object"
        ? fallbackDraft.activities
        : {};
    const initialList = Array.isArray(fallbackState?.activities)
      ? fallbackState.activities.map((a, idx) => normalizeActivity(a, idx))
      : [];

    return {
      editingId: null,
      name: initialDraft.name ?? initialDraft.title ?? "",
      weight: normalizePoints(initialDraft.weight ?? initialDraft.points, 1),
      activities: initialList,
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
        this.weight = 1;
      },

      activityTitle(act, idx) {
        return act?._title || act?.title || act?.name || `Активность #${idx + 1}`;
      },

      activityWeight(act) {
        return normalizePoints(act?._points ?? act?.points ?? act?.weight, 1);
      },

      async loadActivities(explicitChatId = undefined) {
        const seq = ++this._requestSeq;
        const chatId =
          explicitChatId !== undefined
            ? resolveChatId(explicitChatId)
            : resolveChatId(this._activeChatId);

        this._activeChatId = chatId;

        if (chatId === null) {
          this.activities = [];
          this.isLoading = false;
          return;
        }

        this.isLoading = true;
        try {
          const res = await fetchActivities(chatId);
          if (seq !== this._requestSeq || !this._isMounted()) return;
          const list = extractActivitiesList(res);
          this.activities = list.map((a, idx) => normalizeActivity(a, idx));
          if (typeof store?.setState === "function") {
            store.setState({ activities: this.activities });
          }
        } catch (err) {
          if (seq !== this._requestSeq || !this._isMounted()) return;
          console.warn("Failed to load activities:", err);
        } finally {
          if (seq === this._requestSeq) {
            this.isLoading = false;
          }
        }
      },

      init() {
        this.isLoading = false;
        const initialChatId = resolveChatId(null);
        this.loadActivities(initialChatId);

        if (typeof this._unsubscribeStore === "function") {
          this._unsubscribeStore();
        }
        this._unsubscribeStore = store.subscribe((nextState) => {
          if (!this._isMounted()) return;
          const nextChatId = toValidChatId(nextState?.chatId);
          if (nextChatId !== null && String(nextChatId) !== String(this._activeChatId)) {
            this._clearForm();
            this.error = "";
            this.statusMessage = "";
            this.loadActivities(nextChatId);
          }
        });
      },

      destroy() {
        this._requestSeq++;
        this.isLoading = false;
        this.error = "";
        this.statusMessage = "";
        if (typeof this._unsubscribeStore === "function") {
          this._unsubscribeStore();
          this._unsubscribeStore = null;
        }
      },

      startEditActivity(act) {
        if (!act) return;
        this.editingId = getActivityId(act);
        this.name = act.title ?? act.name ?? act._title ?? "";
        this.weight = normalizePoints(act.points ?? act.weight ?? act._points, 1);
        this.error = "";
        this.statusMessage = "";
      },

      resetActivity() {
        this._clearForm();
        this.error = "";
        this.statusMessage = "";
        window.dispatchEvent(
          new CustomEvent("settings:action", {
            detail: { action: "reset-activity" },
          })
        );
      },

      async deleteActivity(act) {
        if (!act || this.submitting || this.deletingId !== null) return;
        const activityId = getActivityId(act);
        if (activityId === null || activityId === undefined || activityId === "") return;

        this.error = "";
        this.statusMessage = "";
        this.deletingId = String(activityId);
        const chatId = resolveChatId(this._activeChatId);
        const encodedId = encodeURIComponent(String(activityId));
        const query = chatId !== null ? { chat_id: chatId } : undefined;
        const groupActivityPath =
          chatId !== null
            ? `/api/groups/${encodeURIComponent(String(chatId))}/activities/${encodedId}`
            : null;

        try {
          if (typeof settingsGateway?.deleteActivity === "function") {
            await settingsGateway.deleteActivity(activityId, chatId ?? undefined);
          } else if (typeof apiRequest === "function") {
            await requestWith405Fallback([
              {
                path: `/api/groups/activities/${encodedId}`,
                options: { method: "DELETE", query },
              },
              ...(groupActivityPath
                ? [{ path: groupActivityPath, options: { method: "DELETE" } }]
                : []),
              {
                path: `/api/activities/${encodedId}`,
                options: { method: "DELETE", query },
              },
              {
                path: `/api/groups/activities/${encodedId}`,
                options: {
                  method: "PATCH",
                  query,
                  body: {
                    is_active: false,
                    archived: true,
                    ...(chatId !== null ? { chat_id: chatId } : {}),
                  },
                },
              },
            ]);
          }

          if (String(this.editingId) === String(activityId)) {
            this._clearForm();
          }

          this.activities = this.activities.filter(
            (item) => String(getActivityId(item)) !== String(activityId)
          );
          if (typeof store?.setState === "function") {
            store.setState({ activities: this.activities });
          }
          this.statusMessage = "Активность удалена";

          window.dispatchEvent(
            new CustomEvent("settings:action", {
              detail: { action: "delete-activity", activityId, handled: true },
            })
          );
        } catch (err) {
          this.error = err?.message || "Не удалось удалить активность";
          console.error("Failed to delete activity:", err);
        } finally {
          this.deletingId = null;
        }
      },

      async saveActivity() {
        if (this.submitting) return;

        this.error = "";
        this.statusMessage = "";
        const cleanTitle = String(this.name || "").trim();
        if (!cleanTitle) {
          this.error = "Укажите название активности";
          return;
        }

        const rawWeight = this.weight;
        if (
          rawWeight !== "" &&
          rawWeight !== null &&
          rawWeight !== undefined &&
          !Number.isFinite(Number(rawWeight))
        ) {
          this.error = "Вес активности должен быть числом";
          return;
        }

        const cleanPoints = normalizePoints(rawWeight, 1);
        const chatId = resolveChatId(this._activeChatId);
        const isEditing =
          this.editingId !== null && this.editingId !== undefined && this.editingId !== "";
        const editingActivityId = this.editingId;

        const apiBody = {
          title: cleanTitle,
          points: cleanPoints,
        };
        if (chatId !== null) {
          apiBody.chat_id = chatId;
        }

        this.submitting = true;
        try {
          let response;
          if (isEditing) {
            const encodedId = encodeURIComponent(String(editingActivityId));
            response =
              typeof settingsGateway?.updateActivity === "function"
                ? await settingsGateway.updateActivity(editingActivityId, apiBody)
                : await requestWith405Fallback([
                    {
                      path: `/api/groups/activities/${encodedId}`,
                      options: { method: "PATCH", body: apiBody },
                    },
                    {
                      path: `/api/groups/activities/${encodedId}`,
                      options: { method: "PUT", body: apiBody },
                    },
                  ]);
          } else {
            response =
              typeof settingsGateway?.createActivity === "function"
                ? await settingsGateway.createActivity(apiBody)
                : await apiRequest("/api/groups/activities", {
                    method: "POST",
                    body: apiBody,
                  });
          }

          const savedActivity =
            response?.activity && typeof response.activity === "object"
              ? response.activity
              : { ...(isEditing ? { id: editingActivityId } : {}), ...apiBody };

          this._clearForm();
          this.statusMessage = isEditing ? "Активность обновлена" : "Активность добавлена";

          await this.loadActivities(chatId);

          window.dispatchEvent(
            new CustomEvent("settings:action", {
              detail: { action: "save-activity", payload: savedActivity },
            })
          );
        } catch (err) {
          this.error = err?.message || "Не удалось сохранить активность";
          console.error("Failed to save activity:", err);
        } finally {
          this.submitting = false;
        }
      },
    };
  };
}

export function registerActivitiesAlpineData(draft, state) {
  if (draft !== undefined) fallbackDraft = draft;
  if (state !== undefined) fallbackState = state;
  if (activitiesComponentRegistered) return;
  activitiesComponentRegistered = true;
  registerAlpineComponent("settingsActivitiesSection", createActivitiesSectionFactory());
}

export function renderActivitiesSection(draft, state) {
  registerActivitiesAlpineData(draft, state);

  return `
    <div class="d-flex flex-column gap-3" x-data="settingsActivitiesSection()">
      <form class="card bg-body-tertiary border rounded-4" @submit.prevent="saveActivity()">
        <div class="card-body d-flex flex-column gap-3">
          <template x-if="error">
            <div class="alert alert-danger py-2 px-3 small mb-0" role="alert" x-text="error"></div>
          </template>

          <template x-if="statusMessage">
            <div class="alert alert-success py-2 px-3 small mb-0" role="status" x-text="statusMessage"></div>
          </template>

          <div class="row g-2">
            <div class="col-12 col-sm-8">
              <label class="form-label small text-body-secondary mb-1" for="settingsActName">Название</label>
              <input
                id="settingsActName"
                type="text"
                class="form-control form-control-sm"
                name="actName"
                x-model="name"
                :disabled="submitting"
                placeholder="Название активности"
              />
            </div>

            <div class="col-12 col-sm-4">
              <label class="form-label small text-body-secondary mb-1" for="settingsActWeight">Вес</label>
              <input
                id="settingsActWeight"
                type="number"
                step="any"
                class="form-control form-control-sm"
                name="actWeight"
                x-model.number="weight"
                :disabled="submitting"
                placeholder="1"
              />
            </div>
          </div>

          <div class="d-flex flex-wrap justify-content-end gap-2">
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              data-settings-action="reset-activity"
              :disabled="submitting"
              @click="resetActivity()"
            >
              <span x-text="editingId !== null ? 'Отмена' : 'Очистить'"></span>
            </button>
            <button
              type="submit"
              class="btn btn-primary btn-sm px-3"
              data-settings-action="save-activity"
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
          <h3 class="h6 fw-bold mb-0">Список активностей</h3>
        </div>
        <div class="card-body">
          <template x-if="isLoading">
            <div data-activity-spinner class="d-flex justify-content-center py-2">
              <span class="spinner-border spinner-border-sm text-body-secondary" role="status" aria-hidden="true"></span>
            </div>
          </template>

          <div
            class="text-center text-body-secondary py-2 small"
            x-show="!isLoading && activities.length === 0"
          >
            Активности пока не добавлены
          </div>

          <div class="list-group list-group-flush" x-show="!isLoading && activities.length > 0">
            <template x-for="(act, idx) in activities" :key="String(act.id ?? act.activity_id ?? idx)">
              <div class="list-group-item bg-transparent d-flex align-items-center justify-content-between gap-2 px-0">
                <span class="fw-semibold" x-text="activityTitle(act, idx)"></span>

                <div class="d-flex align-items-center gap-2 flex-shrink-0">
                  <span class="badge text-bg-secondary" x-text="'Вес: ' + activityWeight(act)"></span>
                  <template x-if="act.id != null || act.activity_id != null">
                    <div class="d-flex align-items-center gap-1">
                      <button
                        type="button"
                        class="btn btn-outline-secondary btn-sm"
                        title="Редактировать активность"
                        aria-label="Редактировать активность"
                        :disabled="submitting || deletingId !== null"
                        @click="startEditActivity(act)"
                      >
                        ✏️
                      </button>
                      <button
                        type="button"
                        class="btn btn-outline-danger btn-sm"
                        data-settings-action="delete-activity"
                        :data-activity-id="act.id ?? act.activity_id"
                        :disabled="submitting || deletingId !== null"
                        @click="deleteActivity(act)"
                      >
                        <span x-show="String(deletingId) !== String(act.id ?? act.activity_id)">Удалить</span>
                        <span x-show="String(deletingId) === String(act.id ?? act.activity_id)">...</span>
                      </button>
                    </div>
                  </template>
                </div>
              </div>
            </template>
          </div>
        </div>
      </section>
    </div>
  `;
}

registerActivitiesAlpineData();