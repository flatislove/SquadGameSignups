import { store } from "../../app/store.js";

const NAV_ITEMS = [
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
      `<button class="${state.route === item.id ? "primary active" : ""}" data-route="${item.id}">${item.label}</button>`
  ).join("");

  const banners = [
    state.bannerError
      ? `<div class="card card--error">${escapeHtml(state.bannerError)}</div>`
      : "",
    state.bannerInfo
      ? `<div class="card card--info">${escapeHtml(state.bannerInfo)}</div>`
      : "",
  ].join("");

  setTimeout(() => {
    document.querySelectorAll("button[data-route]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.clearBanners();
        store.setState({ route: btn.dataset.route });
      });
    });
  }, 0);

  return `
    <header>
      <div class="row">
        <strong>Volleyball Platform</strong>
        <span class="muted">chat_id: ${state.chatId ?? "все"} | game_id: ${state.gameId ? state.gameId.slice(0, 8) : "—"}</span>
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
    .replaceAll('"', "&quot;");
}