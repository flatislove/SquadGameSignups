import { retrieveRawInitData } from '@telegram-apps/sdk-react';

export function getTelegramInitData(): string | null {
  try {
    const raw = retrieveRawInitData();
    if (raw && raw.trim().length > 0) {
      return raw;
    }
  } catch {
    // запуск вне среды Telegram Mini App
  }

  const tgWebApp = (
    window as unknown as {
      Telegram?: { WebApp?: { initData?: string; ready?: () => void } };
    }
  ).Telegram?.WebApp;

  tgWebApp?.ready?.();

  if (tgWebApp?.initData && tgWebApp.initData.trim().length > 0) {
    return tgWebApp.initData;
  }

  return null;
}