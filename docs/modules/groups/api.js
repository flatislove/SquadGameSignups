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
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage?.getItem(ACTIVE_GROUP_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function resolveChatId(chatId) {
  if (chatId !== undefined) {
    return normalizeId(chatId);
  }

  const alpineChatId =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.chatId : undefined;
  if (alpineChatId !== undefined && alpineChatId !== null && alpineChatId !== "") {
    return normalizeId(alpineChatId);
  }

  const storeChatId = store?.getState?.()?.chatId;
  if (storeChatId !== undefined && storeChatId !== null && storeChatId !== "") {
    return normalizeId(storeChatId);
  }

  return normalizeId(getStoredChatId());
}

function withResolvedChatId(payload = {}, explicitChatId = undefined) {
  const base = payload && typeof payload === "object" ? payload : {};
  const sourceChatId = explicitChatId !== undefined ? explicitChatId : base.chat_id;
  const resolvedChatId = resolveChatId(sourceChatId);
  return {
    ...base,
    ...(resolvedChatId !== null ? { chat_id: resolvedChatId } : {}),
  };
}

function isMethodNotAllowedError(err) {
  const msg = String(err?.message || "").toLowerCase();
  return msg.includes("405") || msg.includes("method not allowed");
}

async function requestWith405Fallback(candidates = []) {
  let lastError = null;
  for (let i = 0; i < candidates.length; i += 1) {
    const req = candidates[i];
    try {
      return await apiRequest(req.path, req.options);
    } catch (err) {
      lastError = err;
      const hasNext = i < candidates.length - 1;
      if (!hasNext || !isMethodNotAllowedError(err)) {
        throw err;
      }
    }
  }
  throw lastError || new Error("Ошибка запроса");
}

export const groupsApi = {
  listGroups() {
    return apiRequest("/api/groups");
  },
  getGroup(chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    const encodedChatId = encodeURIComponent(String(resolvedChatId));
    return apiRequest(`/api/groups/${encodedChatId}`);
  },
  upsertGroup(payload = {}) {
    return apiRequest("/api/groups", {
      method: "POST",
      body: withResolvedChatId(payload),
    });
  },
  updateGroup(chatId = undefined, payload = {}) {
    const resolvedChatId = resolveChatId(chatId);
    const encodedChatId = encodeURIComponent(String(resolvedChatId));
    return apiRequest(`/api/groups/${encodedChatId}`, {
      method: "PATCH",
      body: payload,
    });
  },
  getDefaultGroupSettings() {
    return apiRequest("/api/groups/settings/defaults", { method: "GET" });
  },
  getGroupSettings(chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    const encodedChatId = encodeURIComponent(String(resolvedChatId));
    return apiRequest(`/api/groups/${encodedChatId}/settings`, { method: "GET" });
  },
  updateGroupSettings(chatId = undefined, payload = {}) {
    const resolvedChatId = resolveChatId(chatId);
    const encodedChatId = encodeURIComponent(String(resolvedChatId));
    return apiRequest(`/api/groups/${encodedChatId}/settings`, {
      method: "PATCH",
      body: payload && typeof payload === "object" ? payload : {},
    });
  },

  // Venues
  listVenues(chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    const options =
      resolvedChatId !== null && resolvedChatId !== undefined
        ? { query: { chat_id: resolvedChatId } }
        : undefined;
    return apiRequest("/api/groups/venues", options);
  },
  createVenue(payload = {}) {
    return apiRequest("/api/groups/venues", {
      method: "POST",
      body: withResolvedChatId(payload),
    });
  },
  updateVenue(venueId, payload = {}) {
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

  // Activities
  listActivities(chatId = undefined) {
    const resolvedChatId = resolveChatId(chatId);
    const options =
      resolvedChatId !== null && resolvedChatId !== undefined
        ? { query: { chat_id: resolvedChatId } }
        : undefined;
    return apiRequest("/api/groups/activities", options);
  },
  createActivity(payload = {}) {
    return apiRequest("/api/groups/activities", {
      method: "POST",
      body: withResolvedChatId(payload),
    });
  },
  updateActivity(activityId, payload = {}) {
    const normalizedId = normalizeId(activityId);
    const encodedId = encodeURIComponent(String(normalizedId));
    const body = withResolvedChatId(payload);
    return requestWith405Fallback([
      {
        path: `/api/groups/activities/${encodedId}`,
        options: { method: "PATCH", body },
      },
      {
        path: `/api/activities/${encodedId}`,
        options: { method: "PATCH", body },
      },
    ]);
  },
  deleteActivity(activityId, chatId = undefined) {
    const normalizedId = normalizeId(activityId);
    const resolvedChatId = resolveChatId(chatId);
    const encodedId = encodeURIComponent(String(normalizedId));
    const query = resolvedChatId !== null ? { chat_id: resolvedChatId } : undefined;
    const groupActivityPath =
      resolvedChatId !== null
        ? `/api/groups/${encodeURIComponent(String(resolvedChatId))}/activities/${encodedId}`
        : null;

    return requestWith405Fallback([
      {
        path: `/api/groups/activities/${encodedId}`,
        options: { method: "DELETE", query },
      },
      ...(groupActivityPath
        ? [{ path: groupActivityPath, options: { method: "DELETE" } }]
        : []),
      {
        path: `/api/activities/${encodedId}`,
        options: { method: "DELETE", query },
      },
      {
        path: `/api/groups/activities/${encodedId}`,
        options: {
          method: "PATCH",
          query,
          body: withResolvedChatId({ is_active: false, archived: true }, resolvedChatId),
        },
      },
    ]);
  },
};

if (typeof window !== "undefined") {
  window.VbApi = window.VbApi || {};
  window.VbApi.groups = groupsApi;
  window.groupsApi = groupsApi;
}