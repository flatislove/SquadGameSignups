import { store } from "../../app/store.js";
import { groupsApi } from "./api.js";
import { canManageGroup } from "../../shared/lib/permissions.js";
import { escapeHtml } from "../../shared/ui/layout.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

function isHttpUrl(val) {
  if (!val) return false;
  return /^https?:\/\//i.test(String(val).trim());
}

function registerGroupsComponent(payload) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  alpine.data("groupsView", () => ({
    chatId: payload.chatId ?? null,
    canManage: Boolean(payload.canManage),
    loading: payload.loading ?? false,
    partialError: payload.partialError || "",
    savingGroup: false,
    savingVenue: false,
    groups: Array.isArray(payload.groups) ? payload.groups : [],
    venues: Array.isArray(payload.venues) ? payload.venues : [],
    groupForm: {
      chat_id: payload.chatId ?? "",
      title: "",
      use_scoreboard: false,
    },
    venueForm: {
      name: "",
      map_link: "",
    },

    init() {
      this.syncContext();
    },

    syncContext() {
      const st = store.getState();
      this.chatId = st.chatId ?? null;
      this.canManage = canManageGroup(st.user);
      if ((this.groupForm.chat_id === "" || this.groupForm.chat_id === null) && st.chatId) {
        this.groupForm.chat_id = st.chatId;
      }
    },

    isHttpUrl,

    isActiveGroup(groupChatId) {
      if (this.chatId === null || this.chatId === undefined || this.chatId === "") return false;
      return Number(this.chatId) === Number(groupChatId);
    },

    async reloadAll() {
      this.syncContext();
      this.loading = true;
      this.partialError = "";
      try {
        const [groupsRes, venuesRes] = await Promise.allSettled([
          groupsApi.listGroups(),
          groupsApi.listVenues(this.chatId),
        ]);

        this.groups =
          groupsRes.status === "fulfilled" && Array.isArray(groupsRes.value?.groups)
            ? groupsRes.value.groups
            : [];
        this.venues =
          venuesRes.status === "fulfilled" && Array.isArray(venuesRes.value?.venues)
            ? venuesRes.value.venues
            : [];

        this.partialError = [
          groupsRes.status === "rejected"
            ? `Группы: ${groupsRes.reason?.message || "ошибка"}`
            : "",
          venuesRes.status === "rejected"
            ? `Площадки: ${venuesRes.reason?.message || "ошибка"}`
            : "",
        ]
          .filter(Boolean)
          .join(" · ");
      } finally {
        this.loading = false;
      }
    },

    selectGroup(rawChatId) {
      const selected = Number(rawChatId);
      if (!Number.isFinite(selected) || selected === 0) return;

      try {
        localStorage.setItem(ACTIVE_GROUP_STORAGE_KEY, String(selected));
      } catch {
        // игнорируем ошибки доступа к localStorage
      }

      store.setState({ chatId: selected, gameId: null, matchId: null });
      const alpineApp = window.Alpine?.store?.("app");
      if (alpineApp) {
        alpineApp.chatId = selected;
        alpineApp.gameId = null;
        alpineApp.matchId = null;
      }

      this.chatId = selected;
      this.groupForm.chat_id = selected;
      store.setInfo(`Выбрана группа ${selected}`);
    },

    async saveGroup() {
      const parsedChatId = Number(this.groupForm.chat_id);
      const cleanTitle = String(this.groupForm.title || "").trim();
      if (!Number.isFinite(parsedChatId) || parsedChatId === 0 || !cleanTitle || this.savingGroup) {
        return;
      }

      this.savingGroup = true;
      try {
        await groupsApi.upsertGroup({
          chat_id: parsedChatId,
          title: cleanTitle,
          settings: {
            use_scoreboard: Boolean(this.groupForm.use_scoreboard),
          },
        });
        store.setInfo("Группа сохранена");
        this.groupForm.title = "";
        this.groupForm.use_scoreboard = false;
        await this.reloadAll();
      } catch (err) {
        store.setError(err?.message || "Не удалось сохранить группу");
      } finally {
        this.savingGroup = false;
      }
    },

    async addVenue() {
      const cleanName = String(this.venueForm.name || "").trim();
      const cleanLink = String(this.venueForm.map_link || "").trim();
      const currentChatId = Number(store.getState().chatId ?? this.chatId);

      if (!cleanName || this.savingVenue) return;
      if (!Number.isFinite(currentChatId) || currentChatId === 0) {
        store.setError("Сначала выберите группу для добавления площадки");
        return;
      }

      this.savingVenue = true;
      try {
        await groupsApi.createVenue({
          chat_id: currentChatId,
          name: cleanName,
          map_link: cleanLink,
        });
        store.setInfo("Площадка добавлена");
        this.venueForm.name = "";
        this.venueForm.map_link = "";
        await this.reloadAll();
      } catch (err) {
        store.setError(err?.message || "Не удалось добавить площадку");
      } finally {
        this.savingVenue = false;
      }
    },
  }));
}

export async function renderGroupsView(container) {
  const target = container || document.getElementById("route-content");
  if (!target) return;

  const state = store.getState();
  const { chatId, user } = state;

  target.innerHTML = `
    <div class="container px-0">
      <div class="card bg-body-tertiary border rounded-4">
        <div class="card-body d-flex align-items-center gap-2 text-body-secondary">
          <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
          <span>Загрузка групп и площадок...</span>
        </div>
      </div>
    </div>
  `;

  const [groupsRes, venuesRes] = await Promise.allSettled([
    groupsApi.listGroups(),
    groupsApi.listVenues(chatId),
  ]);

  const groups =
    groupsRes.status === "fulfilled" && Array.isArray(groupsRes.value?.groups)
      ? groupsRes.value.groups
      : [];
  const venues =
    venuesRes.status === "fulfilled" && Array.isArray(venuesRes.value?.venues)
      ? venuesRes.value.venues
      : [];

  const partialError = [
    groupsRes.status === "rejected"
      ? `Группы: ${groupsRes.reason?.message || "ошибка"}`
      : "",
    venuesRes.status === "rejected"
      ? `Площадки: ${venuesRes.reason?.message || "ошибка"}`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");

  registerGroupsComponent({
    chatId,
    canManage: canManageGroup(user),
    loading: false,
    partialError,
    groups,
    venues,
  });

  target.innerHTML = `
    <div class="container px-0 d-flex flex-column gap-3" x-data="groupsView()" x-init="init()">
      <div class="d-flex align-items-center justify-content-between gap-2">
        <h3 class="h4 fw-bold mb-0">Группы и площадки</h3>
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          @click="reloadAll()"
          :disabled="loading"
        >
          <span x-show="loading" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
          <span>Обновить</span>
        </button>
      </div>

      <template x-if="partialError">
        <div class="alert alert-danger border rounded-4 mb-0" role="alert">
          ${escapeHtml(partialError)}
        </div>
      </template>

      <template x-if="canManage">
        <div class="d-flex flex-column gap-3">
          <form class="card bg-body-tertiary border rounded-4" @submit.prevent="saveGroup()">
            <div class="card-header bg-transparent border-bottom pt-3 pb-2">
              <h4 class="h6 fw-bold mb-0">Добавить или обновить группу</h4>
            </div>
            <div class="card-body">
              <div class="row g-2 align-items-center">
                <div class="col-12 col-sm-4">
                  <input
                    type="number"
                    class="form-control form-control-sm"
                    placeholder="chat_id"
                    x-model="groupForm.chat_id"
                    required
                  />
                </div>
                <div class="col-12 col-sm-5">
                  <input
                    type="text"
                    class="form-control form-control-sm"
                    placeholder="Название группы"
                    x-model="groupForm.title"
                    required
                  />
                </div>
                <div class="col-6 col-sm-3">
                  <div class="form-check form-switch mb-0">
                    <input
                      id="useScoreboardSwitch"
                      class="form-check-input"
                      type="checkbox"
                      role="switch"
                      x-model="groupForm.use_scoreboard"
                    />
                    <label class="form-check-label small text-body-secondary" for="useScoreboardSwitch">
                      Табло
                    </label>
                  </div>
                </div>
                <div class="col-6 col-sm-12 d-flex justify-content-end pt-1">
                  <button type="submit" class="btn btn-primary btn-sm px-3" :disabled="savingGroup">
                    <span x-show="savingGroup" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                    <span>Сохранить группу</span>
                  </button>
                </div>
              </div>
            </div>
          </form>

          <form class="card bg-body-tertiary border rounded-4" @submit.prevent="addVenue()">
            <div class="card-header bg-transparent border-bottom pt-3 pb-2">
              <h4 class="h6 fw-bold mb-0">Добавить площадку</h4>
            </div>
            <div class="card-body">
              <div class="row g-2 align-items-center">
                <div class="col-12 col-sm-5">
                  <input
                    type="text"
                    class="form-control form-control-sm"
                    placeholder="Название зала"
                    x-model="venueForm.name"
                    required
                  />
                </div>
                <div class="col-12 col-sm-5">
                  <input
                    type="text"
                    class="form-control form-control-sm"
                    placeholder="Ссылка на 2ГИС / карты"
                    x-model="venueForm.map_link"
                  />
                </div>
                <div class="col-12 col-sm-2 d-flex justify-content-end">
                  <button type="submit" class="btn btn-primary btn-sm w-100" :disabled="savingVenue">
                    <span x-show="savingVenue" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                    <span>Добавить зал</span>
                  </button>
                </div>
              </div>
            </div>
          </form>
        </div>
      </template>

      <div class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2">
          <h4 class="h6 fw-bold mb-0">Группы</h4>
        </div>
        <div class="card-body">
          <template x-if="groups.length === 0">
            <div class="text-center text-body-secondary py-3 small">Группы не найдены</div>
          </template>
          <div class="table-responsive" x-show="groups.length > 0">
            <table class="table table-dark table-hover table-sm align-middle mb-0">
              <thead>
                <tr>
                  <th>Название</th>
                  <th>chat_id</th>
                  <th>Табло</th>
                  <th class="text-end"></th>
                </tr>
              </thead>
              <tbody>
                <template x-for="g in groups" :key="String(g.chat_id)">
                  <tr>
                    <td class="fw-semibold" x-text="g.title"></td>
                    <td class="text-body-secondary small" x-text="g.chat_id"></td>
                    <td>
                      <span
                        class="badge"
                        :class="g.settings?.use_scoreboard ? 'text-bg-success' : 'text-bg-secondary'"
                        x-text="g.settings?.use_scoreboard ? 'Да' : 'Нет'"
                      ></span>
                    </td>
                    <td class="text-end">
                      <button
                        type="button"
                        class="btn btn-sm"
                        :class="isActiveGroup(g.chat_id) ? 'btn-success' : 'btn-outline-secondary'"
                        @click="selectGroup(g.chat_id)"
                        x-text="isActiveGroup(g.chat_id) ? 'Выбрана' : 'Выбрать'"
                      ></button>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2">
          <h4 class="h6 fw-bold mb-0">Площадки</h4>
        </div>
        <div class="card-body">
          <template x-if="venues.length === 0">
            <div class="text-center text-body-secondary py-3 small">Площадки не найдены</div>
          </template>
          <div class="table-responsive" x-show="venues.length > 0">
            <table class="table table-dark table-hover table-sm align-middle mb-0">
              <thead>
                <tr>
                  <th>Название</th>
                  <th>Ссылка</th>
                </tr>
              </thead>
              <tbody>
                <template x-for="v in venues" :key="String(v.id ?? v.name)">
                  <tr>
                    <td class="fw-semibold" x-text="v.name"></td>
                    <td class="text-body-secondary small">
                      <template x-if="isHttpUrl(v.map_link)">
                        <a
                          class="link-info text-decoration-none"
                          :href="String(v.map_link).trim()"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Карта
                        </a>
                      </template>
                      <template x-if="!isHttpUrl(v.map_link)">
                        <span x-text="v.map_link ? String(v.map_link).trim() : '—'"></span>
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