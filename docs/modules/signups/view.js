import { store } from "../../app/store.js";
import { registerAlpineComponent, ensureAlpineStore } from "../../app/alpine.js";
import { createSignupsController } from "./controller.js";
import { renderSignupsTemplate } from "./template.js";

registerAlpineComponent("signupsApp", createSignupsController);

function navigateToGameSignup(detail = {}) {
  const gameId = detail?.gameId ? String(detail.gameId) : null;
  if (!gameId) return;

  store.setState({
    route: "signup-game",
    gameId,
    matchId: null,
    selectedSignupGame: detail?.card || null,
  });

  const alpineApp = ensureAlpineStore("app");
  if (alpineApp) {
    alpineApp.gameId = gameId;
    alpineApp.matchId = null;
    alpineApp.route = "signup-game";
  }

  window.dispatchEvent(
    new CustomEvent("route:navigate", {
      detail: {
        route: "signup-game",
        gameId,
        chatId: detail?.chatId ?? null,
        card: detail?.card ?? null,
      },
    })
  );
}

export async function renderSignupsView(container) {
  const target = container || document.getElementById("route-content");
  if (!target) return;

  if (typeof target.__signupsCleanup === "function") {
    target.__signupsCleanup();
    target.__signupsCleanup = null;
  }

  registerAlpineComponent("signupsApp", createSignupsController);
  target.innerHTML = renderSignupsTemplate();

  const onOpenGame = (event) => {
    navigateToGameSignup(event?.detail || {});
  };

  window.addEventListener("signups:open-game", onOpenGame);

  target.__signupsCleanup = () => {
    window.removeEventListener("signups:open-game", onOpenGame);
  };
}