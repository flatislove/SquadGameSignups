import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";
import { registerAlpineComponent, ensureAlpineStore } from "../../app/alpine.js";
import { settingsGateway } from "../settings/gateway.js";
import { formatBalanceValue, formatSignupGameDetail } from "./helpers.js";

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

function getCurrentUserId() {
  const state = store?.getState?.() || {};
  const alpineUser =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.user : undefined;
  const user = alpineUser || state.user || null;
  return user?.player_id ?? user?.id ?? user?.telegram_id ?? null;
}

export function createSignupGameController() {
  return {
    chatId: null,
    gameId: null,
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
      const initialChatId = getActiveChatId() || fallbackCard?.raw?.chat_id || null;

      if (fallbackCard && !this.game) {
        this.game = formatSignupGameDetail(
          fallbackCard.raw || fallbackCard,
          fallbackCard,
          getCurrentUserId()
        );
      }

      this.gameId = initialGameId ? String(initialGameId) : null;
      this.chatId = initialChatId;

      await this.reload();
    },

    async reload() {
      const seq = ++this._loadSeq;
      const state = store?.getState?.() || {};
      const fallbackCard = state.selectedSignupGame || null;
      const gameId = getActiveGameId() || fallbackCard?.id || null;
      const chatId = getActiveChatId() || fallbackCard?.raw?.chat_id || null;

      this.gameId = gameId ? String(gameId) : null;
      this.chatId = chatId;
      this.error = "";

      if (!this.gameId) {
        this.loading = false;
        this.error = "Не выбрана игра для записи";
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

        let currentUserId = getCurrentUserId();
        if (meRes.status === "fulfilled" && meRes.value) {
          const meData = meRes.value;
          currentUserId = meData.id ?? meData.player_id ?? currentUserId;
          const rawBalance =
            meData.balance ?? meData.player?.balance ?? meData.wallet?.balance ?? 0;
          this.balanceText = formatBalanceValue(rawBalance);
        }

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
          this.error =
            gameRes.status === "rejected"
              ? gameRes.reason?.message || "Не удалось загрузить данные игры"
              : "Игра не найдена";
          return;
        }

        this.game = formatSignupGameDetail(gamePayload, fallbackCard, currentUserId);
      } catch (err) {
        if (seq !== this._loadSeq) return;
        this.error = err?.message || "Ошибка загрузки страницы записи";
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

      try {
        if (typeof settingsGateway?.signupForGame === "function") {
          await settingsGateway.signupForGame(this.gameId, {}, this.chatId);
        } else {
          await apiRequest(`/api/games/${encodeURIComponent(this.gameId)}/signup`, {
            method: "POST",
            query: this.chatId ? { chat_id: this.chatId } : undefined,
            body: this.chatId ? { chat_id: this.chatId } : {},
          });
        }

        this.infoMessage = "Вы записаны на игру";
        store?.setInfo?.("Вы записаны на игру");
        await this.reload();
      } catch (err) {
        const msg = err?.message || "Не удалось записаться на игру";
        this.error = msg;
        store?.setError?.(msg);
      } finally {
        this.submitting = false;
      }
    },

    async cancelSignup() {
      if (!this.gameId || this.submitting || !this.game?.isSignedUp) return;

      this.submitting = true;
      this.error = "";
      this.infoMessage = "";

      try {
        if (typeof settingsGateway?.cancelGameSignup === "function") {
          await settingsGateway.cancelGameSignup(this.gameId, this.chatId);
        } else {
          await apiRequest(`/api/games/${encodeURIComponent(this.gameId)}/signup`, {
            method: "DELETE",
            query: this.chatId ? { chat_id: this.chatId } : undefined,
          });
        }

        this.infoMessage = "Запись на игру отменена";
        store?.setInfo?.("Запись на игру отменена");
        await this.reload();
      } catch (err) {
        const msg = err?.message || "Не удалось отменить запись";
        this.error = msg;
        store?.setError?.(msg);
      } finally {
        this.submitting = false;
      }
    },

    goBackToSignups() {
      store.setState({
        route: "signups",
        gameId: null,
      });

      const alpineApp = ensureAlpineStore("app");
      if (alpineApp) {
        alpineApp.gameId = null;
        alpineApp.route = "signups";
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("signups:refresh"));
        window.dispatchEvent(
          new CustomEvent("route:navigate", {
            detail: {
              route: "signups",
              gameId: null,
            },
          })
        );
      }
    },
  };
}

registerAlpineComponent("signupGameApp", createSignupGameController);