import { store } from "../../app/store.js";

const NAV_ITEMS = [
  { id: "menu", label: "Меню" },
  { id: "games", label: "Игры" },
  { id: "matches", label: "Матчи" },
  { id: "players", label: "Игроки и рейтинг" },
  { id: "groups", label: "Группы и залы" },
  { id: "scoreboard", label: "Табло" },
  { id: "payments", label: "Баланс и чеки" },
];

export function renderLayout(state) {
  const navHtml = NAV_ITEMS.map(
    (item) =>
      `<button type="button" class="${state.route === item.id ? "primary active" : ""}" data-route="${escapeHtml(item.id)}">${escapeHtml(item.label)}</button>`
  ).join("");

  const banners = [
    state.bannerError
      ? `<div class="card card--error">${escapeHtml(state.bannerError)}</div>`
      : "",
    state.bannerInfo
      ? `<div class="card card--info">${escapeHtml(state.bannerInfo)}</div>`
      : "",
  ].join("");

  const chatLabel = state.chatId != null && state.chatId !== "" ? String(state.chatId) : "все";
  const gameLabel =
    state.gameId != null && state.gameId !== "" ? String(state.gameId).slice(0, 8) : "—";

  requestAnimationFrame(() => {
    document.querySelectorAll("button[data-route]").forEach((btn) => {
      if (btn.dataset.bound === "1") return;
      btn.dataset.bound = "1";
      btn.addEventListener("click", () => {
        const targetRoute = btn.dataset.route;
        if (targetRoute === "menu") {
          window.location.href = "./menu.html";
          return;
        }
        store.setState({
          route: targetRoute,
          bannerError: null,
          bannerInfo: null,
        });
      });
    });
  });

  return `
    <header>
      <div class="row">
        <strong>Volleyball Platform</strong>
        <span class="muted">chat_id: ${escapeHtml(chatLabel)} | game_id: ${escapeHtml(gameLabel)}</span>
      </div>
      <nav>${navHtml}</nav>
    </header>
    <main>
      ${banners}
      <div id="route-content"></div>
    </main>
  `;
}

export function escapeHtml(val) {
  return String(val ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}