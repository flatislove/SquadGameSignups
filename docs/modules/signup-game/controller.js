import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";
import { registerAlpineComponent, ensureAlpineStore } from "../../app/alpine.js";
import { settingsGateway } from "../settings/gateway.js";
import { formatBalanceValue, formatSignupGameDetail } from "./helpers.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

function normalizeTgId(value) {
  if (value === undefined || value === null || typeof value === "boolean") {
    return null;
  }
  const parsed = Number.parseInt(String(value).trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : null;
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

function getActiveGameId() {
  const alpineGameId =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.gameId : undefined;
  if (alpineGameId !== undefined && alpineGameId !== null && alpineGameId !== "") {
    return String(alpineGameId);
  }
  const stateGameId = store?.getState?.()?.gameId;
  if (stateGameId !== undefined && stateGameId !== null && stateGameId !== "") {
    return String(stateGameId);
  }
  return null;
}

function getCurrentTelegramId(meData = null) {
  const tgUser =
    typeof window !== "undefined" ? window.Telegram?.WebApp?.initDataUnsafe?.user : null;
  const state = store?.getState?.() || {};
  const alpineUser =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.user : undefined;
  const user = alpineUser || state.user || null;

  for (const candidate of [
    tgUser?.id,
    meData?.telegram_id,
    meData?.tg_id,
    meData?.player?.telegram_id,
    meData?.player?.tg_id,
    user?.telegram_id,
    user?.tg_id,
    user?.id,
  ]) {
    const normalized = normalizeTgId(candidate);
    if (normalized) return normalized;
  }
  return null;
}

function reportError(controller, message) {
  const text = message || "Произошла ошибка";
  if (typeof store?.setError === "function") {
    controller.error = "";
    store.setError(text);
    return;
  }
  controller.error = text;
}

function reportInfo(controller, message) {
  controller.infoMessage = message || "";
  if (typeof store?.setInfo === "function" && message) {
    store.setInfo(message);
  }
}

function syncSignedState(gameDetail, isSignedUp) {
  if (!gameDetail) return gameDetail;
  const participants = Array.isArray(gameDetail.participants) ? gameDetail.participants : [];
  const signedCount = Math.max(Number(gameDetail.signedCount || 0), participants.length);
  const limit = Number(gameDetail.limit || 0);
  const isFull = limit > 0 && signedCount >= limit;

  return {
    ...gameDetail,
    isSignedUp: Boolean(isSignedUp),
    canSignup: !isSignedUp && !isFull,
    signedCount,
    spotsText: limit > 0 ? `${signedCount} / ${limit}` : `${signedCount}`,
    isFull,
  };
}

export function createSignupGameController() {
  return {
    chatId: null,
    gameId: null,
    telegramId: null,
    loading: false,
    submitting: false,
    error: "",
    infoMessage: "",
    balanceText: "0.00 KZT",
    game: null,
    _loadSeq: 0,

    async init() {
      this.submitting = false;
      this.error = "";
      this.infoMessage = "";

      const state = store?.getState?.() || {};
      const fallbackCard = state.selectedSignupGame || null;
      const initialGameId = getActiveGameId() || fallbackCard?.id || null;
      const initialChatId =
        getActiveChatId() || fallbackCard?.chatId || fallbackCard?.raw?.chat_id || null;
      const initialTgId = getCurrentTelegramId();

      if (fallbackCard && !this.game) {
        this.game = formatSignupGameDetail(
          fallbackCard.raw || fallbackCard,
          fallbackCard,
          initialTgId,
          initialChatId
        );
      }

      this.gameId = initialGameId ? String(initialGameId) : null;
      this.chatId = initialChatId;
      this.telegramId = initialTgId;

      await this.reload();
    },

    async reload({ forceSignedState = null } = {}) {
      const seq = ++this._loadSeq;
      const state = store?.getState?.() || {};
      const fallbackCard = state.selectedSignupGame || null;
      const gameId = getActiveGameId() || fallbackCard?.id || null;
      const chatId =
        getActiveChatId() || fallbackCard?.chatId || fallbackCard?.raw?.chat_id || null;

      this.gameId = gameId ? String(gameId) : null;
      this.chatId = chatId;
      this.error = "";

      if (!this.gameId) {
        this.loading = false;
        reportError(this, "Не выбрана игра для записи");
        return;
      }

      this.loading = true;
      try {
        const [meRes, gameRes, gamesListRes] = await Promise.allSettled([
          apiRequest("/api/players/me", {
            query: chatId ? { chat_id: chatId } : undefined,
          }),
          typeof settingsGateway?.getGameDetails === "function"
            ? settingsGateway.getGameDetails(this.gameId, chatId)
            : apiRequest(`/api/games/${encodeURIComponent(this.gameId)}`, {
                query: chatId ? { chat_id: chatId } : undefined,
              }),
          apiRequest("/api/games", {
            query: chatId ? { chat_id: chatId } : undefined,
          }),
        ]);

        if (seq !== this._loadSeq) return;

        const meData = meRes.status === "fulfilled" && meRes.value ? meRes.value : null;
        if (meData) {
          const rawBalance =
            meData.balance ?? meData.player?.balance ?? meData.wallet?.balance ?? 0;
          this.balanceText = formatBalanceValue(rawBalance);
        }

        const currentTgId = getCurrentTelegramId(meData) || this.telegramId;
        this.telegramId = currentTgId;

        let gamePayload = gameRes.status === "fulfilled" ? gameRes.value : null;
        if (gamePayload && typeof gamePayload === "object" && gamePayload.game) {
          gamePayload = gamePayload.game;
        }

        if (!gamePayload && gamesListRes.status === "fulfilled") {
          const rawList = Array.isArray(gamesListRes.value?.games)
            ? gamesListRes.value.games
            : Array.isArray(gamesListRes.value)
              ? gamesListRes.value
              : [];
          gamePayload =
            rawList.find(
              (item) => String(item?.id ?? item?.game_id ?? "") === String(this.gameId)
            ) || null;
        }

        if (!gamePayload && !fallbackCard) {
          const msg =
            gameRes.status === "rejected"
              ? gameRes.reason?.message || "Не удалось загрузить данные игры"
              : "Игра не найдена";
          reportError(this, msg);
          return;
        }

        let formatted = formatSignupGameDetail(
          gamePayload,
          fallbackCard,
          currentTgId,
          chatId
        );
        if (typeof forceSignedState === "boolean") {
          formatted = syncSignedState(formatted, forceSignedState);
        }

        this.game = formatted;
      } catch (err) {
        if (seq !== this._loadSeq) return;
        reportError(this, err?.message || "Ошибка загрузки страницы записи");
      } finally {
        if (seq === this._loadSeq) {
          this.loading = false;
        }
      }
    },

    async signup() {
      if (!this.gameId || this.submitting || !this.game?.canSignup) return;

      this.submitting = true;
      this.error = "";
      this.infoMessage = "";

      const tgId = this.telegramId || getCurrentTelegramId();
      const chatId = this.chatId || getActiveChatId();
      const requestBody = {
        ...(chatId ? { chat_id: chatId } : {}),
        ...(tgId ? { telegram_id: Number(tgId) } : {}),
      };

      try {
        let actionRes = null;
        if (typeof settingsGateway?.signupForGame === "function") {
          actionRes = await settingsGateway.signupForGame(this.gameId, requestBody, chatId);
        } else {
          actionRes = await apiRequest(`/api/games/${encodeURIComponent(this.gameId)}/signup`, {
            method: "POST",
            query: chatId ? { chat_id: chatId } : undefined,
            body: requestBody,
          });
        }

        const baseGame = actionRes?.game
          ? formatSignupGameDetail(actionRes.game, this.game, tgId, chatId)
          : this.game;
        this.game = syncSignedState(baseGame, true);

        reportInfo(this, "Вы записаны на игру");
        await this.reload({ forceSignedState: true });
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("signups:refresh"));
        }
      } catch (err) {
        const msg = err?.message || "Не удалось записаться на игру";
        if (String(msg).toLowerCase().includes("уже записан")) {
          this.game = syncSignedState(this.game, true);
          await this.reload({ forceSignedState: true });
        }
        reportError(this, msg);
      } finally {
        this.submitting = false;
      }
    },

    async cancelSignup() {
      if (!this.gameId || this.submitting) return;

      this.submitting = true;
      this.error = "";
      this.infoMessage = "";

      const tgId = this.telegramId || getCurrentTelegramId();
      const chatId = this.chatId || getActiveChatId();

      try {
        let actionRes = null;
        if (typeof settingsGateway?.cancelGameSignup === "function") {
          actionRes = await settingsGateway.cancelGameSignup(this.gameId, chatId, tgId);
        } else {
          actionRes = await apiRequest(`/api/games/${encodeURIComponent(this.gameId)}/signup`, {
            method: "DELETE",
            query: {
              ...(chatId ? { chat_id: chatId } : {}),
              ...(tgId ? { telegram_id: Number(tgId) } : {}),
            },
          });
        }

        const baseGame = actionRes?.game
          ? formatSignupGameDetail(actionRes.game, this.game, tgId, chatId)
          : this.game;
        this.game = syncSignedState(baseGame, false);

        reportInfo(this, "Запись на игру отменена");
        await this.reload({ forceSignedState: false });
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("signups:refresh"));
        }
      } catch (err) {
        reportError(this, err?.message || "Не удалось отменить запись");
      } finally {
        this.submitting = false;
      }
    },

    goBackToSignups() {
      const chatId = this.chatId || getActiveChatId();
      store.setState({
        route: "signups",
        gameId: null,
        ...(chatId ? { chatId } : {}),
      });

      const alpineApp = ensureAlpineStore("app");
      if (alpineApp) {
        alpineApp.gameId = null;
        if (chatId) {
          alpineApp.chatId = chatId;
        }
        alpineApp.route = "signups";
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("signups:refresh"));
        window.dispatchEvent(
          new CustomEvent("route:navigate", {
            detail: {
              route: "signups",
              gameId: null,
              chatId,
            },
          })
        );
      }
    },
  };
}

registerAlpineComponent("signupGameApp", createSignupGameController);