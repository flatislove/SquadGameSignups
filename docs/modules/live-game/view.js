import { createLiveGameController } from "./controller.js";

export function renderLiveGameView(container) {
  const target =
    container || (typeof document !== "undefined" ? document.getElementById("route-content") : null);
  if (!target) return;

  if (typeof target.__liveGameCleanup === "function") {
    target.__liveGameCleanup();
    target.__liveGameCleanup = null;
  }

  target.__liveGameCleanup = createLiveGameController(target);
}

export function mountLiveGameView(container) {
  renderLiveGameView(container);
}