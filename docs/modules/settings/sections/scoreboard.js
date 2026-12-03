import { apiRequest } from "../../../shared/api/client.js";
import { store } from "../../../app/store.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

function resolveChatId() {
  const alpineChatId =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.chatId : undefined;
  const state = store.getState() || {};
  const raw =
    alpineChatId !== undefined && alpineChatId !== null && alpineChatId !== ""
      ? alpineChatId
      : state.chatId ??
        (() => {
          try {
            return localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY);
          } catch {
            return null;
          }
        })();

  if (raw === undefined || raw === null || raw === "") return null;
  const num = Number(raw);
  return Number.isFinite(num) && num !== 0 ? Math.trunc(num) : null;
}

function resolveInitialUseScoreboard(draft, state) {
  const draftVal = draft?.scoreboard?.useScoreboard;
  if (draftVal !== undefined && draftVal !== null) {
    return Boolean(draftVal);
  }
  const stateScoreboardVal = state?.scoreboard?.useScoreboard;
  if (stateScoreboardVal !== undefined && stateScoreboardVal !== null) {
    return Boolean(stateScoreboardVal);
  }
  if (state?.useScoreboard !== undefined && state?.useScoreboard !== null) {
    return Boolean(state.useScoreboard);
  }
  const groupSettingsVal = state?.group?.settings?.use_scoreboard;
  if (groupSettingsVal !== undefined && groupSettingsVal !== null) {
    return Boolean(groupSettingsVal);
  }
  return false;
}

export function registerScoreboardAlpineData(draft, state = {}) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  const initialUseScoreboard = resolveInitialUseScoreboard(draft, state);

  alpine.data("settingsScoreboardSection", () => ({
    useScoreboard: initialUseScoreboard,
    saving: false,
    error: "",

    init() {
      const latest = store.getState() || {};
      this.useScoreboard = resolveInitialUseScoreboard(
        { scoreboard: { useScoreboard: latest.useScoreboard } },
        latest
      );
    },

    async onToggle() {
      const enabled = Boolean(this.useScoreboard);
      const prev = !enabled;
      this.error = "";
      this.saving = true;

      const chatId = resolveChatId();
      const latestState = store.getState() || {};

      try {
        if (typeof apiRequest === "function" && chatId !== null) {
          await apiRequest(`/api/groups/${encodeURIComponent(String(chatId))}/settings`, {
            method: "PATCH",
            body: {
              use_scoreboard: enabled,
              useScoreboard: enabled,
            },
          });
        }

        if (typeof store?.setState === "function") {
          const prevGroup =
            latestState.group && typeof latestState.group === "object" ? latestState.group : {};
          store.setState({
            useScoreboard: enabled,
            scoreboard: {
              ...(latestState.scoreboard && typeof latestState.scoreboard === "object"
                ? latestState.scoreboard
                : {}),
              useScoreboard: enabled,
            },
            group: {
              ...prevGroup,
              settings: {
                ...(prevGroup.settings && typeof prevGroup.settings === "object"
                  ? prevGroup.settings
                  : {}),
                use_scoreboard: enabled,
              },
            },
          });
        }

        window.dispatchEvent(
          new CustomEvent("settings:action", {
            detail: {
              action: "toggle-scoreboard",
              useScoreboard: enabled,
              handled: true,
            },
          })
        );
      } catch (err) {
        this.useScoreboard = prev;
        this.error = err?.message || "Не удалось обновить настройку табло";
        console.error("Failed to toggle scoreboard:", err);
      } finally {
        this.saving = false;
      }
    },
  }));
}

export function renderScoreboardSection(draft, state = {}) {
  registerScoreboardAlpineData(draft, state);

  return `
    <div class="d-flex flex-column gap-2" x-data="settingsScoreboardSection()">
      <template x-if="error">
        <div class="alert alert-danger py-2 px-3 small mb-0" role="alert" x-text="error"></div>
      </template>

      <section class="card bg-body-tertiary border rounded-4">
        <div class="card-body d-flex align-items-center justify-content-between gap-2 py-3">
          <label class="form-check-label fw-semibold mb-0" for="settingsUseScoreboard">
            Использовать табло
          </label>
          <div class="form-check form-switch mb-0">
            <input
              id="settingsUseScoreboard"
              type="checkbox"
              role="switch"
              class="form-check-input"
              name="useScoreboard"
              x-model="useScoreboard"
              :disabled="saving"
              @change="onToggle()"
            />
          </div>
        </div>
      </section>
    </div>
  `;
}