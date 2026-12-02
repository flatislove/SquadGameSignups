import { apiRequest } from "../../shared/api/client.js";

export const groupsApi = {
  listGroups() {
    return apiRequest("/api/groups");
  },
  upsertGroup(payload) {
    return apiRequest("/api/groups", { method: "POST", body: payload });
  },
  listVenues(chatId = null) {
    return apiRequest("/api/groups/venues", { query: { chat_id: chatId } });
  },
  createVenue(payload) {
    return apiRequest("/api/groups/venues", { method: "POST", body: payload });
  },
};