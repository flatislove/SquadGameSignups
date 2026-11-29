const tg = window.Telegram?.WebApp ?? null;

const GAME_PREFIX = 'game_';
const RECEIPT_PREFIX = 'receipt_';

if (tg) {
    try {
        tg.ready?.();
        tg.expand?.();
    } catch (_) {
        // Ignore Telegram WebApp environment errors outside client
    }
}

export function getStartParam() {
    const value = tg?.initDataUnsafe?.start_param;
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

export { tg };