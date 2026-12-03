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
import { renderAnnouncementsSection } from "./sections/announcements.js";
import { renderGameDaySection } from "./sections/game-day.js";
import { renderScoreboardSection } from "./sections/scoreboard.js";
import { renderGroupConfigSection } from "./sections/group-config.js";
import { renderPlayersSection } from "./sections/players.js";
import { renderActivitiesSection } from "./sections/activities.js";
import { renderVenuesSection } from "./sections/venues.js";

const SETTINGS_STYLE_ID = "settings-module-style";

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
      const name = target.name;
      if (name === "annDate") draft.announcements.date = target.value;
      else if (name === "annStartTime") draft.announcements.startTime = target.value;
      else if (name === "annEndTime") draft.announcements.endTime = target.value;
      else if (name === "annPrice") draft.announcements.price = target.value;
      else if (name === "annSpotsLimit") draft.announcements.spotsLimit = target.value;
      else if (name === "annOrganizerName") draft.announcements.organizerName = target.value;
      else if (name === "annOrganizerRequisites") draft.announcements.organizerRequisites = target.value;
      else if (target.dataset.reminderDay) {
        const remId = target.dataset.reminderDay;
        const item = draft.announcements.reminders.find((r) => r.id === remId);
        if (item) item.day = target.value;
      } else if (target.dataset.reminderTime) {
        const remId = target.dataset.reminderTime;
        const item = draft.announcements.reminders.find((r) => r.id === remId);
        if (item) item.time = target.value;
      } else if (name === "cfgBasePrice") draft.groupConfig.basePrice = target.value;
      else if (name === "cfgSpotsCount") draft.groupConfig.spotsCount = target.value;
      else if (name === "cfgStartTime") draft.groupConfig.startTime = target.value;
      else if (name === "cfgEndTime") draft.groupConfig.endTime = target.value;
      else if (name === "cfgOrganizer") draft.groupConfig.organizer = target.value;
      else if (name === "cfgRequisites") draft.groupConfig.requisites = target.value;
      else if (name === "playerName") draft.players.name = target.value;
      else if (name === "playerUsername") draft.players.username = target.value;
      else if (name === "playerTelegramId") draft.players.telegramId = target.value;
      else if (name === "actName") draft.activities.name = target.value;
      else if (name === "actWeight") draft.activities.weight = target.value;
      else if (name === "venueName") draft.venues.name = target.value;
      else if (name === "venueMapUrl") draft.venues.mapUrl = target.value;
    },

    onFieldChange(target) {
      const name = target.name;
      if (target.dataset.reminderDay) {
        const remId = target.dataset.reminderDay;
        const item = draft.announcements.reminders.find((r) => r.id === remId);
        if (item) item.day = target.value;
      } else if (target.dataset.reminderTime) {
        const remId = target.dataset.reminderTime;
        const item = draft.announcements.reminders.find((r) => r.id === remId);
        if (item) item.time = target.value;
      } else if (name === "annVenueId") {
        draft.announcements.venueId = target.value;
      } else if (name === "cfgVenueId") {
        draft.groupConfig.venueId = target.value;
      } else if (name === "useScoreboard") {
        draft.scoreboard.useScoreboard = Boolean(target.checked);
        store.setState({ useScoreboard: draft.scoreboard.useScoreboard });
      }
    },

    onAction(action, btn) {
      if (action === "add-reminder") {
        draft.announcements.reminders.push(createReminderItem());
        paint();
      } else if (action === "remove-reminder") {
        const remId = btn.dataset.reminderId;
        draft.announcements.reminders = draft.announcements.reminders.filter((r) => r.id !== remId);
        paint();
      } else if (action === "reset-announcement") {
        draft.announcements = createInitialSettingsDraft(store.getState() || {}).announcements;
        paint();
      } else if (action === "open-gameday") {
        draft.gameDay.selectedGameDayId = btn.dataset.gameId || null;
        paint();
      } else if (action === "back-to-gamedays") {
        draft.gameDay.selectedGameDayId = null;
        paint();
      } else if (action === "ask-close-game") {
        draft.gameDay.confirmCloseId = btn.dataset.gameId || null;
        paint();
      } else if (action === "cancel-close-game") {
        draft.gameDay.confirmCloseId = null;
        paint();
      } else if (action === "confirm-close-game") {
        const targetId = btn.dataset.gameId;
        const latest = store.getState() || {};
        const nextGames = (Array.isArray(latest.games) ? latest.games : []).map((g, idx) => {
          const gid = String(g.id ?? g.game_id ?? `active_${idx}`);
          if (gid !== String(targetId)) return g;
          return { ...g, status: "closed", is_closed: true, closed: true };
        });
        draft.gameDay.confirmCloseId = null;
        store.setState({ games: nextGames });
        paint();
      } else if (action === "reset-player") {
        draft.players = createInitialSettingsDraft({}).players;
        paint();
      } else if (action === "edit-player") {
        const idx = Number(btn.dataset.playerIndex);
        const players = Array.isArray(store.getState()?.players) ? store.getState().players : [];
        const p = players[idx];
        if (p) {
          draft.players = {
            editingPlayerId: p.id ?? idx,
            name: p.name || p.first_name || "",
            username: p.username || "",
            telegramId: String(p.telegram_id ?? p.telegramId ?? ""),
          };
          paint();
        }
      } else if (action === "reset-activity") {
        draft.activities = createInitialSettingsDraft({}).activities;
        paint();
      } else if (action === "reset-venue") {
        draft.venues = createInitialSettingsDraft({}).venues;
        paint();
      }
    },
  });
}