import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

function normalizeValue(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return null;
  }
  const num = Number(rawValue);
  return Number.isFinite(num) && num !== 0 ? num : rawValue;
}

function getStoredChatId() {
  try {
    return localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY);
  } catch {
    return null;
  }
}

function resolveStoreValue(storeKey) {
  const alpineVal = window.Alpine?.store?.("app")?.[storeKey];
  if (alpineVal !== undefined && alpineVal !== null && alpineVal !== "") {
    return normalizeValue(alpineVal);
  }

  const stateVal = store?.getState?.()?.[storeKey];
  if (stateVal !== undefined && stateVal !== null && stateVal !== "") {
    return normalizeValue(stateVal);
  }

  if (storeKey === "chatId") {
    return normalizeValue(getStoredChatId());
  }

  return null;
}

function resolveParam(explicitValue, storeKey) {
  return explicitValue === undefined ? resolveStoreValue(storeKey) : normalizeValue(explicitValue);
}

export const paymentsApi = {
  getBalance(chatId = undefined, playerId = null) {
    const resolvedChatId = resolveParam(chatId, "chatId");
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
    const resolvedChatId = resolveParam(chatId, "chatId");
    return apiRequest("/api/payments/transactions", {
      query: { chat_id: resolvedChatId, player_id: playerId },
    });
  },
  listReceipts(chatId = undefined, gameId = undefined) {
    const resolvedChatId = resolveParam(chatId, "chatId");
    const resolvedGameId = resolveParam(gameId, "gameId");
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