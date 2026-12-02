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
  return encodeURIComponent(str);
}

function formatErrorDetail(detail, status) {
  if (!detail) return `HTTP ${status}`;
  if (typeof detail === "string") return detail;
  try {
    return JSON.stringify(detail);
  } catch {
    return `HTTP ${status}`;
  }
}

export async function apiRequest(path, { method = "GET", query = null, body = null, headers = {} } = {}) {
  const { user } = store.getState();
  const initData = window.Telegram?.WebApp?.initData || "";
  const normalizedMethod = String(method || "GET").toUpperCase();

  const userId = Number(user?.id);
  const hasValidUserId = Number.isInteger(userId) && userId > 0;

  const safeUsername = toSafeHeaderValue(user?.username);
  const safeFirstName = toSafeHeaderValue(user?.first_name);
  const safeInitData = toSafeHeaderValue(initData);

  const hasBody = body !== null && normalizedMethod !== "GET";

  const reqHeaders = {
    Accept: "application/json",
    ...(hasBody ? { "Content-Type": "application/json" } : {}),
    ...(hasValidUserId ? { "X-User-Id": String(userId) } : {}),
    ...(safeUsername ? { "X-Username": safeUsername } : {}),
    ...(safeFirstName ? { "X-First-Name": safeFirstName } : {}),
    ...(safeInitData ? { "X-Telegram-Init-Data": safeInitData } : {}),
    ...headers,
  };

  const finalUrl = buildUrl(path, query);
  const dedupeKey =
    normalizedMethod === "GET" && !hasBody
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
        body: hasBody ? JSON.stringify(body) : undefined,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(formatErrorDetail(data?.detail, res.status));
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