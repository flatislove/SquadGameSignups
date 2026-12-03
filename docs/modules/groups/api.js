import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";

function resolveChatId(chatId) {
  if (chatId !== undefined && chatId !== null && chatId !== "") {
    return chatId;
  }
  const alpineChatId = window.Alpine?.store?.("app")?.chatId;
  if (alpineChatId !== undefined && alpineChatId !== null && alpineChatId !== "") {
    return alpineChatId;
  }
  const storeChatId = store?.getState?.()?.chatId;
  return storeChatId !== undefined && storeChatId !== null && storeChatId !== ""
    ? storeChatId
    : null;
}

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
  listVenues(chatId = undefined) {
    const resolvedChatId = chatId === undefined ? resolveChatId() : chatId;
    return apiRequest("/api/groups/venues", { query: { chat_id: resolvedChatId } });
  },
  createVenue(payload) {
    return apiRequest("/api/groups/venues", { method: "POST", body: payload });
  },
  deleteVenue(venueId) {
    return apiRequest(`/api/groups/venues/${venueId}`, { method: "DELETE" });
  },
};

if (typeof window !== "undefined") {
  window.VbApi = window.VbApi || {};
  window.VbApi.groups = groupsApi;
  window.groupsApi = groupsApi;
}