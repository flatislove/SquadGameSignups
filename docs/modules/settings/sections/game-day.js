import { registerAlpineComponent } from "../../../app/alpine.js";
import { createGameDaySectionFactory } from "./game-day/controller.js";
import { renderGameDayTemplate } from "./game-day/template.js";
import { gamesApi } from "./game-day/api.js";
import { registerGamesComponent } from "./game-day/controller.js";
import {
  renderGamesLoadingTemplate,
  renderGamesErrorTemplate,
  renderGamesContentTemplate,
} from "./game-day/template.js";
import * as gameDayHelpers from "./game-day/helpers.js";

let gameDayComponentRegistered = false;
let gamesComponentRegistered = false;
let fallbackDraft = null;
let fallbackState = null;

function getContext() {
  return { draft: fallbackDraft, state: fallbackState };
}

export function registerGameDayAlpineData(draft, state = {}) {
  if (draft !== undefined) fallbackDraft = draft;
  if (state !== undefined) fallbackState = state;
  if (!gameDayComponentRegistered) {
    gameDayComponentRegistered = true;
    registerAlpineComponent(
      "settingsGameDaySection",
      createGameDaySectionFactory(getContext)
    );
  }
  if (!gamesComponentRegistered) {
    gamesComponentRegistered = true;
    registerGamesComponent({
      chatId: state?.chatId ?? null,
      canManage: Boolean(state?.canManage),
      canSignupBase: Boolean(state?.canSignupBase),
      games: Array.isArray(state?.games) ? state.games : [],
    });
  }
}

export function renderGameDaySection(draft, state = {}) {
  registerGameDayAlpineData(draft, state);
  return renderGameDayTemplate();
}

export {
  gamesApi,
  registerGamesComponent,
  renderGamesLoadingTemplate,
  renderGamesErrorTemplate,
  renderGamesContentTemplate,
  gameDayHelpers,
};

registerGameDayAlpineData();