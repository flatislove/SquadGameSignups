import { renderLiveGameTemplate } from "./template.js";
import { registerLiveGameAlpineData } from "./controller.js";

registerLiveGameAlpineData();

export function renderLiveGameView(container) {
  registerLiveGameAlpineData();
  if (!container) return;
  container.innerHTML = renderLiveGameTemplate();
}

export function mountLiveGameView(container) {
  renderLiveGameView(container);
}