import { store } from "../../app/store.js";

const ACTIVE_TAB_STORAGE_KEY = "settingsActiveTab";

export const SETTINGS_TABS = [
  {
    id: "announcements",
    label: "Анонсы",
    desc: "Создание анонсов на игру, редактирование текста и параметров, напоминания",
  },
  {
    id: "game_day",
    label: "Игровой день",
    desc: "Редактирование игровых дней и игр в них, закрытие игрового дня",
  },
  {
    id: "scoreboard",
    label: "Табло",
    desc: "Подключение и настройка табло для группы, площадки или игры",
  },
  {
    id: "group_config",
    label: "Настройки группы",
    desc: "Конфиг группы, отображение имён, live-картинки и базовые поля анонса",
  },
  {
    id: "players",
    label: "Игроки",
    desc: "Добавление участников и редактирование данных",
  },
  {
    id: "activities",
    label: "Активности",
    desc: "Добавление и редактирование активностей для группы в базе активностей",
  },
  {
    id: "venues",
    label: "Площадки",
    desc: "Добавление площадок и редактирование",
  },
];

const TAB_IDS = new Set(SETTINGS_TABS.map((tab) => tab.id));

export function normalizeSettingsTab(tabId) {
  if (typeof tabId === "string" && TAB_IDS.has(tabId)) {
    return tabId;
  }
  return SETTINGS_TABS[0].id;
}

export function getActiveSettingsTab() {
  const stateTab = store.getState()?.settingsTab;
  if (stateTab && TAB_IDS.has(stateTab)) {
    return stateTab;
  }

  try {
    const saved = localStorage.getItem(ACTIVE_TAB_STORAGE_KEY);
    if (saved && TAB_IDS.has(saved)) {
      return saved;
    }
  } catch {
    // игнорируем недоступность localStorage
  }

  return SETTINGS_TABS[0].id;
}

export function setActiveSettingsTab(tabId) {
  const normalized = normalizeSettingsTab(tabId);

  try {
    localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, normalized);
  } catch {
    // игнорируем недоступность localStorage
  }

  if (store.getState()?.settingsTab !== normalized) {
    store.setState({ settingsTab: normalized });
  }

  return normalized;
}

export function createInitialSettingsDraft(state = {}) {
  return {
    announcements: {
      title: "",
      date: "",
      time: "",
      spotsLimit: 18,
      reminderMinutesBefore: 120,
      reminderEnabled: true,
      text: "",
      editingId: null,
    },
    gameDay: {
      gameId: state.gameId || "",
      date: "",
      status: "open",
      closeConfirmed: false,
    },
    scoreboard: {
      chatId: state.chatId || "",
      venueId: "",
      gameId: state.gameId || "",
      showSets: true,
      showRoster: false,
    },
    groupConfig: {
      chatId: state.chatId || "",
      nameDisplayMode: "first_last",
      publishLiveImages: true,
      defaultSpotsLimit: 18,
      defaultFormat: "4+2",
      defaultStartTime: "20:00",
    },
    players: {
      search: "",
      editingPlayerId: null,
      name: "",
      username: "",
      role: "player",
      isTrial: false,
      note: "",
    },
    activities: {
      editingActivityId: null,
      name: "",
      code: "",
      category: "match",
      enabled: true,
    },
    venues: {
      editingVenueId: null,
      name: "",
      address: "",
      notes: "",
      isDefault: false,
    },
  };
}

export function bindSettingsEvents(containerEl, options = {}) {
  if (!containerEl) return;

  const onTabChange = typeof options.onTabChange === "function" ? options.onTabChange : null;

  containerEl.addEventListener("click", (event) => {
    const tabBtn = event.target.closest("[data-settings-tab]");
    if (!tabBtn || !containerEl.contains(tabBtn)) return;

    const nextTab = normalizeSettingsTab(tabBtn.dataset.settingsTab);
    setActiveSettingsTab(nextTab);

    if (onTabChange) {
      onTabChange(nextTab, event);
    }
  });
}