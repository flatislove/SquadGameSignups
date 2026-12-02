import { store } from "../../app/store.js";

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

export async function apiRequest(path, { method = "GET", query = null, body = null, headers = {} } = {}) {
  const { user } = store.getState();
  const initData = window.Telegram?.WebApp?.initData || "";

  const reqHeaders = {
    Accept: "application/json",
    ...(body !== null ? { "Content-Type": "application/json" } : {}),
    ...(user?.id ? { "X-User-Id": String(user.id) } : {}),
    ...(initData ? { "X-Telegram-Init-Data": initData } : {}),
    ...headers,
  };

  const res = await fetch(buildUrl(path, query), {
    method,
    headers: reqHeaders,
    body: body !== null ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.detail || `HTTP ${res.status}`);
  }
  return data;
}