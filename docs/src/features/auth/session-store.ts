import { authenticateTelegram } from './auth.api';

const TOKEN_KEY = 'squad_session_token';
const COMMUNITY_ID_KEY = 'squad_active_community_id';

let memoryToken: string | null = null;
let memoryCommunityId: string | null = null;
let inflightTokenPromise: Promise<string | null> | null = null;

function normalizeNonEmpty(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readStorage(key: string): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return normalizeNonEmpty(window.sessionStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (value) {
      window.sessionStorage.setItem(key, value);
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Откат на in-memory кэш при недоступном sessionStorage
  }
}

function resolveTelegramInitData(explicitInitData?: string | null): string | null {
  const fromArg = normalizeNonEmpty(explicitInitData);
  if (fromArg) {
    return fromArg;
  }
  if (typeof window === 'undefined') {
    return null;
  }
  const fromWebApp = normalizeNonEmpty(
    (window as unknown as { Telegram?: { WebApp?: { initData?: string } } })?.Telegram
      ?.WebApp?.initData,
  );
  if (fromWebApp) {
    return fromWebApp;
  }
  try {
    return normalizeNonEmpty(window.sessionStorage.getItem('tg_init_data'));
  } catch {
    return null;
  }
}

export function getSessionToken(): string | null {
  const cached = normalizeNonEmpty(memoryToken);
  if (cached) {
    memoryToken = cached;
    return cached;
  }

  const saved = readStorage(TOKEN_KEY);
  if (saved) {
    memoryToken = saved;
    return saved;
  }

  return null;
}

export function setSessionToken(token: string | null): void {
  const normalized = normalizeNonEmpty(token);
  memoryToken = normalized;
  writeStorage(TOKEN_KEY, normalized);
}

export function clearSessionToken(): void {
  setSessionToken(null);
}

/**
 * Возвращает текущий токен сессии или однократно обменивает Telegram initData
 * на access_token через POST /api/auth/telegram и сохраняет его в хранилище.
 */
export async function ensureSessionToken(
  explicitToken?: string | null,
  explicitInitData?: string | null,
): Promise<string | null> {
  const direct = normalizeNonEmpty(explicitToken);
  if (direct) {
    setSessionToken(direct);
    return direct;
  }

  const existing = getSessionToken();
  if (existing) {
    return existing;
  }

  const initData = resolveTelegramInitData(explicitInitData);
  if (!initData) {
    return null;
  }

  if (!inflightTokenPromise) {
    inflightTokenPromise = authenticateTelegram(initData)
      .then((session) => {
        const token = normalizeNonEmpty(session?.access_token);
        if (token) {
          setSessionToken(token);
        }
        return token;
      })
      .catch(() => null)
      .finally(() => {
        inflightTokenPromise = null;
      });
  }

  return inflightTokenPromise;
}

export function getSelectedCommunityId(): string | null {
  const cached = normalizeNonEmpty(memoryCommunityId);
  if (cached) {
    memoryCommunityId = cached;
    return cached;
  }

  const saved = readStorage(COMMUNITY_ID_KEY);
  if (saved) {
    memoryCommunityId = saved;
    return saved;
  }

  return null;
}

export function setSelectedCommunityId(communityId: string | null): void {
  const normalized = normalizeNonEmpty(communityId);
  memoryCommunityId = normalized;
  writeStorage(COMMUNITY_ID_KEY, normalized);
}

export function clearSelectedCommunityId(): void {
  setSelectedCommunityId(null);
}

export function clearSessionState(): void {
  clearSessionToken();
  clearSelectedCommunityId();
}
