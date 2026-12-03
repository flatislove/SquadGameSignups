import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";
import { registerAlpineComponent, ensureAlpineStore } from "../../app/alpine.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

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

function formatWinrate(stats) {
  if (!stats || typeof stats !== "object") return "—";
  if (typeof stats.winrate === "number") {
    return `${stats.winrate.toFixed(1)}%`;
  }
  if (typeof stats.winrate === "string" && stats.winrate.trim()) {
    return stats.winrate;
  }
  const wins = Number(stats.wins ?? stats.won_games ?? 0);
  const games = Number(stats.visits ?? stats.games_played ?? stats.total_games ?? 0);
  if (!games) return "0%";
  return `${((wins / games) * 100).toFixed(1)}%`;
}

function extractReportPayload(data) {
  if (!data || typeof data !== "object") return {};
  if (data.report && typeof data.report === "object") return data.report;
  if (data.data && typeof data.data === "object" && !Array.isArray(data.data)) return data.data;
  return data;
}

function normalizeRosters(data) {
  const source = extractReportPayload(data);

  if (Array.isArray(source?.rosters) && source.rosters.length) {
    return source.rosters.map((roster, idx) => ({
      name: roster.team_name || roster.name || roster.title || `Команда ${idx + 1}`,
      players: Array.isArray(roster.players)
        ? roster.players
        : Array.isArray(roster.members)
          ? roster.members
          : [],
    }));
  }

  if (Array.isArray(source?.lineups) && source.lineups.length) {
    return source.lineups.map((roster, idx) => ({
      name: roster.team_name || roster.name || roster.title || `Команда ${idx + 1}`,
      players: Array.isArray(roster.players) ? roster.players : [],
    }));
  }

  if (Array.isArray(source?.players) && source.players.length) {
    const grouped = new Map();
    for (const p of source.players) {
      const teamName = p.team_name || p.team_title || p.team || "Без команды";
      if (!grouped.has(teamName)) {
        grouped.set(teamName, []);
      }
      grouped.get(teamName).push(p);
    }
    return Array.from(grouped.entries()).map(([name, players]) => ({
      name,
      players,
    }));
  }

  return [];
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
          @click="goBack()"
        >
          ← В меню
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
          <h2 class="h6 fw-bold mb-0">Игры группы</h2>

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
            <div class="list-group rounded-3 overflow-hidden">
              <template x-for="game in games" :key="String(game.id ?? game.game_id)">
                <button
                  type="button"
                  class="list-group-item list-group-item-action d-flex align-items-center justify-content-between gap-2 py-2 px-3"
                  :class="String(selectedGameId) === String(game.id ?? game.game_id) ? 'active' : ''"
                  @click="selectGame(game)"
                >
                  <div class="text-truncate">
                    <span class="fw-semibold" x-text="game.title || ('Игра #' + (game.id ?? game.game_id))"></span>
                    <span class="small ms-2 opacity-75" x-text="game.date ? formatDate(game.date) : ''"></span>
                  </div>
                  <span class="small text-nowrap" x-text="game.score || game.status || 'Открыть'"></span>
                </button>
              </template>
            </div>
          </template>

          <template x-if="selectedGameId !== null">
            <div class="pt-2 border-top d-flex flex-column gap-3">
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
                  <div>
                    <div class="small fw-semibold text-body-secondary mb-2">Игроки</div>
                    <div class="table-responsive">
                      <table class="table table-sm table-striped align-middle mb-0">
                        <thead>
                          <tr>
                            <th>Игрок</th>
                            <th>Команда</th>
                            <th class="text-end">Очки / Рейтинг</th>
                          </tr>
                        </thead>
                        <tbody>
                          <template x-for="(player, idx) in gameReport.players" :key="player.id ?? player.user_id ?? idx">
                            <tr>
                              <td x-text="player.name || player.full_name || player.first_name || ('Игрок ' + (idx + 1))"></td>
                              <td x-text="player.team_name || player.team_title || player.team || '—'"></td>
                              <td class="text-end" x-text="player.points ?? player.rating ?? player.score ?? '—'"></td>
                            </tr>
                          </template>
                          <template x-if="gameReport.players.length === 0">
                            <tr>
                              <td colspan="3" class="text-body-secondary small">Нет данных по игрокам</td>
                            </tr>
                          </template>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div>
                    <div class="small fw-semibold text-body-secondary mb-2">Таблица команд</div>
                    <div class="table-responsive">
                      <table class="table table-sm table-striped align-middle mb-0">
                        <thead>
                          <tr>
                            <th>Команда</th>
                            <th class="text-end">Очки / Сеты</th>
                            <th class="text-end">Место / Результат</th>
                          </tr>
                        </thead>
                        <tbody>
                          <template x-for="(team, idx) in gameReport.teams" :key="team.id ?? team.name ?? idx">
                            <tr>
                              <td x-text="team.name || team.team_name || team.title || ('Команда ' + (idx + 1))"></td>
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

                  <div>
                    <div class="small fw-semibold text-body-secondary mb-2">Составы</div>
                    <div class="row g-2">
                      <template x-for="(roster, idx) in gameReport.rosters" :key="roster.name + '_' + idx">
                        <div class="col-12 col-md-6">
                          <div class="p-3 rounded-3 bg-body border h-100">
                            <div class="fw-semibold small mb-2" x-text="roster.name"></div>
                            <ul class="list-unstyled mb-0 small d-flex flex-column gap-1">
                              <template x-for="(member, mIdx) in roster.players" :key="member.id ?? member.user_id ?? mIdx">
                                <li x-text="typeof member === 'string' ? member : (member.name || member.full_name || member.first_name || ('Игрок ' + (mIdx + 1)))"></li>
                              </template>
                              <template x-if="!roster.players || roster.players.length === 0">
                                <li class="text-body-secondary">Состав не указан</li>
                              </template>
                            </ul>
                          </div>
                        </div>
                      </template>
                      <template x-if="gameReport.rosters.length === 0">
                        <div class="col-12 text-body-secondary small">Составы не указаны</div>
                      </template>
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

    personalStats: {
      visits: 0,
      winrate: "—",
      lastVisit: "—",
    },

    games: [],
    selectedGameId: null,
    gameReport: {
      title: "",
      players: [],
      teams: [],
      rosters: [],
    },

    formatDate(val) {
      return formatDateRu(val);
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
      this.selectedGameId = null;
      this.gameReportError = "";
      this.gameReport = { title: "", players: [], teams: [], rosters: [] };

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
    },

    destroy() {
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
        this._unsubscribeStore = null;
      }
    },

    async loadPersonalSummary() {
      this.loadingSummary = true;
      try {
        const data = await apiRequest("/api/reports/me", {
          query: { chat_id: this.chatId },
        });
        const payload = data?.summary || data?.stats || data || {};
        const visits = Number(payload.visits ?? payload.games_played ?? payload.total_games ?? 0);
        const rawLastVisit =
          payload.last_visit ?? payload.last_game_date ?? payload.last_played_at ?? null;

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

    async selectGame(game) {
      const gameId = game?.id ?? game?.game_id ?? game;
      if (!gameId) return;

      this.selectedGameId = gameId;
      this.loadingGameReport = true;
      this.gameReportError = "";

      try {
        const data = await apiRequest(`/api/games/${gameId}/report`, {
          query: { chat_id: this.chatId },
        });
        const payload = extractReportPayload(data);

        this.gameReport = {
          title:
            payload?.title ||
            data?.title ||
            game?.title ||
            `Игра #${gameId}${game?.date ? ` (${formatDateRu(game.date)})` : ""}`,
          players: Array.isArray(payload?.players) ? payload.players : [],
          teams: Array.isArray(payload?.teams) ? payload.teams : [],
          rosters: normalizeRosters(payload),
        };
      } catch (err) {
        this.gameReportError = "Не удалось загрузить отчёт по игре";
        console.error("Failed to load game report:", err);
      } finally {
        this.loadingGameReport = false;
      }
    },

    goBack() {
      const alpineApp = ensureAlpineStore("app");
      if (alpineApp) {
        alpineApp.route = "menu";
      }
      window.location.assign("./menu.html");
    },
  };
}

registerAlpineComponent("reportsApp", reportsApp);