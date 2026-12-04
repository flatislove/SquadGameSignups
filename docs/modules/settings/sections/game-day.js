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
let fallbackPayload = null;

function getInitialPayload() {
  return fallbackPayload || {};
}

export function registerGameDayAlpineData(payload = {}) {
  fallbackPayload = {
    ...getInitialPayload(),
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

      return typeof factory === "function" ? factory() : {};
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