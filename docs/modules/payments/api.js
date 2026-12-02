import { apiRequest } from "../../shared/api/client.js";

export const paymentsApi = {
  getBalance(chatId, playerId) {
    return apiRequest("/api/payments/balance", { query: { chat_id: chatId, player_id: playerId } });
  },
  createTransaction(payload) {
    return apiRequest("/api/payments/transactions", { method: "POST", body: payload });
  },
  listTransactions(chatId, playerId = null) {
    return apiRequest("/api/payments/transactions", { query: { chat_id: chatId, player_id: playerId } });
  },
};