import { renderLiveGameTemplate } from "./template.js";
import { registerLiveGameAlpineData } from "./controller.js";

registerLiveGameAlpineData();

export function renderLiveGameView(container) {
  registerLiveGameAlpineData();
  const target =
    container || (typeof document !== "undefined" ? document.getElementById("route-content") : null);
  if (!target) return;

  if (typeof window !== "undefined" && typeof window.Alpine?.destroyTree === "function") {
    window.Alpine.destroyTree(target);
  }

  target.innerHTML = renderLiveGameTemplate();

  if (typeof window !== "undefined" && typeof window.Alpine?.initTree === "function") {
    window.Alpine.initTree(target);
  }
}

export function mountLiveGameView(container) {
  renderLiveGameView(container);
}