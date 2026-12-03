import { store } from "../../app/store.js";

const inflightGetRequests = new Map();

function resolveStateField(key) {
  const alpineApp =
    typeof window !== "undefined" ? window.Alpine?.store?.("app") : undefined;
  if (
    alpineApp &&
    alpineApp[key] !== undefined &&
    alpineApp[key] !== null &&
    alpineApp[key] !== ""
  ) {
    return alpineApp[key];
  }
  return store?.getState?.()?.[key];
}

function buildUrl(path, query) {
  const apiBaseUrl = resolveStateField("apiBaseUrl");
  const base = String(apiBaseUrl || "").trim().replace(/\/+$/, "");
  const rawPath = String(path || "");
  const cleanPath = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "http://localhost";
  const url = new URL(`${base}${cleanPath}`, origin);

  if (query && typeof query === "object") {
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

function parsePositiveUserId(user) {
  const raw = user?.id ?? user?.telegram_id ?? user?.telegramId;
  if (raw === undefined || raw === null || raw === "") return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function formatErrorDetail(data, status, allowHeader = "") {
  const numericStatus = Number(status);
  const fallback =
    Number.isFinite(numericStatus) && numericStatus > 0
      ? `HTTP ${numericStatus}`
      : "Ошибка запроса";

  const detail = data?.detail ?? data?.error ?? data?.message;
  let message = fallback;

  if (typeof detail === "string") {
    const trimmed = detail.trim();
    if (trimmed) message = trimmed;
  } else if (Array.isArray(detail) && detail.length > 0) {
    const parts = detail
      .map((item) => (typeof item === "string" ? item : item?.msg))
      .filter((msg) => typeof msg === "string" && msg.trim());
    if (parts.length > 0) {
      message = parts.join("; ");
    } else {
      try {
        message = JSON.stringify(detail);
      } catch {
        message = fallback;
      }
    }
  } else if (detail && typeof detail === "object") {
    try {
      message = JSON.stringify(detail);
    } catch {
      message = fallback;
    }
  }

  const allow = String(allowHeader || "").trim();
  if (numericStatus === 405 && allow) {
    return `${message} (Allow: ${allow})`;
  }

  return message;
}

function serializeBody(body) {
  if (body === undefined || body === null) {
    return { serialized: undefined, isJson: false };
  }
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    return { serialized: body, isJson: false };
  }
  if (typeof body === "string") {
    return { serialized: body, isJson: false };
  }
  return { serialized: JSON.stringify(body), isJson: true };
}

export async function apiRequest(
  path,
  { method = "GET", query = null, body = null, headers = {} } = {}
) {
  const user = resolveStateField("user");
  const initData =
    typeof window !== "undefined" ? window.Telegram?.WebApp?.initData || "" : "";
  const normalizedMethod = String(method || "GET").toUpperCase();

  const validUserId = parsePositiveUserId(user);
  const safeUsername = toSafeHeaderValue(user?.username);
  const safeFirstName = toSafeHeaderValue(user?.first_name);
  const safeInitData = toSafeHeaderValue(initData);

  const canHaveBody =
    body !== null &&
    body !== undefined &&
    normalizedMethod !== "GET" &&
    normalizedMethod !== "HEAD";
  const { serialized, isJson } = canHaveBody
    ? serializeBody(body)
    : { serialized: undefined, isJson: false };

  const reqHeaders = {
    Accept: "application/json",
    ...(isJson ? { "Content-Type": "application/json" } : {}),
    ...(validUserId !== null ? { "X-User-Id": String(validUserId) } : {}),
    ...(safeUsername ? { "X-Username": safeUsername } : {}),
    ...(safeFirstName ? { "X-First-Name": safeFirstName } : {}),
    ...(safeInitData ? { "X-Telegram-Init-Data": safeInitData } : {}),
    ...headers,
  };

  const finalUrl = buildUrl(path, query);
  const dedupeKey =
    normalizedMethod === "GET" && !canHaveBody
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
        body: serialized,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const allowHeader = res.headers?.get?.("Allow") || "";
        throw new Error(formatErrorDetail(data, res.status, allowHeader));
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

if (typeof window !== "undefined") {
  window.VbApi = window.VbApi || {};
  window.VbApi.client = apiRequest;
  window.apiRequest = apiRequest;
}