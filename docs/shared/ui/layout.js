import { store } from "../../app/store.js";

const NAV_ITEMS = [
  { id: "games", label: "Игры" },
  { id: "matches", label: "Матчи" },
  { id: "players", label: "Игроки и рейтинг" },
  { id: "groups", label: "Группы и залы" },
  { id: "scoreboard", label: "Табло" },
  { id: "payments", label: "Баланс и чеки" },
];

export function escapeHtml(val) {
  return String(val ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function bindLayoutEvents(rootEl) {
  if (!rootEl || rootEl.dataset.layoutBound === "1") return;
  rootEl.dataset.layoutBound = "1";

  rootEl.addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-route]");
    if (!btn || !rootEl.contains(btn)) return;

    const targetRoute = btn.dataset.route;
    if (!targetRoute) return;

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
}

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

  return `
    <header>
      <div class="header-brand">
        <button type="button" class="btn-back-menu" data-route="menu" aria-label="Вернуться в меню">
          <span class="btn-back-menu__icon" aria-hidden="true">←</span>
          <span>Меню</span>
        </button>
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