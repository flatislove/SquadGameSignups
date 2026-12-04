import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";
import { registerAlpineComponent, ensureAlpineStore } from "../../app/alpine.js";
import {
  isGameSignedUp,
  isGameOpenForSignup,
  formatBalanceValue,
  formatSignupGameCard,
} from "./helpers.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

function getActiveChatId() {
  const alpineChatId =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.chatId : undefined;
  if (alpineChatId !== undefined && alpineChatId !== null && alpineChatId !== "") {
    return alpineChatId;
  }
  const stateChatId = store?.getState?.()?.chatId;
  if (stateChatId !== undefined && stateChatId !== null && stateChatId !== "") {
    return stateChatId;
  }
  try {
    return localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

function getCurrentUserId() {
  const state = store?.getState?.() || {};
  const alpineUser =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.user : undefined;
  const user = alpineUser || state.user || null;
  return user?.player_id ?? user?.id ?? user?.telegram_id ?? null;
}

function normalizeGameWithSignups(game) {
  const rawSignups = Array.isArray(game?.signups)
    ? game.signups
    : Array.isArray(game?.participants)
      ? game.participants
      : [];

  const activeSignups = rawSignups.filter(
    (item) => String(item?.signup_status || "confirmed").trim().toLowerCase() !== "cancelled"
  );

  const rawCount =
    game?.signed_up_count ?? game?.signups_count ?? game?.registered_count ?? null;
  const count =
    typeof rawCount === "number" && Number.isFinite(rawCount)
      ? rawCount
      : activeSignups.length;

  return {
    ...game,
    signups: activeSignups,
    signed_up_count: count,
    signups_count: count,
  };
}

function checkIsSignedUp(game, mePayload, fallbackUserId) {
  const candidateIds = [
    mePayload?.player_id,
    mePayload?.player?.id,
    mePayload?.id,
    mePayload?.telegram_id,
    mePayload?.player?.telegram_id,
    fallbackUserId,
  ]
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== "")
    .map((v) => String(v));

  for (const id of candidateIds) {
    if (isGameSignedUp(game, id)) {
      return true;
    }
  }

  const activeSignups = Array.isArray(game?.signups) ? game.signups : [];
  return activeSignups.some((row) => {
    const rowIds = [
      row?.player_id,
      row?.players?.id,
      row?.telegram_id,
      row?.players?.telegram_id,
    ]
      .filter((v) => v !== undefined && v !== null && String(v).trim() !== "")
      .map((v) => String(v));
    return rowIds.some((rid) => candidateIds.includes(rid));
  });
}

export function createSignupsController() {
  return {
    chatId: null,
    loading: false,
    actionGameId: null,
    error: "",
    balanceText: "0.00 KZT",
    signedUpGames: [],
    availableGames: [],
    _reloadSeq: 0,
    _unsubscribeStore: null,
    _onRefreshEvent: null,

    async init() {
      this.actionGameId = null;

      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
      }
      if (typeof store?.subscribe === "function") {
        this._unsubscribeStore = store.subscribe(() => {
          const nextChatId = getActiveChatId();
          if (String(nextChatId || "") !== String(this.chatId || "")) {
            void this.reload();
          }
        });
      }

      if (typeof window !== "undefined") {
        if (this._onRefreshEvent) {
          window.removeEventListener("signups:refresh", this._onRefreshEvent);
        }
        this._onRefreshEvent = () => {
          void this.reload();
        };
        window.addEventListener("signups:refresh", this._onRefreshEvent);
      }

      await this.reload();
    },

    destroy() {
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
        this._unsubscribeStore = null;
      }
      if (typeof window !== "undefined" && this._onRefreshEvent) {
        window.removeEventListener("signups:refresh", this._onRefreshEvent);
        this._onRefreshEvent = null;
      }
    },

    async reload() {
      const seq = ++this._reloadSeq;
      const chatId = getActiveChatId();
      this.chatId = chatId;
      this.error = "";

      if (!chatId) {
        this.loading = false;
        this.balanceText = "0.00 KZT";
        this.signedUpGames = [];
        this.availableGames = [];
        this.error = "Не выбрана группа";
        return;
      }

      this.loading = true;
      try {
        const [meRes, gamesRes] = await Promise.allSettled([
          apiRequest("/api/players/me", { query: { chat_id: chatId } }),
          apiRequest("/api/games", { query: { chat_id: chatId } }),
        ]);

        if (seq !== this._reloadSeq) return;

        const meData = meRes.status === "fulfilled" && meRes.value ? meRes.value : null;
        if (meData) {
          const rawBalance =
            meData.balance ?? meData.player?.balance ?? meData.wallet?.balance ?? 0;
          this.balanceText = formatBalanceValue(rawBalance);
        }

        if (gamesRes.status === "rejected") {
          this.error = gamesRes.reason?.message || "Не удалось загрузить игры";
          this.signedUpGames = [];
          this.availableGames = [];
          return;
        }

        const rawGames = Array.isArray(gamesRes.value?.games)
          ? gamesRes.value.games
          : Array.isArray(gamesRes.value)
            ? gamesRes.value
            : [];

        const fallbackUserId = getCurrentUserId();
        const signed = [];
        const available = [];

        for (const rawGame of rawGames) {
          const normalizedGame = normalizeGameWithSignups(rawGame);
          const card = formatSignupGameCard(normalizedGame);
          if (checkIsSignedUp(normalizedGame, meData, fallbackUserId)) {
            signed.push(card);
          } else if (isGameOpenForSignup(normalizedGame)) {
            available.push(card);
          }
        }

        this.signedUpGames = signed;
        this.availableGames = available;
      } catch (err) {
        if (seq !== this._reloadSeq) return;
        this.error = err?.message || "Ошибка загрузки данных записи";
      } finally {
        if (seq === this._reloadSeq) {
          this.loading = false;
        }
      }
    },

    openGameSignup(card) {
      const gameId = card?.id ?? card?.game_id ?? null;
      if (!gameId) return;

      const normalizedId = String(gameId);
      store.setState({
        gameId: normalizedId,
        matchId: null,
        selectedSignupGame: card,
      });

      const alpineApp = ensureAlpineStore("app");
      if (alpineApp) {
        alpineApp.gameId = normalizedId;
        alpineApp.matchId = null;
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("signups:open-game", {
            detail: {
              gameId: normalizedId,
              chatId: this.chatId,
              card,
            },
          })
        );
      }
    },

    goBack() {
      const stepEvent = new CustomEvent("shell:step-back", {
        cancelable: true,
        detail: { source: "signups-back" },
      });
      if (typeof window !== "undefined" && (!window.dispatchEvent(stepEvent) || stepEvent.defaultPrevented)) {
        return;
      }
      const alpineApp = ensureAlpineStore("app");
      if (alpineApp) {
        alpineApp.route = "menu";
      }
      if (typeof window !== "undefined") {
        window.location.assign("./menu.html");
      }
    },
  };
}

registerAlpineComponent("signupsApp", createSignupsController);