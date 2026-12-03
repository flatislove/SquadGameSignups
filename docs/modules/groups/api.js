import { apiRequest } from "../../shared/api/client.js";
import { store } from "../../app/store.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

function normalizeId(rawId) {
  if (rawId === undefined || rawId === null || rawId === "") {
    return null;
  }
  const num = Number(rawId);
  return Number.isFinite(num) && num !== 0 ? num : rawId;
}

function getStoredChatId() {
  try {
    return localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY);
  } catch {
    return null;
  }
}

function resolveChatId(chatId) {
  if (chatId !== undefined) {
    return normalizeId(chatId);
  }

  const alpineChatId = window.Alpine?.store?.("app")?.chatId;
  if (alpineChatId !== undefined && alpineChatId !== null && alpineChatId !== "") {
    return normalizeId(alpineChatId);
  }

  const storeChatId = store?.getState?.()?.chatId;
  if (storeChatId !== undefined && storeChatId !== null && storeChatId !== "") {
    return normalizeId(storeChatId);
  }

  return normalizeId(getStoredChatId());
}

function withResolvedChatId(payload = {}) {
  const base = payload && typeof payload === "object" ? payload : {};
  const sourceChatId = base.chat_id !== undefined ? base.chat_id : undefined;
  const resolvedChatId = resolveChatId(sourceChatId);
  return {
    ...base,
    ...(resolvedChatId !== null ? { chat_id: resolvedChatId } : {}),
  };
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
    const resolvedChatId = resolveChatId(chatId);
    const options =
      resolvedChatId !== null && resolvedChatId !== undefined
        ? { query: { chat_id: resolvedChatId } }
        : undefined;
    return apiRequest("/api/groups/venues", options);
  },
  createVenue(payload) {
    return apiRequest("/api/groups/venues", {
      method: "POST",
      body: withResolvedChatId(payload),
    });
  },
  updateVenue(venueId, payload) {
    const normalizedId = normalizeId(venueId);
    return apiRequest(`/api/groups/venues/${encodeURIComponent(String(normalizedId))}`, {
      method: "PATCH",
      body: payload,
    });
  },
  deleteVenue(venueId) {
    const normalizedId = normalizeId(venueId);
    return apiRequest(`/api/groups/venues/${encodeURIComponent(String(normalizedId))}`, {
      method: "DELETE",
    });
  },
};

if (typeof window !== "undefined") {
  window.VbApi = window.VbApi || {};
  window.VbApi.groups = groupsApi;
  window.groupsApi = groupsApi;
}