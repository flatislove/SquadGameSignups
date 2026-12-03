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

function normalizeGamesOptions(games = []) {
  if (!Array.isArray(games)) return [];
  return games.map((game, idx) => {
    const id = String(game?.id ?? game?.game_id ?? "");
    const label =
      game?.title ||
      game?.name ||
      game?.date ||
      game?.scheduled_at ||
      `Игра #${id ? id.slice(0, 6) : idx + 1}`;
    return { id, label };
  });
}

export function registerLayoutAlpineData(state = {}) {
  if (typeof window === "undefined") return;
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  const initialGames = normalizeGamesOptions(state.activeGames || state.games || []);
  const initialGameId =
    state.gameId !== undefined && state.gameId !== null ? String(state.gameId) : "";

  alpine.data("vbShellLayout", () => ({
    games: initialGames,
    selectedGameId: initialGameId,
    bannerError: state.bannerError || null,
    bannerInfo: state.bannerInfo || null,
    _unsubscribeStore: null,

    syncFromStore() {
      const latest = store?.getState?.() || {};
      const appStore = window.Alpine?.store?.("app");

      const nextGamesSource =
        latest.activeGames || latest.games || appStore?.activeGames || appStore?.games || [];
      this.games = normalizeGamesOptions(nextGamesSource);

      const nextGameIdRaw =
        latest.gameId !== undefined && latest.gameId !== null
          ? latest.gameId
          : appStore?.gameId;
      this.selectedGameId =
        nextGameIdRaw !== undefined && nextGameIdRaw !== null ? String(nextGameIdRaw) : "";

      const nextErr =
        latest.bannerError !== undefined ? latest.bannerError : appStore?.bannerError ?? null;
      const nextInfo =
        latest.bannerInfo !== undefined ? latest.bannerInfo : appStore?.bannerInfo ?? null;

      this.bannerError = nextErr || null;
      this.bannerInfo = nextInfo || null;
    },

    init() {
      const appStore = window.Alpine?.store?.("app");
      if (appStore && this.selectedGameId) {
        appStore.gameId = this.selectedGameId;
      }

      this.syncFromStore();

      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
      }
      if (typeof store?.subscribe === "function") {
        this._unsubscribeStore = store.subscribe(() => {
          this.syncFromStore();
        });
      }
    },

    destroy() {
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
        this._unsubscribeStore = null;
      }
    },

    goMenu(event) {
      if (event) {
        event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === "function") {
          event.stopImmediatePropagation();
        }
      }
      navigateToMenu();
    },

    onGameChange() {
      const nextGameId = this.selectedGameId || null;
      this.bannerError = null;
      this.bannerInfo = null;

      const appStore = window.Alpine?.store?.("app");
      if (appStore) {
        appStore.gameId = nextGameId;
        appStore.matchId = null;
        appStore.bannerError = null;
        appStore.bannerInfo = null;
      }

      store.setState({
        gameId: nextGameId,
        matchId: null,
        bannerError: null,
        bannerInfo: null,
      });

      window.dispatchEvent(
        new CustomEvent("layout:game-change", {
          detail: { gameId: nextGameId },
        })
      );
    },
  }));
}

export function renderActiveGamesBar(games = [], activeGameId = null) {
  const options = normalizeGamesOptions(games);
  const currentVal =
    activeGameId !== undefined && activeGameId !== null ? String(activeGameId) : "";

  return `
    <div id="active-games-bar" aria-label="Актуальные игры сообщества">
      <template x-if="!games || games.length === 0">
        <span class="small text-body-secondary">Нет актуальных игр</span>
      </template>

      <select
        id="activeGameSelect"
        class="form-select form-select-sm"
        aria-label="Выбор актуальной игры"
        x-show="games && games.length > 0"
        x-model="selectedGameId"
        @change="onGameChange()"
      >
        <option value="" disabled>Выберите игру</option>
        ${options
          .map(
            (opt) =>
              `<option value="${escapeHtml(opt.id)}"${currentVal === opt.id ? " selected" : ""}>${escapeHtml(opt.label)}</option>`
          )
          .join("")}
      </select>
    </div>
  `;
}

export function renderLayout(state = {}) {
  registerLayoutAlpineData(state);

  const activeGamesHtml = renderActiveGamesBar(
    state.activeGames || state.games || [],
    state.gameId
  );

  return `
    <div class="min-vh-100 d-flex flex-column" x-data="vbShellLayout()" x-init="init()">
      <header class="navbar navbar-expand bg-body-tertiary border-bottom sticky-top">
        <div class="container-fluid d-flex align-items-center justify-content-between gap-2">
          <div class="d-flex align-items-center gap-2">
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
              data-back-menu
              data-route="menu"
              aria-label="Вернуться в меню"
              @click="goMenu($event)"
            >
              <span aria-hidden="true">←</span>
              <span>Меню</span>
            </button>
            <span class="navbar-brand mb-0 h6 fw-bold">Volleyball Platform</span>
          </div>

          ${activeGamesHtml}
        </div>
      </header>

      <main class="container-fluid py-3 flex-grow-1 d-flex flex-column gap-3">
        <template x-if="bannerError">
          <div class="alert alert-danger mb-0" role="alert" x-text="bannerError"></div>
        </template>

        <template x-if="bannerInfo">
          <div class="alert alert-info mb-0" role="alert" x-text="bannerInfo"></div>
        </template>

        <div id="route-content" class="flex-grow-1"></div>
      </main>
    </div>
  `;
}