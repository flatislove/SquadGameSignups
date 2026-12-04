import { registerAlpineComponent } from "../../../app/alpine.js";
import { gamesApi } from "./game-day/api.js";
import {
  registerGamesComponent,
  formatDayStatusLabel,
  dayStatusBadgeClass,
} from "./game-day/controller.js";
import {
  normalizeSubGame,
  normalizeGameActivity,
  extractSubGamesList,
  extractActivitiesFromSubGame,
  requestSubGames,
  requestSaveSubGame,
  requestDeleteSubGame,
  requestSaveSubGameActivity,
  requestDeleteSubGameActivity,
} from "./game-day/helpers.js";
import {
  renderGamesLoadingTemplate,
  renderGamesErrorTemplate,
  renderGamesContentTemplate,
} from "./game-day/template.js";
import { renderGamesView } from "./game-day/view.js";

let gamesComponentRegistered = false;
let fallbackPayload = {
  chatId: null,
  canManage: false,
  canSignupBase: false,
  loading: false,
  errorMessage: "",
  games: [],
};

function getInitialPayload() {
  return fallbackPayload;
}

export function registerGameDayAlpineData(payload = {}) {
  fallbackPayload = {
    ...fallbackPayload,
    ...payload,
  };

  if (!gamesComponentRegistered && typeof registerAlpineComponent === "function") {
    gamesComponentRegistered = true;
    registerAlpineComponent("gamesView", () => {
      const alpine = window.Alpine;
      const originalData = alpine?.data;
      let factory = null;

      if (alpine && typeof alpine.data === "function") {
        alpine.data = (name, fn) => {
          if (name === "gamesView") {
            factory = fn;
          }
          return originalData ? originalData.call(alpine, name, fn) : undefined;
        };
      }

      try {
        registerGamesComponent(getInitialPayload());
      } finally {
        if (alpine && originalData) {
          alpine.data = originalData;
        }
      }

      const baseComponent = typeof factory === "function" ? factory() : {};
      const initial = getInitialPayload();

      return {
        ...baseComponent,
        chatId: initial.chatId ?? baseComponent.chatId ?? null,
        canManage: initial.canManage ?? baseComponent.canManage ?? false,
        canSignupBase: initial.canSignupBase ?? baseComponent.canSignupBase ?? false,
        loading: initial.loading ?? baseComponent.loading ?? false,
        errorMessage: initial.errorMessage ?? baseComponent.errorMessage ?? "",
        games: Array.isArray(initial.games) && initial.games.length > 0
          ? initial.games
          : (baseComponent.games || []),
        async init() {
          if (typeof baseComponent.init === "function") {
            baseComponent.init.call(this);
          }
          if (!Array.isArray(this.games) || this.games.length === 0) {
            if (typeof this.reloadGames === "function") {
              await this.reloadGames();
            }
          }
        },
      };
    });
  }

  registerGamesComponent(getInitialPayload());
}

export function renderGameDaySection(container, payload = {}) {
  registerGameDayAlpineData(payload);
  if (container) {
    void renderGamesView(container);
  }
  return renderGamesContentTemplate();
}

export {
  gamesApi,
  registerGamesComponent,
  formatDayStatusLabel,
  dayStatusBadgeClass,
  normalizeSubGame,
  normalizeGameActivity,
  extractSubGamesList,
  extractActivitiesFromSubGame,
  requestSubGames,
  requestSaveSubGame,
  requestDeleteSubGame,
  requestSaveSubGameActivity,
  requestDeleteSubGameActivity,
  renderGamesLoadingTemplate,
  renderGamesErrorTemplate,
  renderGamesContentTemplate,
  renderGamesView,
};

registerGameDayAlpineData();