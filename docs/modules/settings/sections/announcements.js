import { registerAlpineComponent } from "../../../app/alpine.js";
import { createAnnouncementsSectionFactory } from "./announcements/controller.js";
import { renderAnnouncementsTemplate } from "./announcements/template.js";

let announcementsComponentRegistered = false;
let fallbackDraft = null;
let fallbackState = null;

function getContext() {
  return { draft: fallbackDraft, state: fallbackState };
}

export function registerAnnouncementsAlpineData(draft, state = {}) {
  if (draft !== undefined) fallbackDraft = draft;
  if (state !== undefined) fallbackState = state;
  if (announcementsComponentRegistered) return;
  announcementsComponentRegistered = true;
  registerAlpineComponent(
    "settingsAnnouncementsSection",
    createAnnouncementsSectionFactory(getContext)
  );
}

export function renderAnnouncementsSection(draft, state = {}) {
  registerAnnouncementsAlpineData(draft, state);
  return renderAnnouncementsTemplate();
}

registerAnnouncementsAlpineData();