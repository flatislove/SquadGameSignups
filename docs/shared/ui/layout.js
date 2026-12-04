import { store } from "../../app/store.js";
import { registerAlpineComponent, ensureAlpineStore } from "../../app/alpine.js";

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

function clearGlobalBanners() {
  const appStore = ensureAlpineStore("app");
  if (appStore) {
    appStore.bannerError = null;
    appStore.bannerInfo = null;
  }
  store?.setState?.({
    bannerError: null,
    bannerInfo: null,
  });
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

function createShellLayoutFactory(state = {}) {
  const initialGames = normalizeGamesOptions(state.activeGames || state.games || []);
  const initialGameId =
    state.gameId !== undefined && state.gameId !== null ? String(state.gameId) : "";

  return () => ({
    games: initialGames,
    selectedGameId: initialGameId,
    bannerError: state.bannerError || null,
    bannerInfo: state.bannerInfo || null,
    _unsubscribeStore: null,

    syncFromStore() {
      const latest = store?.getState?.() || {};
      const appStore = ensureAlpineStore("app");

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
      const appStore = ensureAlpineStore("app");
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

      clearGlobalBanners();
      this.bannerError = null;
      this.bannerInfo = null;

      const stepEvent = new CustomEvent("shell:step-back", {
        cancelable: true,
        detail: { source: "header-back" },
      });
      const notCancelled = window.dispatchEvent(stepEvent);
      if (!notCancelled || stepEvent.defaultPrevented) {
        return;
      }

      navigateToMenu();
    },

    onGameChange() {
      const nextGameId = this.selectedGameId || null;
      this.bannerError = null;
      this.bannerInfo = null;

      const appStore = ensureAlpineStore("app");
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
  });
}

export function registerLayoutAlpineData(state = {}) {
  registerAlpineComponent("vbShellLayout", createShellLayoutFactory(state));
}

export function bindLayoutEvents(root = document, handlers = {}) {
  if (!root || typeof root.addEventListener !== "function") return () => {};
  if (root.__vbLayoutBound && typeof root.__vbLayoutCleanup === "function") {
    return root.__vbLayoutCleanup;
  }

  const {
    onGameChange,
    onMenuClick,
    onDismissError,
    onDismissInfo,
    onRouteSelect,
  } = handlers;

  const handleChange = (event) => {
    const select = event.target?.closest?.("#activeGameSelect, [data-game-select]");
    if (!select) return;

    const nextGameId = select.value || null;
    if (typeof onGameChange === "function") {
      onGameChange(nextGameId, event);
    }
  };

  const handleClick = (event) => {
    const menuBtn = event.target?.closest?.("[data-back-menu], [data-action='menu'], [data-go-menu]");
    if (menuBtn) {
      event.preventDefault();
      clearGlobalBanners();
      if (typeof onMenuClick === "function") {
        onMenuClick(event);
      } else {
        const stepEvent = new CustomEvent("shell:step-back", {
          cancelable: true,
          detail: { source: "header-back" },
        });
        if (window.dispatchEvent(stepEvent)) {
          navigateToMenu();
        }
      }
      return;
    }

    const dismissErrorBtn = event.target?.closest?.("[data-dismiss='error']");
    if (dismissErrorBtn) {
      event.preventDefault();
      clearGlobalBanners();
      if (typeof onDismissError === "function") {
        onDismissError(event);
      }
      return;
    }

    const dismissInfoBtn = event.target?.closest?.("[data-dismiss='info']");
    if (dismissInfoBtn) {
      event.preventDefault();
      clearGlobalBanners();
      if (typeof onDismissInfo === "function") {
        onDismissInfo(event);
      }
      return;
    }

    const routeEl = event.target?.closest?.("[data-route]");
    if (routeEl && typeof onRouteSelect === "function") {
      const route = routeEl.getAttribute("data-route");
      if (route && route !== "menu") {
        clearGlobalBanners();
        onRouteSelect(route, event);
      }
    }
  };

  root.addEventListener("change", handleChange);
  root.addEventListener("click", handleClick);

  const cleanup = () => {
    root.removeEventListener("change", handleChange);
    root.removeEventListener("click", handleClick);
    root.__vbLayoutBound = false;
    root.__vbLayoutCleanup = null;
  };

  root.__vbLayoutBound = true;
  root.__vbLayoutCleanup = cleanup;
  return cleanup;
}

export function renderActiveGamesBar(games = [], activeGameId = null) {
  const options = normalizeGamesOptions(games);
  const currentVal =
    activeGameId !== undefined && activeGameId !== null ? String(activeGameId) : "";

  return `
    <div
      id="active-games-bar"
      aria-label="Актуальные игры сообщества"
      x-show="games && games.length > 0"
    >
      <select
        id="activeGameSelect"
        class="form-select form-select-sm"
        aria-label="Выбор актуальной игры"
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
              aria-label="Назад"
              @click="goMenu($event)"
            >
              <span aria-hidden="true">←</span>
              <span>Назад</span>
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