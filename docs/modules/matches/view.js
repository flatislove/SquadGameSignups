import { store } from "../../app/store.js";
import { matchesApi } from "./api.js";
import { formatMatchStatus, formatScore } from "../../shared/lib/format.js";
import { canManageMatches } from "../../shared/lib/permissions.js";
import { escapeHtml } from "../../shared/ui/layout.js";

function registerMatchesComponent(payload) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  alpine.data("matchesView", () => ({
    gameId: payload.gameId ?? null,
    canEdit: Boolean(payload.canEdit),
    busy: false,
    viewError: "",
    teams: Array.isArray(payload.teams) ? payload.teams : [],
    matches: Array.isArray(payload.matches) ? payload.matches : [],
    selectedMatchId: payload.selectedMatchId ?? null,
    _unsubscribeStore: null,

    formatMatchStatus,
    formatScore,

    init() {
      this.syncFromStore();
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
      }
      this._unsubscribeStore = store.subscribe(() => {
        this.syncFromStore();
      });
    },

    destroy() {
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
        this._unsubscribeStore = null;
      }
    },

    syncFromStore() {
      const st = store.getState() || {};
      const nextGameId = st.gameId ?? null;
      this.canEdit = canManageMatches(st.user);

      if (nextGameId && String(nextGameId) !== String(this.gameId)) {
        this.gameId = nextGameId;
        this.selectedMatchId = st.matchId ?? null;
        this.viewError = "";
        this.refreshState(this.selectedMatchId).catch((err) => {
          const msg = err?.message || "Не удалось обновить матчи";
          this.viewError = msg;
          store.setError(msg);
        });
        return;
      }

      if (st.matchId !== undefined && st.matchId !== null && this.selectedMatchId === null) {
        this.selectedMatchId = st.matchId;
      }
    },

    get teamNameMap() {
      return new Map(this.teams.map((t) => [String(t.id), t.name]));
    },

    get currentMatch() {
      if (!this.matches.length) return null;
      return (
        this.matches.find((m) => String(m.id) === String(this.selectedMatchId)) ||
        this.matches.find((m) => m.match_status === "live") ||
        this.matches[0] ||
        null
      );
    },

    get isFinished() {
      return this.currentMatch?.match_status === "finished";
    },

    get nameA() {
      if (!this.currentMatch) return "Команда A";
      return this.teamNameMap.get(String(this.currentMatch.team_a_id)) || "Команда A";
    },

    get nameB() {
      if (!this.currentMatch) return "Команда B";
      return this.teamNameMap.get(String(this.currentMatch.team_b_id)) || "Команда B";
    },

    get formattedScore() {
      if (!this.currentMatch) return "0 : 0";
      return formatScore(this.currentMatch.team_a_score, this.currentMatch.team_b_score);
    },

    matchLabel(match, idx) {
      const a = this.teamNameMap.get(String(match.team_a_id)) || "A";
      const b = this.teamNameMap.get(String(match.team_b_id)) || "B";
      return `#${idx + 1} · Сет ${match.set_number} (${a}–${b})`;
    },

    statusBadgeClass(status) {
      if (status === "live") return "text-bg-success";
      if (status === "finished") return "text-bg-secondary";
      return "text-bg-info";
    },

    async refreshState(preferredMatchId = null) {
      const activeGameId = store.getState()?.gameId ?? this.gameId;
      if (!activeGameId) return;
      this.gameId = activeGameId;

      const stateData = await matchesApi.getState(activeGameId);
      this.teams = Array.isArray(stateData?.teams) ? stateData.teams : [];
      this.matches = Array.isArray(stateData?.matches) ? stateData.matches : [];
      this.viewError = "";
      if (preferredMatchId !== null && preferredMatchId !== undefined) {
        this.selectedMatchId = preferredMatchId;
      }
    },

    async selectMatch(matchId) {
      this.selectedMatchId = matchId;
      this.viewError = "";
      store.setState({ matchId });
    },

    async applyScore(nextA, nextB, nextStatus = null) {
      const current = this.currentMatch;
      if (!current || this.busy || !this.canEdit) return;

      this.busy = true;
      this.viewError = "";
      try {
        await matchesApi.updateScore(current.id, {
          team_a_score: Math.max(0, Number(nextA) || 0),
          team_b_score: Math.max(0, Number(nextB) || 0),
          match_status: nextStatus || current.match_status,
        });
        store.setState({ matchId: current.id });
        await this.refreshState(current.id);
      } catch (err) {
        const msg = err?.message || "Не удалось обновить счёт";
        this.viewError = msg;
        store.setError(msg);
      } finally {
        this.busy = false;
      }
    },

    addPointA() {
      const current = this.currentMatch;
      if (!current) return;
      this.applyScore(Number(current.team_a_score || 0) + 1, Number(current.team_b_score || 0), "live");
    },

    subPointA() {
      const current = this.currentMatch;
      if (!current) return;
      this.applyScore(Number(current.team_a_score || 0) - 1, Number(current.team_b_score || 0));
    },

    addPointB() {
      const current = this.currentMatch;
      if (!current) return;
      this.applyScore(Number(current.team_a_score || 0), Number(current.team_b_score || 0) + 1, "live");
    },

    subPointB() {
      const current = this.currentMatch;
      if (!current) return;
      this.applyScore(Number(current.team_a_score || 0), Number(current.team_b_score || 0) - 1);
    },

    finishMatch() {
      const current = this.currentMatch;
      if (!current) return;
      this.applyScore(Number(current.team_a_score || 0), Number(current.team_b_score || 0), "finished");
    },

    async undoLastAction() {
      const current = this.currentMatch;
      if (!current || this.busy || !this.canEdit) return;

      this.busy = true;
      this.viewError = "";
      try {
        await matchesApi.undoLastAction(this.gameId, current.id);
        store.setInfo("Последнее действие отменено");
        store.setState({ matchId: current.id });
        await this.refreshState(current.id);
      } catch (err) {
        const msg = err?.message || "Не удалось отменить действие";
        this.viewError = msg;
        store.setError(msg);
      } finally {
        this.busy = false;
      }
    },
  }));
}

export async function renderMatchesView(container) {
  const targetContainer = container || document.getElementById("route-content");
  if (!targetContainer) return;

  const { gameId, matchId, user } = store.getState() || {};
  if (!gameId) {
    targetContainer.innerHTML = `
      <div class="container px-0">
        <div class="card bg-body-tertiary border rounded-4">
          <div class="card-body text-center text-body-secondary py-4">
            Сначала выберите игру в разделе «Игры»
          </div>
        </div>
      </div>
    `;
    return;
  }

  targetContainer.innerHTML = `
    <div class="container px-0">
      <div class="card bg-body-tertiary border rounded-4">
        <div class="card-body d-flex align-items-center gap-2 text-body-secondary">
          <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
          <span>Загрузка состояния матчей...</span>
        </div>
      </div>
    </div>
  `;

  let stateData;
  try {
    stateData = await matchesApi.getState(gameId);
  } catch (err) {
    targetContainer.innerHTML = `
      <div class="container px-0">
        <div class="alert alert-danger border rounded-4 mb-0" role="alert">
          Не удалось загрузить матчи: ${escapeHtml(err?.message || "ошибка сети")}
        </div>
      </div>
    `;
    return;
  }

  const teams = Array.isArray(stateData?.teams) ? stateData.teams : [];
  const matches = Array.isArray(stateData?.matches) ? stateData.matches : [];
  const initialCurrent =
    matches.find((m) => String(m.id) === String(matchId)) ||
    matches.find((m) => m.match_status === "live") ||
    matches[0] ||
    null;

  if (!initialCurrent) {
    targetContainer.innerHTML = `
      <div class="container px-0">
        <div class="card bg-body-tertiary border rounded-4">
          <div class="card-body text-center text-body-secondary py-4">
            Матчи по этой игре ещё не созданы
          </div>
        </div>
      </div>
    `;
    return;
  }

  registerMatchesComponent({
    gameId,
    canEdit: canManageMatches(user),
    teams,
    matches,
    selectedMatchId: initialCurrent.id,
  });

  targetContainer.innerHTML = `
    <div class="container px-0 d-flex flex-column gap-3" x-data="matchesView()" x-init="init()">
      <template x-if="viewError">
        <div class="alert alert-danger border rounded-4 py-2 px-3 small mb-0" role="alert" x-text="viewError"></div>
      </template>

      <template x-if="matches.length > 1">
        <div class="card bg-body-tertiary border rounded-4">
          <div class="card-body d-flex flex-wrap align-items-center gap-2 py-3">
            <span class="text-body-secondary small me-1">Матч / сет:</span>
            <template x-for="(m, idx) in matches" :key="String(m.id)">
              <button
                type="button"
                class="btn btn-sm"
                :class="currentMatch && String(m.id) === String(currentMatch.id) ? 'btn-primary' : 'btn-outline-secondary'"
                @click="selectMatch(m.id)"
                x-text="matchLabel(m, idx)"
              ></button>
            </template>
          </div>
        </div>
      </template>

      <template x-if="currentMatch">
        <div class="card bg-body-tertiary border rounded-4">
          <div class="card-body d-flex flex-column gap-3 py-3">
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2">
              <div class="d-flex align-items-center gap-2">
                <strong class="fs-6" x-text="'Сет ' + currentMatch.set_number"></strong>
                <span
                  class="badge"
                  :class="statusBadgeClass(currentMatch.match_status)"
                  x-text="formatMatchStatus(currentMatch.match_status)"
                ></span>
              </div>
              <button
                type="button"
                class="btn btn-outline-secondary btn-sm"
                :disabled="!canEdit || busy"
                @click="undoLastAction()"
              >
                <span x-show="busy" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                <span>Отменить действие (Undo)</span>
              </button>
            </div>

            <div class="text-center py-2">
              <div class="small text-body-secondary mb-1">
                <span class="fw-semibold text-body" x-text="nameA"></span>
                <span class="mx-2">—</span>
                <span class="fw-semibold text-body" x-text="nameB"></span>
              </div>
              <div class="display-5 fw-bold font-monospace" x-text="formattedScore"></div>
            </div>

            <div class="d-flex flex-wrap align-items-center justify-content-center gap-2">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                :disabled="!canEdit || isFinished || busy"
                @click="addPointA()"
                x-text="'+1 ' + nameA"
              ></button>
              <button
                type="button"
                class="btn btn-outline-secondary btn-sm"
                :disabled="!canEdit || isFinished || busy"
                @click="subPointA()"
                x-text="'-1 ' + nameA"
              ></button>
              <button
                type="button"
                class="btn btn-primary btn-sm"
                :disabled="!canEdit || isFinished || busy"
                @click="addPointB()"
                x-text="'+1 ' + nameB"
              ></button>
              <button
                type="button"
                class="btn btn-outline-secondary btn-sm"
                :disabled="!canEdit || isFinished || busy"
                @click="subPointB()"
                x-text="'-1 ' + nameB"
              ></button>
              <button
                type="button"
                class="btn btn-danger btn-sm"
                :disabled="!canEdit || isFinished || busy"
                @click="finishMatch()"
              >
                Завершить матч
              </button>
            </div>
          </div>
        </div>
      </template>
    </div>
  `;
}