import { store } from "../../app/store.js";
import {
  SETTINGS_SECTIONS,
  getActiveSettingsSection,
  setActiveSettingsSection,
  createReminderItem,
  createInitialSettingsDraft,
  ensureSettingsAlpineStore,
} from "./settings.js";
import { settingsService } from "./service.js";
import {
  renderAnnouncementsSection,
  registerAnnouncementsAlpineData,
} from "./sections/announcements.js";
import {
  renderGameDaySection,
  registerGameDayAlpineData,
} from "./sections/game-day.js";
import {
  renderScoreboardSection,
  registerScoreboardAlpineData,
} from "./sections/scoreboard.js";
import {
  renderGroupConfigSection,
  registerGroupConfigAlpineData,
} from "./sections/group-config.js";
import {
  renderPlayersSection,
  registerPlayersAlpineData,
} from "./sections/players.js";
import {
  renderActivitiesSection,
  registerActivitiesAlpineData,
} from "./sections/activities.js";
import {
  renderVenuesSection,
  registerVenuesAlpineData,
} from "./sections/venues.js";

function toSafeArray(val) {
  return Array.isArray(val) ? val : [];
}

function getSectionMeta(sectionId) {
  return SETTINGS_SECTIONS.find((s) => s.id === sectionId) || null;
}

async function runServiceAction(actionFn, { successMessage = null, onSuccess = null } = {}) {
  store.clearBanners();
  const result = await actionFn();

  if (!result || !result.ok) {
    store.setError(result?.error || "Не удалось выполнить действие");
    return result;
  }

  if (typeof onSuccess === "function") {
    await onSuccess(result.data);
  }

  if (successMessage) {
    store.setInfo(successMessage);
  }

  return result;
}

function registerSettingsShellComponent(initialState, initialDraft, initialSection) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  alpine.data("settingsShellView", () => ({
    sections: SETTINGS_SECTIONS,
    activeSection: initialSection,
    draft: initialDraft,
    _lastChatId: initialState?.chatId ?? null,
    _unsubscribeStore: null,

    get currentSectionTitle() {
      return getSectionMeta(this.activeSection)?.title || "Настройки";
    },

    _syncActiveSection(nextSection) {
      const normalized = setActiveSettingsSection(nextSection);
      this.activeSection = normalized;
      const sStore = window.Alpine?.store?.("settings");
      if (sStore) {
        sStore.activeSection = normalized;
      }
      return normalized;
    },

    _resetGameDayDraft() {
      if (!this.draft?.gameDay) {
        this.draft.gameDay = {
          selectedGameDayId: null,
          selectedGameId: null,
          confirmCloseId: null,
        };
        return;
      }
      this.draft.gameDay.selectedGameDayId = null;
      this.draft.gameDay.selectedGameId = null;
      this.draft.gameDay.confirmCloseId = null;
    },

    returnToMenu2() {
      this._resetGameDayDraft();
      this._syncActiveSection(null);
    },

    init() {
      const latest = store.getState() || {};
      this._lastChatId = latest.chatId ?? null;
      ensureSettingsAlpineStore(latest);
      const settingsStore = window.Alpine?.store?.("settings");
      if (settingsStore) {
        settingsStore.activeSection = this.activeSection;
        settingsStore.draft = this.draft;
      }

      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
      }
      this._unsubscribeStore = store.subscribe(() => {
        const nextState = store.getState() || {};
        const nextChatId = nextState.chatId ?? null;
        if (String(nextChatId) !== String(this._lastChatId)) {
          this._lastChatId = nextChatId;
          this.draft = createInitialSettingsDraft(nextState);
          const nextSec = getActiveSettingsSection();
          this.activeSection = nextSec;
          const sStore = window.Alpine?.store?.("settings");
          if (sStore) {
            sStore.activeSection = nextSec;
            sStore.draft = this.draft;
          }
        }
      });
    },

    destroy() {
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
        this._unsubscribeStore = null;
      }
    },

    selectSection(sectionId) {
      this._resetGameDayDraft();
      this._syncActiveSection(sectionId);
    },

    handleBack() {
      this.returnToMenu2();
    },

    handleShellBack(event) {
      if (this.activeSection !== null && this.activeSection !== undefined) {
        if (event && typeof event.preventDefault === "function") {
          event.preventDefault();
        }
        this.returnToMenu2();
      }
    },

    async handleSectionEvent(event) {
      const detail = event?.detail || {};
      const action = detail.action;
      if (!action) return;

      const latest = store.getState() || {};
      const chatId = latest.chatId;
      const user = latest.user;

      if (detail.payload && typeof detail.payload === "object") {
        if (
          action === "save-announcement" ||
          action === "publish-announcement" ||
          action === "schedule-announcement"
        ) {
          Object.assign(this.draft.announcements, detail.payload);
        } else if (action === "save-group-config") {
          Object.assign(this.draft.groupConfig, detail.payload);
        } else if (action === "save-player") {
          Object.assign(this.draft.players, detail.payload);
        } else if (action === "save-activity") {
          Object.assign(this.draft.activities, detail.payload);
        }
      }

      if (action === "add-reminder") {
        if (!Array.isArray(this.draft.announcements.reminders)) {
          this.draft.announcements.reminders = [];
        }
        this.draft.announcements.reminders.push(createReminderItem());
        return;
      }

      if (action === "remove-reminder" && detail.reminderId !== undefined) {
        this.draft.announcements.reminders = toSafeArray(this.draft.announcements.reminders).filter(
          (r) => String(r?.id) !== String(detail.reminderId)
        );
        return;
      }

      if (action === "reset-announcement") {
        this.draft.announcements = createInitialSettingsDraft(latest).announcements;
        return;
      }

      if (
        action === "save-announcement" ||
        action === "publish-announcement" ||
        action === "schedule-announcement"
      ) {
        if (detail.handled) {
          const savedGame = detail.game && typeof detail.game === "object" ? detail.game : null;
          const nextGameId = savedGame?.id ?? savedGame?.game_id ?? this.draft.announcements.editingId;
          if (savedGame || nextGameId) {
            const prevGames = toSafeArray(latest.games);
            const nextGames =
              savedGame && nextGameId
                ? (() => {
                    const exists = prevGames.some(
                      (g) => String(g?.id ?? g?.game_id) === String(nextGameId)
                    );
                    return exists
                      ? prevGames.map((g) =>
                          String(g?.id ?? g?.game_id) === String(nextGameId)
                            ? { ...g, ...savedGame }
                            : g
                        )
                      : [savedGame, ...prevGames];
                  })()
                : prevGames;
            store.setState({
              ...(nextGameId ? { gameId: nextGameId } : {}),
              ...(savedGame ? { game: savedGame } : {}),
              games: nextGames,
            });
          }
          return;
        }

        const publish = action === "publish-announcement" || action === "schedule-announcement";
        await runServiceAction(
          () =>
            settingsService.saveAnnouncement(this.draft.announcements, {
              chatId,
              user,
              publish,
            }),
          {
            successMessage:
              action === "schedule-announcement"
                ? "Публикация запланирована"
                : publish
                  ? "Анонс опубликован"
                  : "Анонс сохранён",
            onSuccess(data) {
              const savedGame = data?.game;
              const nextGameId = savedGame?.id ?? savedGame?.game_id;
              if (nextGameId) {
                store.setState({ gameId: nextGameId });
              }
            },
          }
        );
        return;
      }

      if (action === "save-group-config") {
        const savedGroup = detail.group && typeof detail.group === "object" ? detail.group : null;
        const nextSettings =
          detail.settings && typeof detail.settings === "object"
            ? detail.settings
            : savedGroup?.settings && typeof savedGroup.settings === "object"
              ? savedGroup.settings
              : null;

        if (savedGroup || nextSettings) {
          const prevGroup =
            latest.group && typeof latest.group === "object" ? latest.group : {};
          store.setState({
            group: {
              ...prevGroup,
              ...(savedGroup || {}),
              settings: {
                ...(prevGroup.settings || {}),
                ...(nextSettings || {}),
              },
            },
          });
        }
        return;
      }

      if (action === "toggle-scoreboard") {
        const enabled = Boolean(detail.useScoreboard);
        this.draft.scoreboard.useScoreboard = enabled;
        if (detail.handled) {
          store.setState({ useScoreboard: enabled });
          return;
        }
        await runServiceAction(
          () =>
            settingsService.toggleScoreboard(enabled, {
              scoreboardId: latest.scoreboardId,
              gameId: latest.gameId,
              user: latest.user,
            }),
          {
            successMessage: enabled ? "Табло включено" : "Табло выключено",
            onSuccess() {
              store.setState({ useScoreboard: enabled });
            },
          }
        );
        return;
      }

      if (action === "open-gameday") {
        this.draft.gameDay.selectedGameDayId = detail.gameId || null;
        this.draft.gameDay.selectedGameId = null;
        return;
      }

      if (action === "back-to-gamedays") {
        this.draft.gameDay.selectedGameDayId = null;
        this.draft.gameDay.selectedGameId = null;
        return;
      }

      if (action === "ask-close-game") {
        this.draft.gameDay.confirmCloseId = detail.gameId || null;
        return;
      }

      if (action === "cancel-close-game") {
        this.draft.gameDay.confirmCloseId = null;
        return;
      }

      if (action === "confirm-close-game") {
        const targetId = detail.gameId;
        const gamesList = toSafeArray(latest.games);
        const targetGame =
          gamesList.find(
            (g, idx) => String(g?.id ?? g?.game_id ?? `active_${idx}`) === String(targetId)
          ) || null;

        await runServiceAction(
          () =>
            settingsService.closeGameDay(targetId, {
              chatId,
              user,
              game: targetGame,
            }),
          {
            successMessage: "Игровой день закрыт",
            onSuccess: () => {
              const nextGames = gamesList.map((g, idx) => {
                const gid = String(g?.id ?? g?.game_id ?? `active_${idx}`);
                if (gid !== String(targetId)) return g;
                return { ...g, status: "closed", is_closed: true, closed: true };
              });
              this.draft.gameDay.confirmCloseId = null;
              store.setState({ games: nextGames });
            },
          }
        );
        return;
      }

      if (action === "reset-player") {
        this.draft.players = createInitialSettingsDraft({}).players;
        return;
      }

      if (action === "edit-player") {
        const idx = Number(detail.playerIndex);
        const players = toSafeArray(latest.players);
        const p = players[idx];
        if (p) {
          this.draft.players = {
            editingPlayerId: p.id ?? idx,
            name: p.name || p.first_name || "",
            username: p.username || p.telegram_username || "",
            telegramId: String(p.telegram_id ?? p.telegramId ?? ""),
            gender: p.gender || "unknown",
          };
        }
        return;
      }

      if (action === "save-player") {
        const savedPlayer = detail.payload;
        if (savedPlayer && typeof savedPlayer === "object") {
          const prevPlayers = toSafeArray(latest.players);
          const targetId = savedPlayer.id ?? savedPlayer.player_id ?? null;
          const nextPlayers =
            targetId != null
              ? (() => {
                  const exists = prevPlayers.some(
                    (item) => String(item?.id ?? item?.player_id) === String(targetId)
                  );
                  return exists
                    ? prevPlayers.map((item) =>
                        String(item?.id ?? item?.player_id) === String(targetId)
                          ? { ...item, ...savedPlayer }
                          : item
                      )
                    : [...prevPlayers, savedPlayer];
                })()
              : [...prevPlayers, savedPlayer];

          store.setState({ players: nextPlayers });
        }
        this.draft.players = createInitialSettingsDraft({}).players;
        return;
      }

      if (action === "delete-player") {
        const targetId = detail.playerId;
        if (targetId != null && detail.handled) {
          const prevPlayers = toSafeArray(latest.players);
          const nextPlayers = prevPlayers.filter(
            (item) => String(item?.id ?? item?.player_id) !== String(targetId)
          );
          store.setState({ players: nextPlayers });
        }
        return;
      }

      if (action === "reset-activity") {
        this.draft.activities = createInitialSettingsDraft({}).activities;
        return;
      }

      if (action === "save-activity") {
        const savedActivity = detail.payload;
        if (savedActivity && typeof savedActivity === "object") {
          const prevActivities = toSafeArray(latest.activities);
          const targetId = savedActivity.id ?? savedActivity.activity_id ?? null;
          const nextActivities =
            targetId != null
              ? (() => {
                  const exists = prevActivities.some(
                    (item) => String(item?.id ?? item?.activity_id) === String(targetId)
                  );
                  return exists
                    ? prevActivities.map((item) =>
                        String(item?.id ?? item?.activity_id) === String(targetId)
                          ? { ...item, ...savedActivity }
                          : item
                      )
                    : [...prevActivities, savedActivity];
                })()
              : [...prevActivities, savedActivity];

          store.setState({ activities: nextActivities });
        }
        this.draft.activities = createInitialSettingsDraft({}).activities;
        return;
      }

      if (action === "delete-activity") {
        const targetId = detail.activityId;
        if (targetId != null && detail.handled) {
          const prevActivities = toSafeArray(latest.activities);
          const nextActivities = prevActivities.filter(
            (item) => String(item?.id ?? item?.activity_id) !== String(targetId)
          );
          store.setState({ activities: nextActivities });
        }
        return;
      }

      if (action === "reset-venue") {
        this.draft.venues = createInitialSettingsDraft({}).venues;
        return;
      }

      if (action === "save-venue") {
        this.draft.venues = createInitialSettingsDraft({}).venues;
      }
    },
  }));
}

export async function renderSettingsView(containerEl) {
  const targetEl = containerEl || document.getElementById("route-content");
  if (!targetEl) return;

  const currentState = store.getState() || {};
  const draft = createInitialSettingsDraft(currentState);
  const activeSection = getActiveSettingsSection();

  registerAnnouncementsAlpineData(draft, currentState);
  registerGameDayAlpineData(draft, currentState);
  registerScoreboardAlpineData(draft, currentState);
  registerGroupConfigAlpineData(draft, currentState);
  registerPlayersAlpineData(draft, currentState);
  registerActivitiesAlpineData(draft, currentState);
  registerVenuesAlpineData();

  registerSettingsShellComponent(currentState, draft, activeSection);

  targetEl.innerHTML = `
    <div
      class="container px-0 d-flex flex-column gap-3"
      x-data="settingsShellView()"
      x-init="init()"
      @settings:action.window="handleSectionEvent($event)"
      @shell:step-back.window="handleShellBack($event)"
    >
      <template x-if="!activeSection">
        <div class="row g-2" aria-label="Разделы настроек">
          <template x-for="sec in sections" :key="sec.id">
            <div class="col-12 col-sm-6 col-md-4">
              <button
                type="button"
                class="card bg-body-tertiary border rounded-4 w-100 text-start h-100 p-3 btn btn-outline-secondary"
                :data-open-section="sec.id"
                @click="selectSection(sec.id)"
              >
                <span class="fw-semibold text-body" x-text="sec.title"></span>
              </button>
            </div>
          </template>
        </div>
      </template>

      <template x-if="activeSection">
        <div class="d-flex flex-column gap-3">
          <div class="d-flex align-items-center justify-content-between gap-2">
            <h2 class="h4 fw-bold mb-0" x-text="currentSectionTitle"></h2>
          </div>

          <div data-settings-panel>
            <template x-if="activeSection === 'announcements'">
              <div>${renderAnnouncementsSection(draft, currentState)}</div>
            </template>
            <template x-if="activeSection === 'game_day'">
              <div>${renderGameDaySection(draft, currentState)}</div>
            </template>
            <template x-if="activeSection === 'scoreboard'">
              <div>${renderScoreboardSection(draft, currentState)}</div>
            </template>
            <template x-if="activeSection === 'group_config'">
              <div>${renderGroupConfigSection(draft, currentState)}</div>
            </template>
            <template x-if="activeSection === 'players'">
              <div>${renderPlayersSection(draft, currentState)}</div>
            </template>
            <template x-if="activeSection === 'activities'">
              <div>${renderActivitiesSection(draft, currentState)}</div>
            </template>
            <template x-if="activeSection === 'venues'">
              <div>${renderVenuesSection()}</div>
            </template>
          </div>
        </div>
      </template>
    </div>
  `;
}