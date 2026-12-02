import { apiRequest } from "../../shared/api/client.js";

export const groupsApi = {
  listGroups() {
    return apiRequest("/api/groups");
  },
  getGroup(chatId) {
    return apiRequest(`/api/groups/${chatId}`);
  },
  upsertGroup(payload) {
    return apiRequest("/api/groups", { method: "POST", body: payload });
  },
  updateGroup(chatId, payload) {
    return apiRequest(`/api/groups/${chatId}`, { method: "PATCH", body: payload });
  },
  listVenues(chatId = null) {
    return apiRequest("/api/groups/venues", { query: { chat_id: chatId } });
  },
  createVenue(payload) {
    return apiRequest("/api/groups/venues", { method: "POST", body: payload });
  },
  deleteVenue(venueId) {
    return apiRequest(`/api/groups/venues/${venueId}`, { method: "DELETE" });
  },
};