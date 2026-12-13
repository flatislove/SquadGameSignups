export interface ProblemDetails {
  title: string;
  status: number;
  detail?: string;
  code?: string;
  details?: unknown;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string | null;
  initData?: string | null;
  idempotencyKey?: string;
  apiBaseUrl?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

interface FastApiValidationItem {
  loc?: unknown;
  msg?: unknown;
  type?: unknown;
}

interface BackendErrorEnvelope {
  error?: {
    code?: unknown;
    message?: unknown;
    details?: unknown;
  };
  title?: unknown;
  status?: unknown;
  detail?: unknown;
  message?: unknown;
}

const DEFAULT_API_BASE_URL = 'https://volleyballrender.onrender.com';
const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;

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

  const cleanPath = normalizedPath.startsWith('/')
    ? normalizedPath
    : `/${normalizedPath}`;

  const baseHasApi = /\/api$/i.test(baseUrl);
  const pathHasApi = /^\/api(\/|$)/i.test(cleanPath);

  if (baseHasApi && pathHasApi) {
    const rest = cleanPath.slice(4);
    return `${baseUrl}${rest || '/'}`;
  }

  if (!baseHasApi && !pathHasApi) {
    return `${baseUrl}/api${cleanPath}`;
  }

  return `${baseUrl}${cleanPath}`;
}

function resolveFallbackInitData(explicitInitData?: string | null): string | undefined {
  if (typeof explicitInitData === 'string' && explicitInitData.trim()) {
    return explicitInitData.trim();
  }
  if (typeof window !== 'undefined') {
    const tgInitData = (
      window as unknown as { Telegram?: { WebApp?: { initData?: string } } }
    )?.Telegram?.WebApp?.initData?.trim();
    if (tgInitData) {
      return tgInitData;
    }
    try {
      const stored = window.sessionStorage?.getItem('tg_init_data')?.trim();
      if (stored) {
        return stored;
      }
    } catch {
      // Игнорируем недоступность sessionStorage
    }
  }
  return undefined;
}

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
  try {
    return JSON.parse(rawText) as T;
  } catch {
    return undefined;
  }
}

function formatFastApiDetailArray(detail: unknown): string | undefined {
  if (!Array.isArray(detail) || detail.length === 0) {
    return undefined;
  }
  const parts = detail
    .map((entry) => {
      if (typeof entry === 'string') return entry.trim();
      if (entry && typeof entry === 'object') {
        const item = entry as FastApiValidationItem;
        const msg = typeof item.msg === 'string' ? item.msg.trim() : '';
        const loc = Array.isArray(item.loc)
          ? item.loc.map((part) => String(part)).join('.')
          : '';
        return loc && msg ? `${loc}: ${msg}` : msg;
      }
      return '';
    })
    .filter(Boolean);

  return parts.length > 0 ? parts.join('; ') : undefined;
}

function parseErrorResponse(
  parsed: BackendErrorEnvelope | undefined,
  statusCode: number,
): ProblemDetails {
  const nestedError =
    parsed && typeof parsed.error === 'object' && parsed.error !== null
      ? parsed.error
      : undefined;

  const code =
    typeof nestedError?.code === 'string' && nestedError.code.trim()
      ? nestedError.code.trim()
      : undefined;

  const title =
    typeof parsed?.title === 'string' && parsed.title.trim()
      ? parsed.title.trim()
      : code ?? 'Ошибка запроса';

  const detail =
    typeof nestedError?.message === 'string' && nestedError.message.trim()
      ? nestedError.message.trim()
      : typeof parsed?.detail === 'string' && parsed.detail.trim()
        ? parsed.detail.trim()
        : formatFastApiDetailArray(parsed?.detail) ??
          (typeof parsed?.message === 'string' && parsed.message.trim()
            ? parsed.message.trim()
            : undefined);

  const parsedStatus =
    typeof parsed?.status === 'number' && Number.isFinite(parsed.status)
      ? parsed.status
      : statusCode;

  return {
    title,
    status: parsedStatus,
    detail,
    code,
    details:
      nestedError?.details ??
      (Array.isArray(parsed?.detail) ? parsed.detail : undefined),
  };
}

function createCombinedSignal(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void; timedOut: () => boolean } {
  const controller = new AbortController();
  let isTimeout = false;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timerId =
    timeoutMs > 0
      ? setTimeout(() => {
          isTimeout = true;
          controller.abort(new DOMException('Request timeout', 'TimeoutError'));
        }, timeoutMs)
      : undefined;

  const cleanup = () => {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  };

  return {
    signal: controller.signal,
    cleanup,
    timedOut: () => isTimeout,
  };
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const {
    method = 'GET',
    body,
    token,
    initData,
    idempotencyKey,
    apiBaseUrl,
    signal,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  } = options;

  const headers = new Headers();
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  if (body !== undefined && !isFormData) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && token.trim()) {
    headers.set('Authorization', `Bearer ${token.trim()}`);
  }
  const effectiveInitData = resolveFallbackInitData(initData);
  if (effectiveInitData) {
    headers.set('X-Telegram-Init-Data', effectiveInitData);
  }
  if (method !== 'GET' && idempotencyKey && idempotencyKey.trim()) {
    headers.set('Idempotency-Key', idempotencyKey.trim());
  }

  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_API_BASE_URL
      : undefined;

  const effectiveBaseUrl =
    typeof apiBaseUrl === 'string' && apiBaseUrl.trim().length > 0
      ? resolveApiBaseUrl(apiBaseUrl)
      : resolveApiBaseUrl(envBase);

  const url = buildRequestUrl(effectiveBaseUrl, path);
  const { signal: effectiveSignal, cleanup, timedOut } = createCombinedSignal(
    signal,
    timeoutMs,
  );

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body:
        body === undefined
          ? undefined
          : isFormData
            ? body
            : JSON.stringify(body),
      signal: effectiveSignal,
    });
  } catch (error) {
    cleanup();
    if (timedOut()) {
      throw {
        title: 'Превышено время ожидания',
        status: 408,
        detail: 'Сервер не ответил вовремя. Попробуйте ещё раз.',
      } satisfies ProblemDetails;
    }
    if (isAbortError(error)) {
      throw error;
    }
    throw {
      title: 'Ошибка сети',
      status: 0,
      detail: 'Не удалось связаться с сервером. Проверьте подключение.',
    } satisfies ProblemDetails;
  }

  cleanup();

  if (!response.ok) {
    const parsed = await parseJsonSafe<BackendErrorEnvelope>(response);
    throw parseErrorResponse(parsed, response.status);
  }

  if (response.status === 204 || response.status === 205) {
    return undefined as T;
  }

  const data = await parseJsonSafe<T>(response);
  return data as T;
}
