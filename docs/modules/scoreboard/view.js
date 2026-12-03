import { store } from "../../app/store.js";
import { scoreboardApi } from "./api.js";
import { formatScore } from "../../shared/lib/format.js";
import { canManageMatches } from "../../shared/lib/permissions.js";
import { escapeHtml } from "../../shared/ui/layout.js";

function registerScoreboardComponent(payload) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  alpine.data("scoreboardView", () => ({
    gameId: payload.gameId ?? null,
    scoreboardId: payload.scoreboardId ?? null,
    canManage: Boolean(payload.canManage),
    loading: payload.loading ?? false,
    bindingMap: {},
    partialError: payload.partialError || "",
    devices: Array.isArray(payload.devices) ? payload.devices : [],
    liveState: payload.liveState && typeof payload.liveState === "object" ? payload.liveState : {},
    _unsubscribeStore: null,

    formatScore,

    init() {
      this.syncContext();
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
      }
      this._unsubscribeStore = store.subscribe(() => {
        this.syncContext({ reloadOnChange: true });
      });
    },

    destroy() {
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
        this._unsubscribeStore = null;
      }
    },

    syncContext({ reloadOnChange = false } = {}) {
      const st = store.getState();
      const nextGameId = st.gameId ?? null;
      const nextScoreboardId = st.scoreboardId ?? null;
      const changed =
        String(nextGameId) !== String(this.gameId) ||
        String(nextScoreboardId) !== String(this.scoreboardId);

      this.gameId = nextGameId;
      this.scoreboardId = nextScoreboardId;
      this.canManage = canManageMatches(st.user);

      if (reloadOnChange && changed && st.route === "scoreboard") {
        this.reloadData();
      }
    },

    get canBind() {
      return this.canManage && Boolean(this.gameId);
    },

    get formattedLiveScore() {
      return formatScore(this.liveState?.team_a_score, this.liveState?.team_b_score);
    },

    get liveMetaText() {
      const setNum = this.liveState?.set_number || 1;
      const pollSec = this.liveState?.poll_interval_seconds || 3;
      return `Сет: ${setNum} · Интервал опроса: ${pollSec}s`;
    },

    isSelected(deviceId) {
      if (this.scoreboardId === null || this.scoreboardId === undefined || this.scoreboardId === "") {
        return false;
      }
      return String(this.scoreboardId) === String(deviceId);
    },

    isBinding(deviceId) {
      return Boolean(this.bindingMap[String(deviceId)]);
    },

    async reloadData() {
      this.syncContext();
      this.loading = true;
      this.partialError = "";
      try {
        const [devicesRes, stateRes] = await Promise.allSettled([
          scoreboardApi.listDevices(this.gameId),
          scoreboardApi.getState({ gameId: this.gameId, scoreboardId: this.scoreboardId }),
        ]);

        if (devicesRes.status === "rejected" && stateRes.status === "rejected") {
          store.setError(
            devicesRes.reason?.message ||
              stateRes.reason?.message ||
              "Не удалось загрузить данные табло"
          );
          return;
        }

        this.devices =
          devicesRes.status === "fulfilled" && Array.isArray(devicesRes.value?.scoreboards)
            ? devicesRes.value.scoreboards
            : [];
        this.liveState =
          stateRes.status === "fulfilled" && stateRes.value ? stateRes.value : {};

        this.partialError = [
          devicesRes.status === "rejected"
            ? `Устройства: ${devicesRes.reason?.message || "ошибка"}`
            : "",
          stateRes.status === "rejected"
            ? `Состояние: ${stateRes.reason?.message || "ошибка"}`
            : "",
        ]
          .filter(Boolean)
          .join(" · ");
      } finally {
        this.loading = false;
      }
    },

    selectDevice(deviceId) {
      this.scoreboardId = deviceId;
      store.setState({ scoreboardId: deviceId });
      store.setInfo("Табло выбрано");
    },

    async bindDevice(deviceId) {
      this.syncContext();
      const key = String(deviceId ?? "");
      if (!key || !this.gameId || this.isBinding(key)) return;

      this.bindingMap = { ...this.bindingMap, [key]: true };
      try {
        await scoreboardApi.bindGame(deviceId, this.gameId);
        this.scoreboardId = deviceId;
        store.setState({ scoreboardId: deviceId });
        store.setInfo(`Игра #${this.gameId} привязана к табло`);
        await this.reloadData();
      } catch (err) {
        store.setError(err?.message || "Не удалось привязать игру к табло");
      } finally {
        const nextMap = { ...this.bindingMap };
        delete nextMap[key];
        this.bindingMap = nextMap;
      }
    },
  }));
}

export async function renderScoreboardView(container) {
  const targetContainer = container || document.getElementById("route-content");
  if (!targetContainer) return;

  const { gameId, scoreboardId, user } = store.getState();

  targetContainer.innerHTML = `
    <div class="container px-0">
      <div class="card bg-body-tertiary border rounded-4">
        <div class="card-body d-flex align-items-center gap-2 text-body-secondary">
          <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
          <span>Загрузка состояния табло...</span>
        </div>
      </div>
    </div>
  `;

  const [devicesRes, stateRes] = await Promise.allSettled([
    scoreboardApi.listDevices(gameId),
    scoreboardApi.getState({ gameId, scoreboardId }),
  ]);

  if (devicesRes.status === "rejected" && stateRes.status === "rejected") {
    const errMsg = devicesRes.reason?.message || stateRes.reason?.message || "ошибка сети";
    targetContainer.innerHTML = `
      <div class="container px-0">
        <div class="alert alert-danger border rounded-4 mb-0" role="alert">
          Не удалось загрузить данные табло: ${escapeHtml(errMsg)}
        </div>
      </div>
    `;
    return;
  }

  const devices =
    devicesRes.status === "fulfilled" && Array.isArray(devicesRes.value?.scoreboards)
      ? devicesRes.value.scoreboards
      : [];
  const liveState = stateRes.status === "fulfilled" && stateRes.value ? stateRes.value : {};

  const partialError = [
    devicesRes.status === "rejected"
      ? `Устройства: ${devicesRes.reason?.message || "ошибка"}`
      : "",
    stateRes.status === "rejected"
      ? `Состояние: ${stateRes.reason?.message || "ошибка"}`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");

  registerScoreboardComponent({
    gameId,
    scoreboardId,
    canManage: canManageMatches(user),
    loading: false,
    partialError,
    devices,
    liveState,
  });

  targetContainer.innerHTML = `
    <div class="container px-0 d-flex flex-column gap-3" x-data="scoreboardView()" x-init="init()">
      <div class="d-flex align-items-center justify-content-between gap-2">
        <h3 class="h4 fw-bold mb-0">Табло</h3>
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          @click="reloadData()"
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

      <div class="card bg-body-tertiary border rounded-4">
        <div class="card-body d-flex flex-column gap-2 py-3">
          <div class="d-flex align-items-center gap-2">
            <strong>Live-состояние табло</strong>
            <span
              class="badge"
              :class="liveState?.active ? 'text-bg-success' : 'text-bg-secondary'"
              x-text="liveState?.active ? 'active' : 'idle'"
            ></span>
          </div>
          <div class="display-5 fw-bold font-monospace text-center py-2" x-text="formattedLiveScore"></div>
          <div class="small text-body-secondary text-center" x-text="liveMetaText"></div>
        </div>
      </div>

      <div class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2">
          <h4 class="h6 fw-bold mb-0">Устройства</h4>
        </div>
        <div class="card-body">
          <template x-if="devices.length === 0">
            <div class="text-center text-body-secondary py-3 small">Табло не зарегистрированы</div>
          </template>

          <div class="d-flex flex-column gap-2" x-show="devices.length > 0">
            <template x-for="(d, idx) in devices" :key="String(d.id ?? idx)">
              <div class="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2 p-3 rounded-3 bg-body border">
                <div class="d-flex flex-wrap align-items-center gap-2">
                  <strong x-text="d.name"></strong>
                  <span
                    class="badge"
                    :class="d.online ? 'text-bg-success' : 'text-bg-danger'"
                    x-text="d.online ? 'online' : 'offline'"
                  ></span>
                  <span
                    class="text-body-secondary small"
                    x-show="d.active_game_id"
                    x-text="'· Игра #' + d.active_game_id"
                  ></span>
                </div>

                <div class="d-flex flex-wrap align-items-center gap-2">
                  <button
                    type="button"
                    class="btn btn-sm"
                    :class="isSelected(d.id) ? 'btn-primary' : 'btn-outline-secondary'"
                    @click="selectDevice(d.id)"
                    x-text="isSelected(d.id) ? 'Выбрано' : 'Выбрать табло'"
                  ></button>
                  <button
                    type="button"
                    class="btn btn-outline-success btn-sm"
                    x-show="canBind"
                    :disabled="isBinding(d.id)"
                    @click="bindDevice(d.id)"
                  >
                    <span x-show="isBinding(d.id)" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                    <span>Привязать игру</span>
                  </button>
                </div>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>
  `;
}