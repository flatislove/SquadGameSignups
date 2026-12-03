import { store } from "../../app/store.js";
import { escapeHtml } from "../../shared/ui/layout.js";
import {
  SETTINGS_SECTIONS,
  getActiveSettingsSection,
  setActiveSettingsSection,
  createReminderItem,
  createInitialSettingsDraft,
  bindSettingsEvents,
} from "./settings.js";
import { settingsService } from "./service.js";
import { renderAnnouncementsSection } from "./sections/announcements.js";
import { renderGameDaySection } from "./sections/game-day.js";
import { renderScoreboardSection } from "./sections/scoreboard.js";
import { renderGroupConfigSection } from "./sections/group-config.js";
import { renderPlayersSection } from "./sections/players.js";
import { renderActivitiesSection } from "./sections/activities.js";
import { renderVenuesSection } from "./sections/venues.js";

const SETTINGS_STYLE_ID = "settings-module-style";

const FIELD_MAP = {
  annDate: ["announcements", "date"],
  annStartTime: ["announcements", "startTime"],
  annEndTime: ["announcements", "endTime"],
  annVenueId: ["announcements", "venueId"],
  annPrice: ["announcements", "price"],
  annSpotsLimit: ["announcements", "spotsLimit"],
  annOrganizerName: ["announcements", "organizerName"],
  annOrganizerRequisites: ["announcements", "organizerRequisites"],

  cfgBasePrice: ["groupConfig", "basePrice"],
  cfgSpotsCount: ["groupConfig", "spotsCount"],
  cfgStartTime: ["groupConfig", "startTime"],
  cfgEndTime: ["groupConfig", "endTime"],
  cfgVenueId: ["groupConfig", "venueId"],
  cfgOrganizer: ["groupConfig", "organizer"],
  cfgRequisites: ["groupConfig", "requisites"],

  playerName: ["players", "name"],
  playerUsername: ["players", "username"],
  playerTelegramId: ["players", "telegramId"],

  actName: ["activities", "name"],
  actWeight: ["activities", "weight"],

  venueName: ["venues", "name"],
  venueMapUrl: ["venues", "mapUrl"],
};

function ensureSettingsStylesheet() {
  if (document.getElementById(SETTINGS_STYLE_ID)) return;
  const link = document.createElement("link");
  link.id = SETTINGS_STYLE_ID;
  link.rel = "stylesheet";
  link.href = new URL("./settings.css", import.meta.url).toString();
  document.head.appendChild(link);
}

function getSectionMeta(sectionId) {
  return SETTINGS_SECTIONS.find((s) => s.id === sectionId) || null;
}

function setDraftField(draft, target) {
  if (target.dataset?.reminderDay) {
    const item = draft.announcements.reminders.find((r) => r.id === target.dataset.reminderDay);
    if (item) item.day = target.value;
    return true;
  }

  if (target.dataset?.reminderTime) {
    const item = draft.announcements.reminders.find((r) => r.id === target.dataset.reminderTime);
    if (item) item.time = target.value;
    return true;
  }

  const path = FIELD_MAP[target.name];
  if (!path) return false;

  const [sectionKey, propKey] = path;
  if (draft[sectionKey]) {
    draft[sectionKey][propKey] = target.value;
    return true;
  }
  return false;
}

function renderMenuCards() {
  const cardsHtml = SETTINGS_SECTIONS.map(
    (sec) => `
      <button
        type="button"
        class="settings-menu-card"
        data-open-section="${escapeHtml(sec.id)}"
      >
        <span class="settings-menu-card__title">${escapeHtml(sec.title)}</span>
      </button>
    `
  ).join("");

  return `
    <div class="settings-menu-grid" aria-label="Разделы настроек">
      ${cardsHtml}
    </div>
  `;
}

function renderSectionTopbar(title) {
  return `
    <div class="settings-topbar">
      <h2 class="settings-topbar__title">${escapeHtml(title)}</h2>
      <button type="button" class="settings-back-btn" data-settings-back="1">
        ← Назад
      </button>
    </div>
  `;
}

function renderSectionBody(sectionId, draft, state) {
  switch (sectionId) {
    case "announcements":
      return renderAnnouncementsSection(draft, state);
    case "game_day":
      return renderGameDaySection(draft, state);
    case "scoreboard":
      return renderScoreboardSection(draft, state);
    case "group_config":
      return renderGroupConfigSection(draft, state);
    case "players":
      return renderPlayersSection(draft, state);
    case "activities":
      return renderActivitiesSection(draft, state);
    case "venues":
      return renderVenuesSection(draft, state);
    default:
      return "";
  }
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

export async function renderSettingsView(containerEl) {
  if (!containerEl) return;

  ensureSettingsStylesheet();

  const currentState = store.getState() || {};
  const draft = createInitialSettingsDraft(currentState);
  let activeSection = getActiveSettingsSection();

  function paint() {
    const latestState = store.getState() || currentState;

    if (!activeSection) {
      containerEl.innerHTML = `
        <div class="settings-view" data-settings-root>
          ${renderMenuCards()}
        </div>
      `;
      return;
    }

    const meta = getSectionMeta(activeSection);
    containerEl.innerHTML = `
      <div class="settings-view" data-settings-root>
        ${renderSectionTopbar(meta?.title || "Настройки")}
        <div class="settings-panel" data-settings-panel>
          ${renderSectionBody(activeSection, draft, latestState)}
        </div>
      </div>
    `;
  }

  paint();

  bindSettingsEvents(containerEl, {
    onSelectSection(sectionId) {
      activeSection = sectionId;
      draft.gameDay.selectedGameDayId = null;
      draft.gameDay.confirmCloseId = null;
      paint();
    },

    onBack() {
      if (activeSection === "game_day" && draft.gameDay.selectedGameDayId !== null) {
        draft.gameDay.selectedGameDayId = null;
        paint();
        return;
      }
      activeSection = setActiveSettingsSection(null);
      paint();
    },

    onFieldInput(target) {
      setDraftField(draft, target);
    },

    async onFieldChange(target) {
      if (setDraftField(draft, target)) return;

      if (target.name === "useScoreboard") {
        const enabled = Boolean(target.checked);
        const latest = store.getState() || {};
        draft.scoreboard.useScoreboard = enabled;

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
      }
    },

    async onAction(action, btn) {
      const latest = store.getState() || {};
      const chatId = latest.chatId;
      const user = latest.user;

      if (action === "add-reminder") {
        draft.announcements.reminders.push(createReminderItem());
        paint();
        return;
      }

      if (action === "remove-reminder") {
        const remId = btn.dataset.reminderId;
        draft.announcements.reminders = draft.announcements.reminders.filter((r) => r.id !== remId);
        paint();
        return;
      }

      if (action === "reset-announcement") {
        draft.announcements = createInitialSettingsDraft(latest).announcements;
        paint();
        return;
      }

      if (action === "save-announcement" || action === "publish-announcement") {
        const publish = action === "publish-announcement";
        await runServiceAction(
          () =>
            settingsService.saveAnnouncement(draft.announcements, {
              chatId,
              user,
              publish,
            }),
          {
            successMessage: publish ? "Анонс опубликован" : "Анонс сохранён",
            onSuccess(data) {
              const savedGame = data?.game;
              const nextGameId = savedGame?.id ?? savedGame?.game_id;
              if (nextGameId) {
                draft.announcements.editingId = nextGameId;
                store.setState({ gameId: nextGameId });
              }
            },
          }
        );
        return;
      }

      if (action === "save-group-config") {
        await runServiceAction(
          () =>
            settingsService.saveGroupConfig(draft.groupConfig, {
              chatId,
              user,
              groupTitle: latest.group?.title || null,
              existingSettings: latest.group?.settings || {},
            }),
          {
            successMessage: "Настройки группы сохранены",
          }
        );
        return;
      }

      if (action === "open-gameday") {
        draft.gameDay.selectedGameDayId = btn.dataset.gameId || null;
        paint();
        return;
      }

      if (action === "back-to-gamedays") {
        draft.gameDay.selectedGameDayId = null;
        paint();
        return;
      }

      if (action === "ask-close-game") {
        draft.gameDay.confirmCloseId = btn.dataset.gameId || null;
        paint();
        return;
      }

      if (action === "cancel-close-game") {
        draft.gameDay.confirmCloseId = null;
        paint();
        return;
      }

      if (action === "confirm-close-game") {
        const targetId = btn.dataset.gameId;
        const gamesList = Array.isArray(latest.games) ? latest.games : [];
        const targetGame =
          gamesList.find((g, idx) => String(g.id ?? g.game_id ?? `active_${idx}`) === String(targetId)) ||
          null;

        await runServiceAction(
          () =>
            settingsService.closeGameDay(targetId, {
              chatId,
              user,
              game: targetGame,
            }),
          {
            successMessage: "Игровой день закрыт",
            onSuccess() {
              const nextGames = gamesList.map((g, idx) => {
                const gid = String(g.id ?? g.game_id ?? `active_${idx}`);
                if (gid !== String(targetId)) return g;
                return { ...g, status: "closed", is_closed: true, closed: true };
              });
              draft.gameDay.confirmCloseId = null;
              store.setState({ games: nextGames });
              paint();
            },
          }
        );
        return;
      }

      if (action === "reset-player") {
        draft.players = createInitialSettingsDraft({}).players;
        paint();
        return;
      }

      if (action === "edit-player") {
        const idx = Number(btn.dataset.playerIndex);
        const players = Array.isArray(latest.players) ? latest.players : [];
        const p = players[idx];
        if (p) {
          draft.players = {
            editingPlayerId: p.id ?? idx,
            name: p.name || p.first_name || "",
            username: p.username || p.telegram_username || "",
            telegramId: String(p.telegram_id ?? p.telegramId ?? ""),
          };
          paint();
        }
        return;
      }

      if (action === "save-player") {
        await runServiceAction(
          () =>
            settingsService.savePlayer(draft.players, {
              chatId,
              user,
            }),
          {
            successMessage: draft.players.editingPlayerId != null ? "Игрок обновлён" : "Игрок добавлен",
            onSuccess(savedPlayer) {
              const prevPlayers = Array.isArray(latest.players) ? latest.players : [];
              const nextPlayers =
                draft.players.editingPlayerId != null
                  ? prevPlayers.map((item, i) => {
                      const matchesId =
                        item.id != null && String(item.id) === String(draft.players.editingPlayerId);
                      const matchesIdx = item.id == null && i === Number(draft.players.editingPlayerId);
                      return matchesId || matchesIdx ? { ...item, ...savedPlayer } : item;
                    })
                  : [...prevPlayers, savedPlayer].filter(Boolean);

              draft.players = createInitialSettingsDraft({}).players;
              store.setState({ players: nextPlayers });
              paint();
            },
          }
        );
        return;
      }

      if (action === "reset-activity") {
        draft.activities = createInitialSettingsDraft({}).activities;
        paint();
        return;
      }

      if (action === "reset-venue") {
        draft.venues = createInitialSettingsDraft({}).venues;
        paint();
        return;
      }

      if (action === "save-venue") {
        await runServiceAction(
          () =>
            settingsService.saveVenue(draft.venues, {
              chatId,
              user,
            }),
          {
            successMessage: "Площадка сохранена",
            onSuccess(savedVenue) {
              const prevVenues = Array.isArray(latest.venues) ? latest.venues : [];
              draft.venues = createInitialSettingsDraft({}).venues;
              store.setState({ venues: [...prevVenues, savedVenue].filter(Boolean) });
              paint();
            },
          }
        );
      }
    },
  });
}