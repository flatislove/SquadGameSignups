import { store } from "../../app/store.js";
import { DEFAULT_GROUP_SETTINGS } from "./service.js";

export { DEFAULT_GROUP_SETTINGS };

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

function resolveCurrentChatId() {
  const alpineChatId =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.chatId : undefined;
  if (alpineChatId !== undefined && alpineChatId !== null && alpineChatId !== "") {
    return String(alpineChatId);
  }
  const stateChatId = store.getState()?.chatId;
  if (stateChatId !== undefined && stateChatId !== null && stateChatId !== "") {
    return String(stateChatId);
  }
  return null;
}

function buildSectionStorageKey(chatId = resolveCurrentChatId()) {
  return chatId ? `${ACTIVE_SECTION_STORAGE_KEY}:${chatId}` : ACTIVE_SECTION_STORAGE_KEY;
}

function clearStoredSections(chatId = resolveCurrentChatId()) {
  try {
    const scopedKey = buildSectionStorageKey(chatId);
    localStorage.removeItem(scopedKey);
    localStorage.removeItem(ACTIVE_SECTION_STORAGE_KEY);
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.removeItem(scopedKey);
      sessionStorage.removeItem(ACTIVE_SECTION_STORAGE_KEY);
    }
  } catch {
    // игнорируем недоступность хранилищ
  }
}

function syncAlpineSettingsStore(patch) {
  if (typeof window === "undefined") return;
  const appStore = window.Alpine?.store?.("app");
  if (appStore && "settingsSection" in patch && appStore.settingsSection !== patch.settingsSection) {
    appStore.settingsSection = patch.settingsSection;
  }
  const settingsStore = window.Alpine?.store?.("settings");
  if (settingsStore) {
    Object.keys(patch).forEach((key) => {
      if (settingsStore[key] !== patch[key]) {
        settingsStore[key] = patch[key];
      }
    });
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
    const scopedKey = buildSectionStorageKey();
    const scopedValue = localStorage.getItem(scopedKey);
    if (scopedValue && SECTION_IDS.has(scopedValue)) {
      return scopedValue;
    }

    const fallbackValue = localStorage.getItem(ACTIVE_SECTION_STORAGE_KEY);
    if (fallbackValue && SECTION_IDS.has(fallbackValue)) {
      return fallbackValue;
    }
  } catch {
    // игнорируем недоступность localStorage
  }

  return null;
}

export function setActiveSettingsSection(sectionId) {
  const normalized = sectionId === null ? null : normalizeSettingsSection(sectionId);
  const scopedKey = buildSectionStorageKey();

  try {
    if (normalized) {
      localStorage.setItem(scopedKey, normalized);
      localStorage.setItem(ACTIVE_SECTION_STORAGE_KEY, normalized);
    } else {
      clearStoredSections();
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

export function resetSettingsNavigation() {
  clearStoredSections();
  if (store.getState()?.settingsSection !== null) {
    store.setState({ settingsSection: null });
  }
  syncAlpineSettingsStore({ activeSection: null, settingsSection: null });
  return null;
}

export function createReminderItem(day = "", time = "") {
  return {
    id: `rem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    day,
    time,
  };
}

function resolveGroupSettingsSource(state = {}) {
  const rawSettings =
    state.group?.settings && typeof state.group.settings === "object"
      ? state.group.settings
      : state.groupConfig?.settings && typeof state.groupConfig.settings === "object"
        ? state.groupConfig.settings
        : state.settings && typeof state.settings === "object"
          ? state.settings
          : {};
  return { ...DEFAULT_GROUP_SETTINGS, ...rawSettings };
}

export function createInitialAnnouncementsDraft(state = {}) {
  const safeState = state && typeof state === "object" ? state : {};
  const grp = resolveGroupSettingsSource(safeState);
  const ann =
    safeState.announcements && typeof safeState.announcements === "object"
      ? safeState.announcements
      : {};

  return {
    editingId: ann.editingId ?? null,
    date: ann.date ?? "",
    startTime: ann.startTime ?? grp.start_time ?? "",
    endTime: ann.endTime ?? grp.end_time ?? "",
    venueId: ann.venueId ?? grp.venue_id ?? "",
    price: ann.price ?? grp.base_price ?? "",
    spotsLimit: ann.spotsLimit ?? grp.spots_count ?? DEFAULT_GROUP_SETTINGS.spots_count,
    organizerName: ann.organizerName ?? grp.organizer ?? "",
    organizerRequisites: ann.organizerRequisites ?? grp.requisites ?? "",
    reminders: Array.isArray(ann.reminders) ? ann.reminders : [],
  };
}

export function createInitialGroupConfigDraft(state = {}) {
  const safeState = state && typeof state === "object" ? state : {};
  const merged = resolveGroupSettingsSource(safeState);
  const cfg =
    safeState.groupConfig && typeof safeState.groupConfig === "object" ? safeState.groupConfig : {};

  return {
    basePrice: cfg.basePrice ?? merged.base_price ?? 0,
    spotsCount: cfg.spotsCount ?? merged.spots_count ?? 18,
    startTime: cfg.startTime ?? merged.start_time ?? "",
    endTime: cfg.endTime ?? merged.end_time ?? "",
    venueId: cfg.venueId ?? merged.venue_id ?? "",
    organizer: cfg.organizer ?? merged.organizer ?? "",
    requisites: cfg.requisites ?? merged.requisites ?? "",
  };
}

export function createInitialPlayersDraft() {
  return {
    editingPlayerId: null,
    name: "",
    username: "",
    telegramId: "",
    gender: "unknown",
  };
}

export function createInitialActivitiesDraft() {
  return {
    editingActivityId: null,
    name: "",
    weight: 1,
  };
}

function resolveInitialScoreboardFlag(state = {}) {
  if (state.useScoreboard !== undefined && state.useScoreboard !== null) {
    return Boolean(state.useScoreboard);
  }
  if (state.scoreboard?.useScoreboard !== undefined && state.scoreboard?.useScoreboard !== null) {
    return Boolean(state.scoreboard.useScoreboard);
  }
  const cfgSettings = state.groupConfig?.settings || state.settings || {};
  if (cfgSettings.use_scoreboard !== undefined && cfgSettings.use_scoreboard !== null) {
    return Boolean(cfgSettings.use_scoreboard);
  }
  return false;
}

export function createInitialSettingsDraft(state = {}) {
  const safeState = state && typeof state === "object" ? state : {};
  return {
    announcements: createInitialAnnouncementsDraft(safeState),
    gameDay: {
      confirmCloseId: null,
      selectedGameDayId: null,
      selectedGameId: null,
    },
    scoreboard: {
      useScoreboard: resolveInitialScoreboardFlag(safeState),
    },
    groupConfig: createInitialGroupConfigDraft(safeState),
    players: createInitialPlayersDraft(),
    activities: createInitialActivitiesDraft(),
    venues: {
      editingVenueId: null,
      name: "",
      mapUrl: "",
    },
  };
}

export function ensureSettingsAlpineStore(initialState = {}) {
  if (typeof window === "undefined") return null;
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.store !== "function") return null;

  const existing = alpine.store("settings");
  if (existing) {
    if (!Array.isArray(existing.sections)) {
      existing.sections = SETTINGS_SECTIONS;
    }
    if (!existing.draft) {
      existing.draft = createInitialSettingsDraft(initialState);
    } else {
      if (!existing.draft.announcements) {
        existing.draft.announcements = createInitialAnnouncementsDraft(initialState);
      }
      if (!existing.draft.gameDay) {
        existing.draft.gameDay = {
          confirmCloseId: null,
          selectedGameDayId: null,
          selectedGameId: null,
        };
      } else if (!("selectedGameId" in existing.draft.gameDay)) {
        existing.draft.gameDay.selectedGameId = null;
      }
      if (!existing.draft.groupConfig) {
        existing.draft.groupConfig = createInitialGroupConfigDraft(initialState);
      }
      if (!existing.draft.players) {
        existing.draft.players = createInitialPlayersDraft();
      }
      if (!existing.draft.activities) {
        existing.draft.activities = createInitialActivitiesDraft();
      }
      if (!existing.draft.venues) {
        existing.draft.venues = {
          editingVenueId: null,
          name: "",
          mapUrl: "",
        };
      }
    }
    if (typeof existing.selectSection !== "function") {
      existing.selectSection = function selectSection(sectionId) {
        this.activeSection = setActiveSettingsSection(sectionId);
        window.dispatchEvent(
          new CustomEvent("settings:section-change", {
            detail: { sectionId: this.activeSection },
          })
        );
      };
    }
    if (typeof existing.backToMenu !== "function") {
      existing.backToMenu = function backToMenu() {
        this.activeSection = setActiveSettingsSection(null);
        window.dispatchEvent(
          new CustomEvent("settings:back", {
            detail: { sectionId: null },
          })
        );
      };
    }
    return existing;
  }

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