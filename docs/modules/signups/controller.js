import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";
import { registerAlpineComponent, ensureAlpineStore } from "../../app/alpine.js";
import {
  isGameOpenForSignup,
  formatBalanceValue,
  formatSignupGameCard,
} from "./helpers.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

function normalizeTgId(value) {
  if (value === undefined || value === null || typeof value === "boolean") {
    return null;
  }
  const parsed = Number.parseInt(String(value).trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : null;
}

function normalizeChatId(value) {
  if (value === undefined || value === null || typeof value === "boolean") {
    return null;
  }
  const str = String(value).trim();
  return str.length > 0 ? str : null;
}

function normalizePlayerId(value) {
  if (value === undefined || value === null || typeof value === "boolean") {
    return null;
  }
  const str = String(value).trim();
  return str.length > 0 ? str : null;
}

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

function getCurrentTelegramId(mePayload = null) {
  const tgUser =
    typeof window !== "undefined" ? window.Telegram?.WebApp?.initDataUnsafe?.user : null;
  const state = store?.getState?.() || {};
  const alpineUser =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.user : undefined;
  const user = alpineUser || state.user || null;

  for (const candidate of [
    tgUser?.id,
    mePayload?.telegram_id,
    mePayload?.tg_id,
    mePayload?.player?.telegram_id,
    mePayload?.player?.tg_id,
    user?.telegram_id,
    user?.tg_id,
    user?.id,
  ]) {
    const normalized = normalizeTgId(candidate);
    if (normalized) return normalized;
  }
  return null;
}

function getCurrentPlayerId(mePayload = null) {
  for (const candidate of [
    mePayload?.player_id,
    mePayload?.player?.id,
    mePayload?.player?.player_id,
    mePayload?.id,
  ]) {
    const normalized = normalizePlayerId(candidate);
    if (normalized) return normalized;
  }
  return null;
}

function normalizeGameWithSignups(game, activeChatId = null) {
  const rawSignups = Array.isArray(game?.signups)
    ? game.signups
    : Array.isArray(game?.participants)
      ? game.participants
      : [];

  const groupId = normalizeChatId(activeChatId ?? game?.chat_id);

  const activeSignups = rawSignups.filter((item) => {
    if (!item || typeof item !== "object") return false;
    const status = String(item.signup_status || "confirmed").trim().toLowerCase();
    if (status === "cancelled") return false;

    const itemChatId =
      normalizeChatId(item.chat_id) ||
      normalizeChatId(item.players?.chat_id) ||
      normalizeChatId(item.player?.chat_id);

    if (groupId && itemChatId && String(itemChatId) !== String(groupId)) {
      return false;
    }
    return true;
  });

  const rawCount =
    game?.signed_up_count ?? game?.signups_count ?? game?.registered_count ?? null;
  const count =
    typeof rawCount === "number" && Number.isFinite(rawCount)
      ? rawCount
      : activeSignups.length;

  return {
    ...game,
    chat_id: groupId ?? game?.chat_id ?? null,
    signups: activeSignups,
    signed_up_count: count,
    signups_count: count,
  };
}

function checkIsSignedUp(game, mePayload, fallbackTelegramId, activeChatId = null) {
  const targetTgId = getCurrentTelegramId(mePayload) || normalizeTgId(fallbackTelegramId);
  const targetPlayerId = getCurrentPlayerId(mePayload);
  const targetChatId = normalizeChatId(activeChatId ?? game?.chat_id);
  const activeSignups = Array.isArray(game?.signups) ? game.signups : [];

  if (targetTgId) {
    const matchedByTg = activeSignups.some((row) => {
      const rowTgId =
        normalizeTgId(row?.telegram_id) ||
        normalizeTgId(row?.tg_id) ||
        normalizeTgId(row?.players?.telegram_id) ||
        normalizeTgId(row?.players?.tg_id) ||
        normalizeTgId(row?.player?.telegram_id) ||
        normalizeTgId(row?.player?.tg_id);

      if (!rowTgId || rowTgId !== targetTgId) {
        return false;
      }

      const rowChatId =
        normalizeChatId(row?.chat_id) ||
        normalizeChatId(row?.players?.chat_id) ||
        normalizeChatId(row?.player?.chat_id) ||
        targetChatId;

      if (targetChatId && rowChatId && String(rowChatId) !== String(targetChatId)) {
        return false;
      }

      return true;
    });

    if (matchedByTg) {
      return true;
    }
  }

  if (targetPlayerId) {
    const matchedByPlayer = activeSignups.some((row) => {
      const rowPlayerId =
        normalizePlayerId(row?.player_id) ||
        normalizePlayerId(row?.players?.id) ||
        normalizePlayerId(row?.player?.id);

      if (!rowPlayerId || rowPlayerId !== targetPlayerId) {
        return false;
      }

      const rowChatId =
        normalizeChatId(row?.chat_id) ||
        normalizeChatId(row?.players?.chat_id) ||
        normalizeChatId(row?.player?.chat_id) ||
        targetChatId;

      if (targetChatId && rowChatId && String(rowChatId) !== String(targetChatId)) {
        return false;
      }

      return true;
    });

    if (matchedByPlayer) {
      return true;
    }
  }

  if (!targetTgId && !targetPlayerId) {
    return game?.is_signed_up === true || game?.isSignedUp === true;
  }

  if (activeSignups.length > 0) {
    return false;
  }

  return game?.is_signed_up === true || game?.isSignedUp === true;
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

        const fallbackTelegramId = getCurrentTelegramId(meData);
        const signed = [];
        const available = [];

        for (const rawGame of rawGames) {
          const normalizedGame = normalizeGameWithSignups(rawGame, chatId);
          const signedByTgAndGroup = checkIsSignedUp(
            normalizedGame,
            meData,
            fallbackTelegramId,
            chatId
          );
          const baseCard = formatSignupGameCard(
            {
              ...normalizedGame,
              is_signed_up: signedByTgAndGroup,
            },
            null,
            fallbackTelegramId,
            chatId
          );
          const card = {
            ...baseCard,
            is_signed_up: signedByTgAndGroup,
            isSignedUp: signedByTgAndGroup,
          };

          if (signedByTgAndGroup) {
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
      const telegramId = getCurrentTelegramId();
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
              telegramId,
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