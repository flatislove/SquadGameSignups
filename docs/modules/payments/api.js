import { apiRequest } from "../../shared/api/client.js";

export const paymentsApi = {
  getBalance(chatId, playerId = null) {
    return apiRequest("/api/payments/balance", {
      query: { chat_id: chatId, player_id: playerId },
    });
  },
  createTransaction(payload) {
    return apiRequest("/api/payments/transactions", {
      method: "POST",
      body: payload,
    });
  },
  listTransactions(chatId, playerId = null) {
    return apiRequest("/api/payments/transactions", {
      query: { chat_id: chatId, player_id: playerId },
    });
  },
  listReceipts(chatId, gameId = null) {
    return apiRequest("/api/payments/receipts", {
      query: { chat_id: chatId, game_id: gameId },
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