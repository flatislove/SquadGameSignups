import { CONFIG } from './config.js';

const webApp = typeof window !== 'undefined' ? window.Telegram?.WebApp ?? null : null;

const GAME_PREFIX = CONFIG?.PREFIXES?.GAME || 'game_';
const RECEIPT_PREFIX = CONFIG?.PREFIXES?.RECEIPT || 'receipt_';

if (webApp) {
    try {
        webApp.ready?.();
        webApp.expand?.();
    } catch (_) {
        // Ignore Telegram WebApp environment errors outside client
    }
}

export function getStartParam() {
    const value = webApp?.initDataUnsafe?.start_param;
    return typeof value === 'string' ? value.trim() : '';
}

function parsePrefixedStartParam(prefix) {
    const startParam = getStartParam();
    if (!startParam.startsWith(prefix)) {
        return null;
    }
    return startParam.slice(prefix.length).trim() || null;
}

export function getStartGameId() {
    return parsePrefixedStartParam(GAME_PREFIX);
}

export function getStartReceiptId() {
    return parsePrefixedStartParam(RECEIPT_PREFIX);
}

export const tg = webApp;