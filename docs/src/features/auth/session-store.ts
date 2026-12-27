import { authenticateTelegram } from './auth.api';

const TOKEN_KEY = 'squad_session_token';
const COMMUNITY_ID_KEY = 'squad_active_community_id';
const INIT_DATA_KEY = 'tg_init_data';
const TG_USER_ID_KEY = 'squad_tg_user_id';
const CHAT_ID_KEY = 'squad_active_chat_id';

let memoryToken: string | null = null;
let memoryCommunityId: string | null = null;
let memoryTgUserId: number | null = null;
let memoryChatId: number | null = null;
let inflightTokenPromise: Promise<string | null> | null = null;

function normalizeNonEmpty(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parsePositiveInt(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      return null;
    }
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function parseSignedInt(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value !== 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      return null;
    }
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed !== 0 ? parsed : null;
  }
  return null;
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

function readQueryParam(name: string): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const searchParams = new URLSearchParams(window.location.search);
    const direct = normalizeNonEmpty(searchParams.get(name));
    if (direct) {
      return direct;
    }
    const hash = window.location.hash || '';
    const queryIndex = hash.indexOf('?');
    if (queryIndex >= 0) {
      const hashParams = new URLSearchParams(hash.slice(queryIndex + 1));
      return normalizeNonEmpty(hashParams.get(name));
    }
    return null;
  } catch {
    return null;
  }
}

function extractTgUserIdFromInitData(initData: string | null): number | null {
  if (!initData) {
    return null;
  }
  try {
    const params = new URLSearchParams(initData);
    const rawUser = params.get('user');
    if (!rawUser) {
      return null;
    }
    const parsed = JSON.parse(rawUser) as { id?: unknown };
    return parsePositiveInt(parsed?.id);
  } catch {
    return null;
  }
}

function reconcileUserIdentity(nextTgUserId: number | null): void {
  if (nextTgUserId === null) {
    return;
  }
  const previousTgUserId =
    parsePositiveInt(memoryTgUserId) ?? parsePositiveInt(readStorage(TG_USER_ID_KEY));
  if (previousTgUserId !== null && previousTgUserId !== nextTgUserId) {
    memoryToken = null;
    memoryCommunityId = null;
    writeStorage(TOKEN_KEY, null);
    writeStorage(COMMUNITY_ID_KEY, null);
  }
}

function resolveTelegramInitData(explicitInitData?: string | null): string | null {
  const fromArg = normalizeNonEmpty(explicitInitData);
  if (fromArg) {
    const argUserId = extractTgUserIdFromInitData(fromArg);
    reconcileUserIdentity(argUserId);
    writeStorage(INIT_DATA_KEY, fromArg);
    if (argUserId !== null) {
      setTelegramUserId(argUserId);
    }
    return fromArg;
  }
  if (typeof window === 'undefined') {
    return null;
  }
  const fromWebApp = normalizeNonEmpty(
    (window as unknown as { Telegram?: { WebApp?: { initData?: string } } })
      ?.Telegram?.WebApp?.initData,
  );
  if (fromWebApp) {
    const webAppUserId = extractTgUserIdFromInitData(fromWebApp);
    reconcileUserIdentity(webAppUserId);
    writeStorage(INIT_DATA_KEY, fromWebApp);
    if (webAppUserId !== null) {
      setTelegramUserId(webAppUserId);
    }
    return fromWebApp;
  }
  return readStorage(INIT_DATA_KEY);
}

export function getTelegramUserId(): number | null {
  const cached = parsePositiveInt(memoryTgUserId);
  if (cached !== null) {
    return cached;
  }

  if (typeof window !== 'undefined') {
    const webAppUserId = parsePositiveInt(
      (
        window as unknown as {
          Telegram?: { WebApp?: { initDataUnsafe?: { user?: { id?: unknown } } } };
        }
      )?.Telegram?.WebApp?.initDataUnsafe?.user?.id,
    );
    if (webAppUserId !== null) {
      reconcileUserIdentity(webAppUserId);
      setTelegramUserId(webAppUserId);
      return webAppUserId;
    }

    const fromInitData = extractTgUserIdFromInitData(resolveTelegramInitData());
    if (fromInitData !== null) {
      return fromInitData;
    }

    const saved = parsePositiveInt(readStorage(TG_USER_ID_KEY));
    if (saved !== null) {
      memoryTgUserId = saved;
      return saved;
    }

    const fromQuery = parsePositiveInt(readQueryParam('tg_user_id'));
    if (fromQuery !== null) {
      memoryTgUserId = fromQuery;
      return fromQuery;
    }

    return null;
  }

  const saved = parsePositiveInt(readStorage(TG_USER_ID_KEY));
  if (saved !== null) {
    memoryTgUserId = saved;
    return saved;
  }

  return null;
}

export function setTelegramUserId(tgUserId: number | string | null): void {
  const normalized = parsePositiveInt(tgUserId);
  reconcileUserIdentity(normalized);
  memoryTgUserId = normalized;
  writeStorage(TG_USER_ID_KEY, normalized !== null ? String(normalized) : null);
}

export function getActiveChatId(): number | null {
  const cached = parseSignedInt(memoryChatId);
  if (cached !== null) {
    return cached;
  }

  if (typeof window !== 'undefined') {
    const fromQuery = parseSignedInt(readQueryParam('chat_id'));
    if (fromQuery !== null) {
      setActiveChatId(fromQuery);
      return fromQuery;
    }
  }

  const saved = parseSignedInt(readStorage(CHAT_ID_KEY));
  if (saved !== null) {
    memoryChatId = saved;
    return saved;
  }

  return null;
}

export function setActiveChatId(chatId: number | string | null): void {
  const normalized = parseSignedInt(chatId);
  memoryChatId = normalized;
  writeStorage(CHAT_ID_KEY, normalized !== null ? String(normalized) : null);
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

  const initData = resolveTelegramInitData(explicitInitData);
  const existing = getSessionToken();
  if (existing) {
    getTelegramUserId();
    return existing;
  }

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
        const resolvedTgId =
          parsePositiveInt(
            (
              session as {
                tg_user_id?: unknown;
                telegram_id?: unknown;
                user?: { telegram_id?: unknown; id?: unknown };
              }
            )?.tg_user_id,
          ) ??
          parsePositiveInt((session as { telegram_id?: unknown })?.telegram_id) ??
          parsePositiveInt(
            (session as { user?: { telegram_id?: unknown; id?: unknown } })?.user
              ?.telegram_id,
          ) ??
          extractTgUserIdFromInitData(initData);
        if (resolvedTgId !== null) {
          setTelegramUserId(resolvedTgId);
        }
        return token;
      })
      .catch((error: unknown) => {
        console.warn('[auth] Telegram authentication failed:', error);
        return null;
      })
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
  setTelegramUserId(null);
  setActiveChatId(null);
  writeStorage(INIT_DATA_KEY, null);
}
