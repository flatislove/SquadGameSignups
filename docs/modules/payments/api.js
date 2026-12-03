import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";

function resolveStoreValue(value, storeKey) {
  if (value !== undefined && value !== null && value !== "") {
    return value;
  }
  const alpineVal = window.Alpine?.store?.("app")?.[storeKey];
  if (alpineVal !== undefined && alpineVal !== null && alpineVal !== "") {
    return alpineVal;
  }
  const stateVal = store?.getState?.()?.[storeKey];
  return stateVal !== undefined && stateVal !== null && stateVal !== ""
    ? stateVal
    : null;
}

export const paymentsApi = {
  getBalance(chatId = undefined, playerId = null) {
    const resolvedChatId = chatId === undefined ? resolveStoreValue(null, "chatId") : chatId;
    return apiRequest("/api/payments/balance", {
      query: { chat_id: resolvedChatId, player_id: playerId },
    });
  },
  createTransaction(payload) {
    return apiRequest("/api/payments/transactions", {
      method: "POST",
      body: payload,
    });
  },
  listTransactions(chatId = undefined, playerId = null) {
    const resolvedChatId = chatId === undefined ? resolveStoreValue(null, "chatId") : chatId;
    return apiRequest("/api/payments/transactions", {
      query: { chat_id: resolvedChatId, player_id: playerId },
    });
  },
  listReceipts(chatId = undefined, gameId = undefined) {
    const resolvedChatId = chatId === undefined ? resolveStoreValue(null, "chatId") : chatId;
    const resolvedGameId = gameId === undefined ? resolveStoreValue(null, "gameId") : gameId;
    return apiRequest("/api/payments/receipts", {
      query: { chat_id: resolvedChatId, game_id: resolvedGameId },
    });
  },
  submitReceipt(payload) {
    return apiRequest("/api/payments/receipts", {
      method: "POST",
      body: payload,
    });
  },
  verifyReceipt(receiptId, payload = { status: "paid" }) {
    return apiRequest(`/api/payments/receipts/${receiptId}`, {
      method: "PATCH",
      body: payload,
    });
  },
};

if (typeof window !== "undefined") {
  window.VbApi = window.VbApi || {};
  window.VbApi.payments = paymentsApi;
  window.paymentsApi = paymentsApi;
}