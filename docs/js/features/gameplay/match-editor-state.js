const params = new URLSearchParams(window.location.search);

export const initialGameId = (params.get('game_id') || params.get('gameId') || '').trim();
export const chatId = (params.get('chat_id') || params.get('chatId') || '').trim();
export const allowClosedEdit =
    params.get('allow_closed_edit') === '1' || Boolean(window.ALLOW_CLOSED_EDIT);

export const editorState = {
    gamesCache: [],
    selectedGameId: '',
    selectedMatchId: '',
    editingLogKey: null,
    isAddingMatch: false,
    isSubmittingMatch: false,
    loadSeq: 0,
    dayCache: {
        game: null,
        teams: [],
        matches: [],
        lineups: [],
        actions: [],
        logs: [],
        signups: [],
    },
};

export function resetDayCache() {
    editorState.dayCache = {
        game: null,
        teams: [],
        matches: [],
        lineups: [],
        actions: [],
        logs: [],
        signups: [],
    };
}

export function getEditQuery(hasExistingQuery = false) {
    if (!allowClosedEdit) return '';
    return hasExistingQuery ? '&allow_closed_edit=1' : '?allow_closed_edit=1';
}

export function isSubstitutionAction(label) {
    const normalized = String(label || '').trim().toLowerCase();
    return (
        normalized === 'substitution' ||
        normalized === 'замена' ||
        normalized === 'sub' ||
        normalized.includes('substitut') ||
        normalized.includes('замен')
    );
}

export function getGameId(game) {
    for (const field of ['id', 'game_id', 'uuid']) {
        const v = game?.[field];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
            return String(v).trim();
        }
    }
    return '';
}

export function formatGameLabel(game, fallbackId = '') {
    if (!game || typeof game !== 'object') {
        return fallbackId ? `День #${fallbackId}` : 'Игровой день';
    }
    const dateStr = game.date || '';
    const title = game.venue_name || game.venue?.name || game.title || game.name || '';
    const chatTitle = game.chat_title || game.group_title || '';
    return (
        [dateStr, title || chatTitle].filter(Boolean).join(' — ') ||
        (fallbackId ? `День #${fallbackId}` : 'Игровой день')
    );
}

export function getMatchId(match) {
    for (const field of ['id', 'match_id', 'uuid']) {
        const v = match?.[field];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
            return String(v).trim();
        }
    }
    return '';
}

export function getTeamId(team) {
    for (const field of ['id', 'team_id', 'uuid']) {
        const v = team?.[field];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
            return String(v).trim();
        }
    }
    return '';
}

export function getTeamName(team, fallbackIdx = 0) {
    if (!team || typeof team !== 'object') return `Команда ${fallbackIdx + 1}`;
    return String(team.name || team.title || team.team_name || `Команда ${fallbackIdx + 1}`).trim();
}

export function getTeamNameById(teamId) {
    const target = String(teamId || '').trim();
    const idx = (editorState.dayCache.teams || []).findIndex((t) => getTeamId(t) === target);
    return idx >= 0 ? getTeamName(editorState.dayCache.teams[idx], idx) : 'Команда';
}

function getLogMeta(entry) {
    const details = entry?.details && typeof entry.details === 'object' ? entry.details : {};
    const payload = entry?.payload && typeof entry.payload === 'object' ? entry.payload : {};
    return { details, payload };
}

export function resolveLogKey(entry, index) {
    if (entry?.id != null && String(entry.id).trim() !== '') return String(entry.id);
    if (entry?.log_id != null && String(entry.log_id).trim() !== '') return String(entry.log_id);
    return `idx_${index}`;
}

function resolvePlayerId(entry) {
    const { details, payload } = getLogMeta(entry);
    const raw =
        entry?.player_id ??
        details.player_id ??
        payload.player_id ??
        entry?.actor_id ??
        details.actor_id ??
        payload.actor_id ??
        '';
    return raw != null ? String(raw).trim() : '';
}

function resolvePlayerName(entry) {
    const { details, payload } = getLogMeta(entry);
    const direct = details.player_name || payload.player_name || entry?.player_name || '';
    if (String(direct).trim()) return String(direct).trim();

    const pid = resolvePlayerId(entry);
    if (!pid) return 'Игрок';

    const inLineup = (editorState.dayCache.lineups || []).find(
        (l) => String(l?.player_id ?? '') === pid
    );
    if (inLineup?.player_name) return String(inLineup.player_name);

    const inSignups = (editorState.dayCache.signups || []).find((s) => {
        const ids = [s?.player_id, s?.id, s?.user_id, s?.player?.id];
        return ids.some((c) => c != null && String(c) === pid);
    });
    if (inSignups) {
        return (
            inSignups.user_name ||
            inSignups.player_name ||
            inSignups.name ||
            inSignups.first_name ||
            `Игрок #${pid}`
        );
    }

    return `Игрок #${pid}`;
}

function resolveActionTitle(entry) {
    const { details, payload } = getLogMeta(entry);
    const direct = entry?.action_type || details.action_type || payload.action_type || entry?.title || '';
    if (String(direct).trim()) return String(direct).trim();

    const aid = entry?.action_id ?? details.action_id ?? payload.action_id ?? '';
    if (aid !== '') {
        const found = (editorState.dayCache.actions || []).find(
            (a) => String(a?.id ?? '') === String(aid)
        );
        if (found?.title || found?.action_type || found?.name) {
            return String(found.title || found.action_type || found.name).trim();
        }
    }
    return 'Действие';
}

export function getLogsForMatch(matchId) {
    if (!matchId) return [];
    const target = String(matchId);
    return (Array.isArray(editorState.dayCache.logs) ? editorState.dayCache.logs : [])
        .map((entry, idx) => ({
            raw: entry,
            key: resolveLogKey(entry, idx),
            hasBackendId: entry?.id != null || entry?.log_id != null,
            backendId: entry?.id ?? entry?.log_id ?? null,
            matchId: entry?.match_id != null ? String(entry.match_id) : '',
            playerName: resolvePlayerName(entry),
            actionTitle: resolveActionTitle(entry),
            createdAt: entry?.created_at || '',
        }))
        .filter((item) => item.matchId === target && !isSubstitutionAction(item.actionTitle));
}