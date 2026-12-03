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

function syncAlpineSettingsStore(patch) {
  if (typeof window === "undefined") return;
  const appStore = window.Alpine?.store?.("app");
  if (appStore && "settingsSection" in patch) {
    appStore.settingsSection = patch.settingsSection;
  }
  const settingsStore = window.Alpine?.store?.("settings");
  if (settingsStore) {
    Object.assign(settingsStore, patch);
  }
}

export function normalizeSettingsSection(sectionId) {
  if (typeof sectionId === "string" && SECTION_IDS.has(sectionId)) {
    return sectionId;
  }
  return null;
}

export function getActiveSettingsSection() {
  const alpineAppSection =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.settingsSection : undefined;
  if (alpineAppSection === null) return null;
  if (typeof alpineAppSection === "string" && SECTION_IDS.has(alpineAppSection)) {
    return alpineAppSection;
  }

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

  syncAlpineSettingsStore({ activeSection: normalized, settingsSection: normalized });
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
  const draft = {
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

  syncAlpineSettingsStore({ draft });
  return draft;
}

export function ensureSettingsAlpineStore(initialState = {}) {
  if (typeof window === "undefined") return null;
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.store !== "function") return null;

  const existing = alpine.store("settings");
  if (existing) return existing;

  alpine.store("settings", {
    sections: SETTINGS_SECTIONS,
    activeSection: getActiveSettingsSection(),
    draft: createInitialSettingsDraft(initialState),
    selectSection(sectionId) {
      this.activeSection = setActiveSettingsSection(sectionId);
      window.dispatchEvent(
        new CustomEvent("settings:section-change", {
          detail: { sectionId: this.activeSection },
        })
      );
    },
    backToMenu() {
      this.activeSection = setActiveSettingsSection(null);
      window.dispatchEvent(
        new CustomEvent("settings:back", {
          detail: { sectionId: null },
        })
      );
    },
  });

  return alpine.store("settings");
}