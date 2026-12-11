import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'bootstrap/dist/css/bootstrap.min.css';
import { AppProviders } from './app/providers';
import { AppRouter } from './app/router';

type TelegramWebAppLike = {
  ready?: () => void;
  expand?: () => void;
  initData?: string;
  initDataUnsafe?: {
    start_param?: string;
  };
};

function getTelegramWebApp(): TelegramWebAppLike | undefined {
  return (
    window as unknown as {
      Telegram?: { WebApp?: TelegramWebAppLike };
    }
  )?.Telegram?.WebApp;
}

function extractDirectSignupGameId(tgWebApp?: TelegramWebAppLike): string | null {
  const tgStartParam = tgWebApp?.initDataUnsafe?.start_param;

  const searchParams = new URLSearchParams(window.location.search);
  const queryStartParam =
    searchParams.get('startapp') || searchParams.get('tgWebAppStartParam') || '';

  const raw = decodeURIComponent((tgStartParam || queryStartParam || '').trim());
  if (!raw) {
    return null;
  }

  for (const prefix of ['signup_', 'game_']) {
    if (raw.startsWith(prefix)) {
      const gameId = raw.slice(prefix.length).trim();
      if (gameId) {
        return gameId;
      }
    }
  }

  return null;
}

const tgWebApp = getTelegramWebApp();
tgWebApp?.ready?.();
tgWebApp?.expand?.();

const initData = tgWebApp?.initData?.trim();
if (initData) {
  window.sessionStorage.setItem('tg_init_data', initData);
}

const directSignupGameId = extractDirectSignupGameId(tgWebApp);
if (directSignupGameId) {
  window.sessionStorage.setItem('direct_signup_game_id', directSignupGameId);
  const targetHash = `#/signup/${encodeURIComponent(directSignupGameId)}`;
  if (window.location.hash !== targetHash) {
    window.history.replaceState(null, '', targetHash);
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProviders>
      <AppRouter />
    </AppProviders>
  </StrictMode>,
);
