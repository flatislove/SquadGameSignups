import { registerAlpineComponent } from "../../app/alpine.js";
import { createSignupGameController } from "./controller.js";
import { renderSignupGameTemplate } from "./template.js";

registerAlpineComponent("signupGameApp", createSignupGameController);

export async function renderSignupGameView(container) {
  const target = container || document.getElementById("route-content");
  if (!target) return;

  if (typeof window !== "undefined" && typeof window.Alpine?.destroyTree === "function") {
    window.Alpine.destroyTree(target);
  }

  target.innerHTML = renderSignupGameTemplate();

  if (typeof window !== "undefined" && typeof window.Alpine?.initTree === "function") {
    window.Alpine.initTree(target);
  }
}