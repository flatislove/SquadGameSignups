import { store } from "../../app/store.js";

const ACTIVE_SECTION_STORAGE_KEY = "settingsActiveSection";

export const SETTINGS_SECTIONS = [
  { id: "announcements", title: "Анонсы" },
  { id: "game_day", title: "Игровой день" },
  { id: "scoreboard", title: "Табло" },
  { id: "group_config", title: "Настройки группы" },
  { id: "players", title: "Игроки" },
  { id: "activities", title: "Активности" },
  { id: "venues", title: "Площадки" },
];

const SECTION_IDS = new Set(SETTINGS_SECTIONS.map((s) => s.id));

export function normalizeSettingsSection(sectionId) {
  if (typeof sectionId === "string" && SECTION_IDS.has(sectionId)) {
    return sectionId;
  }
  return null;
}

export function getActiveSettingsSection() {
  const stateSection = store.getState()?.settingsSection;
  if (stateSection === null) return null;
  if (typeof stateSection === "string" && SECTION_IDS.has(stateSection)) {
    return stateSection;
  }

  try {
    const saved = localStorage.getItem(ACTIVE_SECTION_STORAGE_KEY);
    if (saved && SECTION_IDS.has(saved)) {
      return saved;
    }
  } catch {
    // игнорируем недоступность localStorage
  }

  return null;
}

export function setActiveSettingsSection(sectionId) {
  const normalized = sectionId === null ? null : normalizeSettingsSection(sectionId);

  try {
    if (normalized) {
      localStorage.setItem(ACTIVE_SECTION_STORAGE_KEY, normalized);
    } else {
      localStorage.removeItem(ACTIVE_SECTION_STORAGE_KEY);
    }
  } catch {
    // игнорируем недоступность localStorage
  }

  if (store.getState()?.settingsSection !== normalized) {
    store.setState({ settingsSection: normalized });
  }

  return normalized;
}

export function createReminderItem(day = "", time = "") {
  return {
    id: `rem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    day,
    time,
  };
}

export function createInitialSettingsDraft(state = {}) {
  return {
    announcements: {
      editingId: null,
      date: "",
      startTime: "",
      endTime: "",
      venueId: "",
      price: "",
      spotsLimit: 18,
      organizerName: "",
      organizerRequisites: "",
      reminders: [createReminderItem()],
    },
    gameDay: {
      confirmCloseId: null,
      selectedGameDayId: null,
    },
    scoreboard: {
      useScoreboard: Boolean(state.useScoreboard),
    },
    groupConfig: {
      basePrice: "",
      endTime: "",
      organizer: "",
      requisites: "",
      spotsCount: 18,
      startTime: "",
      venueId: "",
    },
    players: {
      editingPlayerId: null,
      name: "",
      username: "",
      telegramId: "",
    },
    activities: {
      editingActivityId: null,
      name: "",
      weight: 1,
    },
    venues: {
      editingVenueId: null,
      name: "",
      mapUrl: "",
    },
  };
}

export function bindSettingsEvents(containerEl, handlers = {}) {
  if (!containerEl || containerEl.dataset.settingsBound === "1") return;
  containerEl.dataset.settingsBound = "1";

  containerEl.addEventListener("click", (event) => {
    const openSectionBtn = event.target.closest("[data-open-section]");
    if (openSectionBtn && containerEl.contains(openSectionBtn)) {
      const targetSection = normalizeSettingsSection(openSectionBtn.dataset.openSection);
      if (targetSection) {
        setActiveSettingsSection(targetSection);
        handlers.onSelectSection?.(targetSection, event);
      }
      return;
    }

    const backToMenuBtn = event.target.closest("[data-settings-back]");
    if (backToMenuBtn && containerEl.contains(backToMenuBtn)) {
      handlers.onBack?.(event);
      return;
    }

    const actionBtn = event.target.closest("[data-settings-action]");
    if (actionBtn && containerEl.contains(actionBtn)) {
      handlers.onAction?.(actionBtn.dataset.settingsAction, actionBtn, event);
    }
  });

  containerEl.addEventListener("change", (event) => {
    const target = event.target;
    if (!target || !containerEl.contains(target)) return;
    handlers.onFieldChange?.(target, event);
  });

  containerEl.addEventListener("input", (event) => {
    const target = event.target;
    if (!target || !containerEl.contains(target)) return;
    handlers.onFieldInput?.(target, event);
  });
}