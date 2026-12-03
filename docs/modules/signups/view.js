import { registerAlpineComponent } from "../../app/alpine.js";
import { createSignupsController } from "./controller.js";
import { renderSignupsTemplate } from "./template.js";

registerAlpineComponent("signupsApp", createSignupsController);

export async function renderSignupsView(container) {
  const target = container || document.getElementById("route-content");
  if (!target) return;
  registerAlpineComponent("signupsApp", createSignupsController);
  target.innerHTML = renderSignupsTemplate();
}