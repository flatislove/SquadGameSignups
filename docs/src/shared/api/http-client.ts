export interface ProblemDetails {
  title: string;
  status: number;
  detail?: string;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string | null;
  initData?: string | null;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

const DEFAULT_API_BASE_URL = 'https://volleyballrender.onrender.com';

function normalizeUrlScheme(value: string): string {
  return value.trim().replace(/^(https?)\/\//i, '$1://');
}

function resolveApiBaseUrl(rawBase: unknown): string {
  const normalized = normalizeUrlScheme(
    typeof rawBase === 'string' && rawBase.trim().length > 0
      ? rawBase
      : DEFAULT_API_BASE_URL,
  );

  const originMatches = [...normalized.matchAll(/https?:\/\/[^/\s?#]+/gi)];
  if (originMatches.length > 0) {
    return originMatches[originMatches.length - 1][0].replace(/\/+$/, '');
  }

  return normalized.replace(/\/+$/, '');
}

function buildRequestUrl(baseUrl: string, rawPath: string): string {
  const normalizedPath = normalizeUrlScheme(rawPath);
  if (/^https?:\/\//i.test(normalizedPath)) {
    return normalizedPath;
  }
  const cleanPath = normalizedPath.replace(/^\/+/, '');
  return `${baseUrl}/${cleanPath}`;
}

const API_BASE_URL = resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL);

export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

async function parseJsonSafe<T>(response: Response): Promise<T | undefined> {
  const rawText = await response.text();
  if (!rawText.trim()) {
    return undefined;
  }
  return JSON.parse(rawText) as T;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const { method = 'GET', body, token, initData, idempotencyKey, signal } = options;
  const headers = new Headers();

  if (body !== undefined && !(body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (initData) {
    headers.set('X-Telegram-Init-Data', initData);
  }
  if (method !== 'GET' && idempotencyKey) {
    headers.set('Idempotency-Key', idempotencyKey);
  }

  const url = buildRequestUrl(API_BASE_URL, path);

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body:
        body === undefined
          ? undefined
          : body instanceof FormData
            ? body
            : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw {
      title: 'Ошибка сети',
      status: 0,
      detail: 'Не удалось связаться с сервером. Проверьте подключение.',
    } satisfies ProblemDetails;
  }

  if (!response.ok) {
    let problem: ProblemDetails = {
      title: 'Ошибка запроса',
      status: response.status,
    };
    try {
      const parsed = await parseJsonSafe<
        Partial<ProblemDetails> & { message?: string }
      >(response);
      if (parsed) {
        problem = {
          title: parsed.title ?? problem.title,
          status: parsed.status ?? response.status,
          detail: parsed.detail ?? parsed.message,
        };
      }
    } catch {
    }
    throw problem;
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const data = await parseJsonSafe<T>(response);
  return data as T;
}
