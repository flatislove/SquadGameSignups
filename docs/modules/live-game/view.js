import { renderLiveGameTemplate } from "./template.js";
import { registerLiveGameAlpineData } from "./controller.js";

registerLiveGameAlpineData();

function initAlpineTreeSafely(target) {
  if (typeof window === "undefined" || !target) return;
  const runInit = () => {
    registerLiveGameAlpineData();
    if (typeof window.Alpine?.initTree === "function") {
      window.Alpine.initTree(target);
    }
  };

  if (window.Alpine && typeof window.Alpine.initTree === "function") {
    runInit();
  } else {
    document.addEventListener("alpine:init", runInit, { once: true });
  }
}

export function renderLiveGameView(container) {
  registerLiveGameAlpineData();

  const target =
    container || (typeof document !== "undefined" ? document.getElementById("route-content") : null);
  if (!target) return;

  if (typeof target.__liveGameCleanup === "function") {
    target.__liveGameCleanup();
    target.__liveGameCleanup = null;
  }

  if (typeof window !== "undefined" && typeof window.Alpine?.destroyTree === "function") {
    window.Alpine.destroyTree(target);
  }

  target.innerHTML = renderLiveGameTemplate();
  initAlpineTreeSafely(target);

  target.__liveGameCleanup = () => {
    if (typeof window !== "undefined" && typeof window.Alpine?.destroyTree === "function") {
      window.Alpine.destroyTree(target);
    }
  };
}

export function mountLiveGameView(container) {
  renderLiveGameView(container);
}