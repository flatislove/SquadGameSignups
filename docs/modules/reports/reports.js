import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";
import { registerAlpineComponent, ensureAlpineStore } from "../../app/alpine.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";
const UUID_LIKE_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isGuidLike(value) {
  if (value === undefined || value === null) return false;
  const str = String(value).trim();
  if (!str) return false;
  if (UUID_LIKE_RE.test(str)) return true;
  if (/^[0-9a-f]{16,}$/i.test(str) && /[a-f]/i.test(str)) return true;
  return false;
}

function cleanDisplayTitle(rawTitle) {
  if (!rawTitle) return "";
  const str = String(rawTitle).trim();
  if (!str || isGuidLike(str)) return "";
  const stripped = str
    .replace(/\s*[\[(#]?\s*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\s*[\])]?/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return isGuidLike(stripped) ? "" : stripped;
}

function getActiveChatId() {
  const alpineChatId = window.Alpine?.store?.("app")?.chatId;
  if (alpineChatId !== undefined && alpineChatId !== null && alpineChatId !== "") {
    return String(alpineChatId);
  }

  const state = store.getState();
  if (state.chatId !== undefined && state.chatId !== null && state.chatId !== "") {
    return String(state.chatId);
  }

  try {
    return localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function getActiveRoleState() {
  const alpineApp = window.Alpine?.store?.("app");
  const state = store.getState() || {};
  const role = alpineApp?.groupRole ?? state.groupRole ?? "member";
  const roleLabel = alpineApp?.groupRoleLabel ?? state.groupRoleLabel ?? "Участник";
  const canManageUi = Boolean(
    alpineApp?.canManageGroupUi ??
      state.canManageGroupUi ??
      ["owner", "admin"].includes(String(role).toLowerCase())
  );
  return { role, roleLabel, canManageUi };
}

function formatDateRu(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatGameTitle(game, index = 0) {
  if (!game || typeof game !== "object") {
    return `Игра #${Number(index) + 1}`;
  }
  const candidate =
    cleanDisplayTitle(game.title) ||
    cleanDisplayTitle(game.name) ||
    cleanDisplayTitle(game.label);
  if (candidate) return candidate;

  if (game.date) {
    return `Игра от ${formatDateRu(game.date)}`;
  }

  const rawNum = game.number ?? game.game_number ?? game.order;
  if (rawNum !== undefined && rawNum !== null && !isGuidLike(rawNum)) {
    return `Игра #${rawNum}`;
  }

  return `Игра #${Number(index) + 1}`;
}

function formatWinrate(stats) {
  if (!stats || typeof stats !== "object") return "—";
  const rawRate = stats.win_rate ?? stats.winrate;
  if (typeof rawRate === "number") {
    return `${rawRate.toFixed(1)}%`;
  }
  if (typeof rawRate === "string" && rawRate.trim()) {
    return rawRate;
  }
  const wins = Number(stats.wins ?? stats.won_games ?? 0);
  const games = Number(
    stats.visits_count ?? stats.visits ?? stats.games_played ?? stats.total_games ?? 0
  );
  if (!games) return "0%";
  return `${((wins / games) * 100).toFixed(1)}%`;
}

function extractReportPayload(data) {
  if (!data || typeof data !== "object") return {};
  if (data.report && typeof data.report === "object") return data.report;
  if (data.data && typeof data.data === "object" && !Array.isArray(data.data)) return data.data;
  return data;
}

function normalizePlayerActivities(source) {
  if (!source || typeof source !== "object") return [];

  const rawList = Array.isArray(source.activities)
    ? source.activities
    : Array.isArray(source.player_activities)
      ? source.player_activities
      : Array.isArray(source.actions)
        ? source.actions
        : Array.isArray(source.players)
          ? source.players
          : [];

  return rawList.map((item, idx) => {
    const playerName =
      cleanDisplayTitle(item.player_name) ||
      cleanDisplayTitle(item.name) ||
      cleanDisplayTitle(item.full_name) ||
      cleanDisplayTitle(item.first_name) ||
      `Игрок ${idx + 1}`;

    const activityLabel =
      cleanDisplayTitle(item.activity_name) ||
      cleanDisplayTitle(item.activity) ||
      cleanDisplayTitle(item.action) ||
      cleanDisplayTitle(item.type) ||
      cleanDisplayTitle(item.role_name) ||
      "Участие";

    const teamLabel =
      cleanDisplayTitle(item.team_name) ||
      cleanDisplayTitle(item.team_title) ||
      cleanDisplayTitle(item.team) ||
      "—";

    const value =
      item.value ??
      item.count ??
      item.points ??
      item.rating ??
      item.score ??
      item.result ??
      "—";

    return {
      id: item.id ?? item.activity_id ?? item.player_id ?? item.user_id ?? idx,
      playerName,
      activityLabel,
      teamLabel,
      value,
    };
  });
}

export function renderReportsTemplate() {
  return `
    <main
      class="container py-4 d-flex flex-column gap-3"
      style="max-width: 900px;"
      x-data="reportsApp()"
      x-init="init()"
    >
      <div class="d-flex align-items-center justify-content-between gap-2">
        <div class="d-flex align-items-center gap-2">
          <h1 class="h4 fw-bold mb-0">Отчеты</h1>
          <span
            class="badge text-bg-secondary small"
            x-show="roleLabel"
            x-text="roleLabel"
          ></span>
        </div>
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          data-back-menu
          @click="goBack()"
        >
          ← Назад
        </button>
      </div>

      <template x-if="error">
        <div class="alert alert-warning border rounded-4 mb-0" role="alert" x-text="error"></div>
      </template>

      <!-- Блок 1: Персональная информация -->
      <section class="card bg-body-tertiary border rounded-4 shadow-sm" aria-label="Персональная информация">
        <div class="card-body py-3 px-3 px-sm-4">
          <h2 class="h6 fw-bold mb-3">Персональная информация</h2>

          <template x-if="loadingSummary">
            <div class="d-flex align-items-center gap-2 text-body-secondary small">
              <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
              <span>Загрузка статистики...</span>
            </div>
          </template>

          <template x-if="!loadingSummary">
            <div class="row g-3">
              <div class="col-12 col-sm-4">
                <div class="p-3 rounded-3 bg-body border h-100">
                  <div class="text-body-secondary small">Количество посещений</div>
                  <div class="fs-5 fw-bold mt-1" x-text="personalStats.visits"></div>
                </div>
              </div>
              <div class="col-12 col-sm-4">
                <div class="p-3 rounded-3 bg-body border h-100">
                  <div class="text-body-secondary small">Винрейт</div>
                  <div class="fs-5 fw-bold mt-1" x-text="personalStats.winrate"></div>
                </div>
              </div>
              <div class="col-12 col-sm-4">
                <div class="p-3 rounded-3 bg-body border h-100">
                  <div class="text-body-secondary small">Дата последнего посещения</div>
                  <div class="fs-5 fw-bold mt-1" x-text="personalStats.lastVisit"></div>
                </div>
              </div>
            </div>
          </template>
        </div>
      </section>

      <!-- Блок 2: Список всех игр группы и отчет по выбранной игре -->
      <section class="card bg-body-tertiary border rounded-4 shadow-sm" aria-label="Игры группы">
        <div class="card-body py-3 px-3 px-sm-4 d-flex flex-column gap-3">
          <div class="d-flex align-items-center justify-content-between gap-2">
            <h2 class="h6 fw-bold mb-0">Игры группы</h2>
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              x-show="selectedGameId !== null"
              @click="clearSelectedGame()"
            >
              К списку игр
            </button>
          </div>

          <template x-if="loadingGames">
            <div class="d-flex align-items-center gap-2 text-body-secondary small">
              <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
              <span>Загрузка списка игр...</span>
            </div>
          </template>

          <template x-if="!loadingGames && games.length === 0">
            <div class="text-body-secondary small">В выбранной группе пока нет игр.</div>
          </template>

          <template x-if="!loadingGames && games.length > 0">
            <div class="d-flex flex-column gap-2">
              <template x-for="(game, idx) in games" :key="String(game.id ?? game.game_id ?? idx)">
                <div
                  class="card bg-body border rounded-3"
                  :class="String(selectedGameId) === String(game.id ?? game.game_id ?? idx) ? 'border-primary' : ''"
                >
                  <button
                    type="button"
                    class="btn text-start w-100 d-flex align-items-center justify-content-between gap-2 py-2 px-3"
                    @click="selectGame(game, idx)"
                  >
                    <div class="text-truncate">
                      <div class="fw-semibold text-truncate" x-text="gameTitle(game, idx)"></div>
                      <div class="small text-body-secondary" x-text="game.date ? formatDate(game.date) : ''"></div>
                    </div>
                    <span class="badge text-bg-light border text-body text-nowrap" x-text="game.score || game.status || 'Отчет'"></span>
                  </button>
                </div>
              </template>
            </div>
          </template>

          <template x-if="selectedGameId !== null">
            <div class="pt-3 border-top d-flex flex-column gap-3">
              <h3 class="h6 fw-bold mb-0" x-text="gameReport.title || 'Отчет по игре'"></h3>

              <template x-if="loadingGameReport">
                <div class="d-flex align-items-center gap-2 text-body-secondary small">
                  <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                  <span>Загрузка отчета по игре...</span>
                </div>
              </template>

              <template x-if="gameReportError">
                <div class="alert alert-danger border rounded-3 mb-0 py-2 px-3 small" x-text="gameReportError"></div>
              </template>

              <template x-if="!loadingGameReport && !gameReportError">
                <div class="d-flex flex-column gap-3">
                  <!-- Блок 1 отчёта: Таблица команд с результатами -->
                  <div class="p-3 rounded-3 bg-body border">
                    <div class="small fw-semibold mb-2">Команды и результаты</div>
                    <div class="table-responsive">
                      <table class="table table-sm table-striped align-middle mb-0">
                        <thead>
                          <tr>
                            <th>Команда</th>
                            <th class="text-end">Результат / Очки</th>
                            <th class="text-end">Место</th>
                          </tr>
                        </thead>
                        <tbody>
                          <template x-for="(team, idx) in gameReport.teams" :key="team.id ?? team.name ?? idx">
                            <tr>
                              <td x-text="teamLabel(team, idx)"></td>
                              <td class="text-end" x-text="team.score ?? team.points ?? team.sets ?? '—'"></td>
                              <td class="text-end" x-text="team.place ?? team.rank ?? team.result ?? '—'"></td>
                            </tr>
                          </template>
                          <template x-if="gameReport.teams.length === 0">
                            <tr>
                              <td colspan="3" class="text-body-secondary small">Нет данных по командам</td>
                            </tr>
                          </template>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <!-- Блок 2 отчёта: Таблица с активностями игроков -->
                  <div class="p-3 rounded-3 bg-body border">
                    <div class="small fw-semibold mb-2">Активности игроков</div>
                    <div class="table-responsive">
                      <table class="table table-sm table-striped align-middle mb-0">
                        <thead>
                          <tr>
                            <th>Игрок</th>
                            <th>Активность</th>
                            <th>Команда</th>
                            <th class="text-end">Показатель</th>
                          </tr>
                        </thead>
                        <tbody>
                          <template x-for="(row, idx) in gameReport.activities" :key="row.id ?? idx">
                            <tr>
                              <td x-text="row.playerName"></td>
                              <td x-text="row.activityLabel"></td>
                              <td x-text="row.teamLabel"></td>
                              <td class="text-end" x-text="row.value"></td>
                            </tr>
                          </template>
                          <template x-if="gameReport.activities.length === 0">
                            <tr>
                              <td colspan="4" class="text-body-secondary small">Нет данных по активностям игроков</td>
                            </tr>
                          </template>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </template>
        </div>
      </section>
    </main>
  `;
}

export async function renderReportsView(container) {
  if (!container) return;
  container.innerHTML = renderReportsTemplate();
}

export function reportsApp() {
  return {
    chatId: "",
    role: "member",
    roleLabel: "Участник",
    canManageGroupUi: false,
    loadingSummary: false,
    loadingGames: false,
    loadingGameReport: false,
    error: "",
    gameReportError: "",
    _unsubscribeStore: null,
    _onStepBack: null,

    personalStats: {
      visits: 0,
      winrate: "—",
      lastVisit: "—",
    },

    games: [],
    selectedGameId: null,
    gameReport: {
      title: "",
      teams: [],
      activities: [],
    },

    formatDate(val) {
      return formatDateRu(val);
    },

    gameTitle(game, idx = 0) {
      return formatGameTitle(game, idx);
    },

    teamLabel(team, idx = 0) {
      return (
        cleanDisplayTitle(team?.name) ||
        cleanDisplayTitle(team?.team_name) ||
        cleanDisplayTitle(team?.title) ||
        `Команда ${idx + 1}`
      );
    },

    clearSelectedGame() {
      this.selectedGameId = null;
      this.gameReportError = "";
      this.gameReport = { title: "", teams: [], activities: [] };
    },

    syncRoleFromGlobal() {
      const roleState = getActiveRoleState();
      this.role = roleState.role;
      this.roleLabel = roleState.roleLabel;
      this.canManageGroupUi = roleState.canManageUi;
    },

    async reloadForChat(nextChatId) {
      this.chatId = String(nextChatId || "");
      this.syncRoleFromGlobal();
      this.clearSelectedGame();

      if (!this.chatId) {
        this.error = "Не выбрана группа";
        this.games = [];
        return;
      }

      this.error = "";
      await Promise.all([this.loadPersonalSummary(), this.loadGamesList()]);
    },

    async init() {
      this.syncRoleFromGlobal();
      await this.reloadForChat(getActiveChatId());

      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
      }
      this._unsubscribeStore = store.subscribe(() => {
        this.syncRoleFromGlobal();
        const nextChatId = getActiveChatId();
        if (nextChatId !== this.chatId) {
          this.reloadForChat(nextChatId);
        }
      });

      if (typeof this._onStepBack === "function") {
        window.removeEventListener("shell:step-back", this._onStepBack);
      }
      this._onStepBack = (event) => {
        if (this.selectedGameId !== null) {
          event.preventDefault();
          this.clearSelectedGame();
        }
      };
      window.addEventListener("shell:step-back", this._onStepBack);
    },

    destroy() {
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
        this._unsubscribeStore = null;
      }
      if (typeof this._onStepBack === "function") {
        window.removeEventListener("shell:step-back", this._onStepBack);
        this._onStepBack = null;
      }
    },

    async loadPersonalSummary() {
      this.loadingSummary = true;
      try {
        const data = await apiRequest("/api/reports/me", {
          query: { chat_id: this.chatId },
        });
        const payload = data?.summary || data?.stats || data || {};
        const visits = Number(
          payload.visits_count ?? payload.visits ?? payload.games_played ?? payload.total_games ?? 0
        );
        const rawLastVisit =
          payload.last_visit_date ??
          payload.last_visit ??
          payload.last_game_date ??
          payload.last_played_at ??
          null;

        this.personalStats = {
          visits: Number.isFinite(visits) ? visits : 0,
          winrate: formatWinrate(payload),
          lastVisit: formatDateRu(rawLastVisit),
        };
      } catch (err) {
        console.error("Failed to load personal report stats:", err);
      } finally {
        this.loadingSummary = false;
      }
    },

    async loadGamesList() {
      this.loadingGames = true;
      this.error = "";
      try {
        const data = await apiRequest("/api/games", {
          query: { chat_id: this.chatId },
        });
        const list = Array.isArray(data?.games)
          ? data.games
          : Array.isArray(data)
            ? data
            : [];
        this.games = list;
      } catch (err) {
        this.error = "Не удалось загрузить список игр группы";
        console.error("Failed to load group games:", err);
      } finally {
        this.loadingGames = false;
      }
    },

    async selectGame(game, idx = 0) {
      const gameId = game?.id ?? game?.game_id ?? game;
      if (!gameId) return;

      this.selectedGameId = gameId;
      this.loadingGameReport = true;
      this.gameReportError = "";

      try {
        const data = await apiRequest(`/api/reports/game/${encodeURIComponent(String(gameId))}`, {
          query: { chat_id: this.chatId },
        });
        const payload = extractReportPayload(data);

        const resolvedTitle =
          cleanDisplayTitle(payload?.title) ||
          cleanDisplayTitle(data?.title) ||
          formatGameTitle(game, idx);

        this.gameReport = {
          title: resolvedTitle,
          teams: Array.isArray(payload?.teams) ? payload.teams : [],
          activities: normalizePlayerActivities(payload),
        };
      } catch (err) {
        this.gameReportError = "Не удалось загрузить отчёт по игре";
        console.error("Failed to load game report:", err);
      } finally {
        this.loadingGameReport = false;
      }
    },

    goBack() {
      if (this.selectedGameId !== null) {
        this.clearSelectedGame();
        return;
      }

      const stepEvent = new CustomEvent("shell:step-back", {
        cancelable: true,
        detail: { source: "reports-back" },
      });
      if (!window.dispatchEvent(stepEvent) || stepEvent.defaultPrevented) {
        return;
      }

      const alpineApp = ensureAlpineStore("app");
      if (alpineApp) {
        alpineApp.route = "menu";
      }
      window.location.assign("./menu.html");
    },
  };
}

registerAlpineComponent("reportsApp", reportsApp);