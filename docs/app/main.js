import { store } from "./store.js";
import { renderRoute } from "./router.js";

function loadTelegramWebAppScript() {
  if (window.Telegram?.WebApp || document.querySelector('script[data-tg-webapp]')) {
    return;
  }
  const script = document.createElement("script");
  script.src = "https://telegram.org/js/telegram-web-app.js";
  script.async = true;
  script.dataset.tgWebapp = "1";
  script.onload = () => {
    window.Telegram?.WebApp?.ready?.();
  };
  document.head.appendChild(script);
}

window.addEventListener("DOMContentLoaded", () => {
  loadTelegramWebAppScript();
  window.Telegram?.WebApp?.ready?.();
  store.subscribe(renderRoute);
  renderRoute();
});