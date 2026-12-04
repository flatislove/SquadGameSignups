import { store } from "../../app/store.js";
import { registerAlpineComponent, ensureAlpineStore } from "../../app/alpine.js";
import { createSignupsController } from "./controller.js";
import { renderSignupsTemplate } from "./template.js";

registerAlpineComponent("signupsApp", createSignupsController);

function navigateToGameSignup(detail = {}) {
  const gameId = detail?.gameId ? String(detail.gameId) : null;
  if (!gameId) return;

  const resolvedChatId =
    detail?.chatId ?? detail?.card?.chatId ?? detail?.card?.raw?.chat_id ?? null;

  store.setState({
    route: "signup-game",
    gameId,
    chatId: resolvedChatId ?? store?.getState?.()?.chatId ?? null,
    matchId: null,
    selectedSignupGame: detail?.card || null,
  });

  const alpineApp = ensureAlpineStore("app");
  if (alpineApp) {
    alpineApp.gameId = gameId;
    if (resolvedChatId !== null && resolvedChatId !== undefined && resolvedChatId !== "") {
      alpineApp.chatId = resolvedChatId;
    }
    alpineApp.matchId = null;
    alpineApp.route = "signup-game";
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("route:navigate", {
        detail: {
          route: "signup-game",
          gameId,
          chatId: resolvedChatId,
          card: detail?.card ?? null,
        },
      })
    );
  }
}

export async function renderSignupsView(container) {
  const target = container || document.getElementById("route-content");
  if (!target) return;

  if (typeof target.__signupsCleanup === "function") {
    target.__signupsCleanup();
    target.__signupsCleanup = null;
  }

  if (typeof window !== "undefined" && typeof window.Alpine?.destroyTree === "function") {
    window.Alpine.destroyTree(target);
  }

  target.innerHTML = renderSignupsTemplate();

  if (typeof window !== "undefined" && typeof window.Alpine?.initTree === "function") {
    window.Alpine.initTree(target);
  }

  const onOpenGame = (event) => {
    navigateToGameSignup(event?.detail || {});
  };

  window.addEventListener("signups:open-game", onOpenGame);

  target.__signupsCleanup = () => {
    window.removeEventListener("signups:open-game", onOpenGame);
  };
}