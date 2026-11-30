const hostname = typeof window !== 'undefined' && window.location ? window.location.hostname : '';
const isLocalHost =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]';

const overrideApiBaseUrl =
    typeof window !== 'undefined' && typeof window.__API_BASE_URL__ === 'string' && window.__API_BASE_URL__.trim()
        ? window.__API_BASE_URL__.trim().replace(/\/+$/, '')
        : null;

export const CONFIG = Object.freeze({
    BOT_USERNAME: 'squad_game_signups_bot',
    DEFAULT_PLAYER_LIMIT: 18,
    STORAGE_KEYS: Object.freeze({
        GROUP_ID: 'squad_selected_group_id',
        ACTIVE_CHAT_ID: 'activeChatId',
        MATCH_OVERRIDES: 'match_lineup_overrides_v1',
        TEAM_SIDES: 'match_team_sides_v1'
    }),
    PREFIXES: Object.freeze({
        GAME: 'game_',
        RECEIPT: 'receipt_'
    }),
    TIMEOUT_MS: 20000,
    MAX_ERROR_TEXT_LENGTH: 300,
    API_BASE_URL: overrideApiBaseUrl || (isLocalHost ? 'http://localhost:10000' : 'https://volleyballrender.onrender.com')
});