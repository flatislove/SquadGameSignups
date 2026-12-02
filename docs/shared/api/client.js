import { store } from "../../app/store.js";

const inflightGetRequests = new Map();

function buildUrl(path, query) {
  const { apiBaseUrl } = store.getState();
  const base = (apiBaseUrl || "").replace(/\/+$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`${base}${cleanPath}`, window.location.origin);

  if (query) {
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") {
        url.searchParams.set(k, String(v));
      }
    });
  }
  return base ? url.toString() : `${url.pathname}${url.search}`;
}

function toSafeHeaderValue(value) {
  if (value === undefined || value === null) return "";
  const str = String(value).trim();
  if (!str) return "";
  // Заголовки Fetch допускают только байты <= 255; кириллицу безопасно кодируем
  return encodeURIComponent(str);
}

export async function apiRequest(path, { method = "GET", query = null, body = null, headers = {} } = {}) {
  const { user } = store.getState();
  const initData = window.Telegram?.WebApp?.initData || "";
  const normalizedMethod = String(method || "GET").toUpperCase();

  const userId = Number(user?.id);
  const hasValidUserId = Number.isInteger(userId) && userId > 0;

  const safeUsername = toSafeHeaderValue(user?.username);
  const safeFirstName = toSafeHeaderValue(user?.first_name);

  const reqHeaders = {
    Accept: "application/json",
    ...(body !== null ? { "Content-Type": "application/json" } : {}),
    ...(hasValidUserId ? { "X-User-Id": String(userId) } : {}),
    ...(safeUsername ? { "X-Username": safeUsername } : {}),
    ...(safeFirstName ? { "X-First-Name": safeFirstName } : {}),
    ...(initData ? { "X-Telegram-Init-Data": initData } : {}),
    ...headers,
  };

  const finalUrl = buildUrl(path, query);
  const dedupeKey =
    normalizedMethod === "GET" && body === null
      ? `${normalizedMethod}:${finalUrl}:${reqHeaders["X-User-Id"] || ""}`
      : null;

  if (dedupeKey && inflightGetRequests.has(dedupeKey)) {
    return inflightGetRequests.get(dedupeKey);
  }

  const requestPromise = (async () => {
    try {
      const res = await fetch(finalUrl, {
        method: normalizedMethod,
        headers: reqHeaders,
        body: body !== null ? JSON.stringify(body) : undefined,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.detail || `HTTP ${res.status}`);
      }
      return data;
    } finally {
      if (dedupeKey) {
        inflightGetRequests.delete(dedupeKey);
      }
    }
  })();

  if (dedupeKey) {
    inflightGetRequests.set(dedupeKey, requestPromise);
  }

  return requestPromise;
}