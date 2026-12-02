import { store } from "../../app/store.js";

export function escapeHtml(val) {
  return String(val ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function navigateToMenu() {
  const menuUrl = new URL("./menu.html", window.location.href).toString();
  try {
    window.location.assign(menuUrl);
  } catch {
    window.location.href = menuUrl;
  }
}

export function bindLayoutEvents(rootEl) {
  if (!rootEl || rootEl.dataset.layoutBound === "1") return;
  rootEl.dataset.layoutBound = "1";

  rootEl.addEventListener(
    "click",
    (event) => {
      const backEl = event.target.closest('[data-back-menu], [data-route="menu"]');
      if (!backEl || !rootEl.contains(backEl)) return;

      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") {
        event.stopImmediatePropagation();
      }
      navigateToMenu();
    },
    true
  );

  rootEl.addEventListener("change", (event) => {
    const gameSelect = event.target.closest("#activeGameSelect");
    if (!gameSelect || !rootEl.contains(gameSelect)) return;

    const nextGameId = gameSelect.value || null;
    store.setState({
      gameId: nextGameId,
      matchId: null,
      bannerError: null,
      bannerInfo: null,
    });
  });
}

export function renderActiveGamesBar(games = [], activeGameId = null) {
  if (!Array.isArray(games) || games.length === 0) {
    return `<span class="muted">Нет актуальных игр</span>`;
  }

  const options = games
    .map((game) => {
      const id = String(game.id ?? game.game_id ?? "");
      const label =
        game.title ||
        game.name ||
        game.date ||
        game.scheduled_at ||
        `Игра #${id.slice(0, 6)}`;
      const selected = activeGameId != null && String(activeGameId) === id ? " selected" : "";
      return `<option value="${escapeHtml(id)}"${selected}>${escapeHtml(label)}</option>`;
    })
    .join("");

  return `
    <select id="activeGameSelect" class="header-game-select" aria-label="Выбор актуальной игры">
      ${options}
    </select>
  `;
}

export function renderLayout(state = {}) {
  const banners = [
    state.bannerError
      ? `<div class="card card--error">${escapeHtml(state.bannerError)}</div>`
      : "",
    state.bannerInfo
      ? `<div class="card card--info">${escapeHtml(state.bannerInfo)}</div>`
      : "",
  ].join("");

  const activeGamesHtml = renderActiveGamesBar(state.activeGames || state.games || [], state.gameId);

  return `
    <header class="app-header">
      <div class="header-brand">
        <button type="button" class="btn-back-menu" data-back-menu data-route="menu" aria-label="Вернуться в меню">
          <span class="btn-back-menu__icon" aria-hidden="true">←</span>
          <span>Меню</span>
        </button>
        <strong>Volleyball Platform</strong>
      </div>
      <div id="active-games-bar" class="header-games" aria-label="Актуальные игры сообщества">
        ${activeGamesHtml}
      </div>
    </header>
    <main>
      ${banners}
      <div id="route-content"></div>
    </main>
  `;
}