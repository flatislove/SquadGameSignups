export const CONFIG = {
    BOT_USERNAME: 'squad_game_signups_bot',
    DEFAULT_PLAYER_LIMIT: 18,
    STORAGE_KEYS: {
        GROUP_ID: 'squad_selected_group_id',
        ACTIVE_CHAT_ID: 'activeChatId',
        MATCH_OVERRIDES: 'match_lineup_overrides_v1',
        TEAM_SIDES: 'match_team_sides_v1'
    },
    PREFIXES: {
        GAME: 'game_',
        RECEIPT: 'receipt_'
    },
    TIMEOUT_MS: 20000,
    MAX_ERROR_TEXT_LENGTH: 300,
    API_BASE_URL: window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
        ? 'http://localhost:10000'
        : 'https://volleyballrender.onrender.com'
};


