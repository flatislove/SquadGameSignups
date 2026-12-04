import { registerAlpineComponent } from "../../app/alpine.js";
import { createSignupGameController } from "./controller.js";
import { renderSignupGameTemplate } from "./template.js";

registerAlpineComponent("signupGameApp", createSignupGameController);

export async function renderSignupGameView(container) {
  const target = container || document.getElementById("route-content");
  if (!target) return;

  registerAlpineComponent("signupGameApp", createSignupGameController);
  target.innerHTML = renderSignupGameTemplate();
}