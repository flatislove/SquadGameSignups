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

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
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

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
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
  } catch {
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
      const parsed = (await response.json()) as Partial<ProblemDetails> & {
        message?: string;
      };
      problem = {
        title: parsed.title ?? problem.title,
        status: parsed.status ?? response.status,
        detail: parsed.detail ?? parsed.message,
      };
    } catch {
    }
    throw problem;
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}