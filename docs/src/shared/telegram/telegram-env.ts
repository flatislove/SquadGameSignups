import { retrieveRawInitData } from '@telegram-apps/sdk-react';

export interface TelegramWebAppUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
  photo_url?: string;
}

interface TelegramWebAppLike {
  initData?: string;
  initDataUnsafe?: {
    user?: TelegramWebAppUser;
    start_param?: string;
  };
  ready?: () => void;
  expand?: () => void;
}

function getWebAppInstance(): TelegramWebAppLike | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  return (
    window as unknown as {
      Telegram?: { WebApp?: TelegramWebAppLike };
    }
  ).Telegram?.WebApp;
}

export function isTelegramMiniAppEnvironment(): boolean {
  return getTelegramInitData() !== null;
}

export function getTelegramInitData(): string | null {
  try {
    const raw = retrieveRawInitData();
    if (typeof raw === 'string' && raw.trim().length > 0) {
      return raw.trim();
    }
  } catch {
    // Запуск вне среды Telegram Mini App или SDK ещё не инициализирован
  }

  const tgWebApp = getWebAppInstance();
  try {
    tgWebApp?.ready?.();
  } catch {
    // Игнорируем ошибку вызова ready() в неподдерживаемом окружении
  }

  if (typeof tgWebApp?.initData === 'string' && tgWebApp.initData.trim().length > 0) {
    return tgWebApp.initData.trim();
  }

  return null;
}

export function getTelegramStartParam(): string | null {
  const tgWebApp = getWebAppInstance();
  const unsafeParam = tgWebApp?.initDataUnsafe?.start_param;
  if (typeof unsafeParam === 'string' && unsafeParam.trim().length > 0) {
    return unsafeParam.trim();
  }

  const initData = getTelegramInitData();
  if (!initData) {
    return null;
  }

  const params = new URLSearchParams(initData);
  const startParam = params.get('start_param');
  return startParam && startParam.trim().length > 0 ? startParam.trim() : null;
}

export function getTelegramUnsafeUser(): TelegramWebAppUser | null {
  const tgWebApp = getWebAppInstance();
  const user = tgWebApp?.initDataUnsafe?.user;
  if (user && typeof user.id === 'number' && user.id > 0) {
    return user;
  }
  return null;
}
