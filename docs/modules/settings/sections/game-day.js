import { registerAlpineComponent } from "../../../app/alpine.js";
import { createGameDaySectionFactory } from "./game-day/controller.js";
import { renderGameDayTemplate } from "./game-day/template.js";

let gameDayComponentRegistered = false;
let fallbackDraft = null;
let fallbackState = null;

function getContext() {
  return { draft: fallbackDraft, state: fallbackState };
}

export function registerGameDayAlpineData(draft, state = {}) {
  if (draft !== undefined) fallbackDraft = draft;
  if (state !== undefined) fallbackState = state;
  if (gameDayComponentRegistered) return;
  gameDayComponentRegistered = true;
  registerAlpineComponent(
    "settingsGameDaySection",
    createGameDaySectionFactory(getContext)
  );
}

export function renderGameDaySection(draft, state = {}) {
  registerGameDayAlpineData(draft, state);
  return renderGameDayTemplate();
}

registerGameDayAlpineData();