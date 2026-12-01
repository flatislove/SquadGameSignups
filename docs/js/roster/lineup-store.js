import { tg, getStartParam } from '../core/tg.js';

export const GAME_PREFIX = 'game_';
export const LINEUPS_SAVE_BATCH_SIZE = 3;

export const lineupState = {
    currentGameId: null,
    currentGroupId: null,
    hasStartapp: false,
    allowClosedEdit: false,
    teams: [
        { id: null, localKey: 'local_1', name: 'Команда 1' },
        { id: null, localKey: 'local_2', name: 'Команда 2' },
    ],
    allPlayers: [],
    selectedPlayerKey: null,
    activityCatalog: [],
    dayRecords: [],
    daySummary: null,
    draggedPlayerIdx: null,
};

export function resetLineupState(defaultTeams = [
    { id: null, localKey: 'local_1', name: 'Команда 1' },
    { id: null, localKey: 'local_2', name: 'Команда 2' },
]) {
    lineupState.teams = defaultTeams;
    lineupState.allPlayers = [];
    lineupState.selectedPlayerKey = null;
    lineupState.activityCatalog = [];
    lineupState.dayRecords = [];
    lineupState.daySummary = null;
    lineupState.draggedPlayerIdx = null;
}

export function readStartParam() {
    return typeof getStartParam === 'function'
        ? (getStartParam() || tg?.initDataUnsafe?.start_param || '')
        : (tg?.initDataUnsafe?.start_param || '');
}

export function escapeAttrOrText(raw) {
    return String(raw ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function getTeamKey(team) {
    return team.id != null ? String(team.id) : team.localKey;
}

export function resolvePlayerIdentityKey(p, fallbackIdx = null) {
    if (!p || typeof p !== 'object') {
        return fallbackIdx !== null ? `player_${fallbackIdx}` : '';
    }
    for (const field of ['identity_key', 'player_id', 'telegram_id', 'user_id', 'id']) {
        const val = p[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    const nestedPlayerKey = resolvePlayerIdentityKey(p.player, null);
    if (nestedPlayerKey) return nestedPlayerKey;
    const nestedUserKey = resolvePlayerIdentityKey(p.user, null);
    if (nestedUserKey) return nestedUserKey;
    return fallbackIdx !== null ? `player_${fallbackIdx}` : '';
}

export function getPlayerKey(p, idx) {
    return String(p?.key || p?.id || p?.rawId || resolvePlayerIdentityKey(p, idx));
}

export function getSelectedPlayer() {
    if (!lineupState.allPlayers.length) return null;
    if (lineupState.selectedPlayerKey) {
        const found = lineupState.allPlayers.find(
            (p, idx) => getPlayerKey(p, idx) === String(lineupState.selectedPlayerKey)
        );
        if (found) return found;
    }
    return lineupState.allPlayers[0];
}

export function formatErrorMessage(err) {
    if (!err) return 'Неизвестная ошибка';
    if (err.status === 409 || err.statusCode === 409) {
        return 'Игра закрыта или отменена (409 Conflict). Изменения заблокированы';
    }
    if (typeof err === 'string') return err;
    if (typeof err.message === 'string' && err.message && err.message !== '[object Object]') {
        return err.message;
    }
    const detail = err.detail || err.error || err.data;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail)) {
        return detail.map((item) => item?.msg || JSON.stringify(item)).join('; ');
    }
    if (detail && typeof detail === 'object') {
        return detail.message || detail.msg || JSON.stringify(detail);
    }
    try {
        const json = JSON.stringify(err);
        return json && json !== '{}' ? json : 'Ошибка запроса';
    } catch (_) {
        return 'Ошибка запроса';
    }
}

export function resolveGameId() {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('game_id') || params.get('gameId');
    if (fromQuery) return String(fromQuery).trim();

    const startParam = readStartParam();
    if (startParam && startParam.startsWith(GAME_PREFIX)) {
        return startParam.slice(GAME_PREFIX.length).trim();
    }
    return null;
}

export function detectAllowClosedEdit() {
    const params = new URLSearchParams(window.location.search);
    return params.get('allow_closed_edit') === 'true' || params.get('allow_closed_edit') === '1';
}

export function withClosedQuery(url) {
    if (!lineupState.allowClosedEdit) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}allow_closed_edit=true`;
}

export function detectFromGroup() {
    const params = new URLSearchParams(window.location.search);
    const startParam = readStartParam();
    return Boolean(
        params.get('from') === 'group' ||
        (startParam && startParam.startsWith(GAME_PREFIX)) ||
        params.has('startapp') ||
        params.has('tgWebAppStartParam')
    );
}

export function showStatus(msg, isError) {
    const el = document.getElementById('statusMessage');
    if (!el) return;
    el.classList.remove('is-error', 'is-success');
    if (msg) {
        el.classList.add(isError ? 'is-error' : 'is-success');
    }
    el.textContent = msg;
}