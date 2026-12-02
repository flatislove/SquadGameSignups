import { apiFetch } from '../../core/api.js';
import { CONFIG } from '../../core/config.js';

const TEAM_SIDES_STORAGE_PREFIX = CONFIG.STORAGE_KEYS.TEAM_SIDES;
const LINEUP_OVERRIDES_STORAGE_PREFIX = 'lineup_overrides';
const SUBSTITUTION_STACK_STORAGE_PREFIX = 'substitution_stack';
export const MAX_VISIBLE_LOGS = 3;

let matchState = {
    gameId: null,
    matchId: null,
    chatId: null,
    gameStatus: 'open',
    teams: [],
    matches: [],
    lineups: [],
    matchLineupOverrides: {},
    substitutionStack: [],
    actions: [],
    logs: [],
    lastAction: null,
    signups: [],
    leftTeamIndex: 0,
    rightTeamIndex: 1,
    scoreLeft: 0,
    scoreRight: 0,
    status: 'live',
    showScoreOnScreen: true,
    activeSide: null,
};

let onStateChangeCallback = null;

export function registerStateChangeHandler(handler) {
    onStateChangeCallback = typeof handler === 'function' ? handler : null;
}

function notifyStateChange() {
    if (onStateChangeCallback) {
        onStateChangeCallback();
    }
}

export function withClosedEdit(url) {
    if (!window.ALLOW_CLOSED_EDIT) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}allow_closed_edit=true`;
}

function getTeamSidesStorageKey(gameId, matchId) {
    return `${TEAM_SIDES_STORAGE_PREFIX}:${String(gameId || '')}:${String(matchId || 'active')}`;
}

function getLineupOverridesStorageKey(gameId, matchId) {
    return `${LINEUP_OVERRIDES_STORAGE_PREFIX}:${String(gameId || '')}:${String(matchId || 'active')}`;

export function matchesPlayerIdentifier(signup, pidStr) {
    if (!signup || !pidStr) return false;
    const candidates = [
        signup.player_id,
        signup.id,
        signup.user_id,
        signup.player?.id,
    ];
    return candidates.some((val) => val != null && String(val) === pidStr);
}

export function resolvePlayerName(signup, fallbackPlayerId) {
    if (!signup) return `Игрок ${fallbackPlayerId ?? ''}`.trim();
    const nestedUser = signup.user || {};
    const nestedPlayer = signup.player || {};
    return (
        signup.user_name ||
        signup.player_name ||
        signup.full_name ||
        signup.name ||
        signup.first_name ||
        signup.username ||
        nestedPlayer.name ||
        nestedPlayer.full_name ||
        nestedUser.first_name ||
        nestedUser.username ||
        `Игрок ${signup.user_id ?? fallbackPlayerId ?? ''}`.trim()
    );
}

export function findPlayerNameById(playerId) {
    if (playerId == null || String(playerId).trim() === '') return '';
    const pidStr = String(playerId);
    const lineups = Array.isArray(matchState.lineups) ? matchState.lineups : [];
    const lineupMatch = lineups.find((l) => l.player_id != null && String(l.player_id) === pidStr);
    const signupMatch = (matchState.signups || []).find((s) => matchesPlayerIdentifier(s, pidStr));
    if (signupMatch) {
        return resolvePlayerName(signupMatch, pidStr);
    }
    return lineupMatch?.player_name || '';
}

export function findActionTitleById(actionId) {
    if (actionId == null || String(actionId).trim() === '') return '';
    const aidStr = String(actionId);
    const found = (matchState.actions || []).find((a) => a.id != null && String(a.id) === aidStr);
    return found?.title || found?.action_type || found?.name || '';
}

}

function getSubstitutionStackStorageKey(gameId, matchId) {
    return `${SUBSTITUTION_STACK_STORAGE_PREFIX}:${String(gameId || '')}:${String(matchId || 'active')}`;
}

export function saveTeamSidesOverride(gameId, matchId, teamAId, teamBId) {
    if (!gameId || !teamAId || !teamBId) return;
    try {
        sessionStorage.setItem(
            getTeamSidesStorageKey(gameId, matchId),
            JSON.stringify({ team_a_id: String(teamAId), team_b_id: String(teamBId) })
        );
    } catch (_) {
        // Ignore storage access restrictions
    }
}

export function loadTeamSidesOverride(gameId, matchId) {
    if (!gameId) return null;
    try {
        const raw = sessionStorage.getItem(getTeamSidesStorageKey(gameId, matchId));
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.team_a_id && parsed.team_b_id) {
                return parsed;
            }
        }
    } catch (_) {
        // Ignore storage access restrictions
    }
    return null;
}

export function loadSavedOverrides(gameId = matchState.gameId, matchId = matchState.matchId) {
    if (!gameId) return {};
    try {
        const raw = sessionStorage.getItem(getLineupOverridesStorageKey(gameId, matchId))
            || sessionStorage.getItem(getLineupOverridesStorageKey(gameId, 'active'));
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                return parsed;
            }
        }
    } catch (_) {
        // Ignore storage access restrictions
    }
    return {};
}

export function loadSubstitutionStack(gameId = matchState.gameId, matchId = matchState.matchId) {
    if (!gameId) return [];
    try {
        const raw = sessionStorage.getItem(getSubstitutionStackStorageKey(gameId, matchId))
            || sessionStorage.getItem(getSubstitutionStackStorageKey(gameId, 'active'));
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                return parsed;
            }
        }
    } catch (_) {
        // Ignore storage access restrictions
    }
    return [];
}

export function persistOverrides(state = matchState) {
    if (!state?.gameId) return;
    const overrides = state.matchLineupOverrides && typeof state.matchLineupOverrides === 'object'
        ? state.matchLineupOverrides
        : {};
    const stack = Array.isArray(state.substitutionStack) ? state.substitutionStack : [];
    try {
        const overridesPayload = JSON.stringify(overrides);
        const stackPayload = JSON.stringify(stack);
        sessionStorage.setItem(getLineupOverridesStorageKey(state.gameId, state.matchId), overridesPayload);
        sessionStorage.setItem(getLineupOverridesStorageKey(state.gameId, 'active'), overridesPayload);
        sessionStorage.setItem(getSubstitutionStackStorageKey(state.gameId, state.matchId), stackPayload);
        sessionStorage.setItem(getSubstitutionStackStorageKey(state.gameId, 'active'), stackPayload);
    } catch (_) {
        // Ignore storage access restrictions
    }
}

export function clearPersistedOverrides(gameId, matchId) {
    if (!gameId) return;
    try {
        sessionStorage.removeItem(getTeamSidesStorageKey(gameId, matchId));
        sessionStorage.removeItem(getTeamSidesStorageKey(gameId, 'active'));
        sessionStorage.removeItem(getLineupOverridesStorageKey(gameId, matchId));
        sessionStorage.removeItem(getLineupOverridesStorageKey(gameId, 'active'));
        sessionStorage.removeItem(getSubstitutionStackStorageKey(gameId, matchId));
        sessionStorage.removeItem(getSubstitutionStackStorageKey(gameId, 'active'));
    } catch (_) {
        // Ignore storage access restrictions
    }
}


export function applySubstitutionOverride({
    teamId,
    outPlayerId,
    inPlayerId,
    inPlayerName = '',
    outPlayerName = '',
    playedFullSet = false,
}) {
    if (!outPlayerId || !inPlayerId) return;
    if (!matchState.matchLineupOverrides || typeof matchState.matchLineupOverrides !== 'object') {
        matchState.matchLineupOverrides = {};
    }
    if (!Array.isArray(matchState.substitutionStack)) {
        matchState.substitutionStack = [];
    }

    const outKey = String(outPlayerId);
    const inKey = String(inPlayerId);
    const teamKey = teamId != null ? String(teamId) : '';
    const previousOverride = matchState.matchLineupOverrides[outKey]
        ? { ...matchState.matchLineupOverrides[outKey] }
        : null;

    matchState.matchLineupOverrides[outKey] = {
        team_id: teamKey,
        out_player_id: outKey,
        out_player_name: outPlayerName || findPlayerNameById(outKey) || '',
        player_id: inKey,
        player_name: inPlayerName || findPlayerNameById(inKey) || '',
        played_full_set: Boolean(playedFullSet),
    };

    matchState.substitutionStack.push({
        team_id: teamKey,
        out_player_id: outKey,
        out_player_name: outPlayerName || findPlayerNameById(outKey) || '',
        in_player_id: inKey,
        in_player_name: inPlayerName || findPlayerNameById(inKey) || '',
        previous_override: previousOverride,
        timestamp: Date.now(),
    });

    persistOverrides(matchState);
    notifyStateChange();
}

export function undoLastSubstitutionOverride() {
    if (!Array.isArray(matchState.substitutionStack) || matchState.substitutionStack.length === 0) {
        return false;
    }

    const lastSub = matchState.substitutionStack.pop();
    if (!matchState.matchLineupOverrides || typeof matchState.matchLineupOverrides !== 'object') {
        matchState.matchLineupOverrides = {};
    }

    const outKey = String(lastSub?.out_player_id || '');
    if (outKey) {
        if (lastSub.previous_override) {
            matchState.matchLineupOverrides[outKey] = lastSub.previous_override;
        } else {
            delete matchState.matchLineupOverrides[outKey];
        }
    }

    persistOverrides(matchState);
    notifyStateChange();
    return true;
}


export async function syncMatchTeamsToBackend(state = matchState) {
    if (!state?.matchId || !Array.isArray(state.teams) || state.teams.length < 2) return null;

    const leftTeam = state.teams[state.leftTeamIndex] || state.teams[0];
    const rightTeam = state.teams[state.rightTeamIndex] || state.teams[1];
    if (!leftTeam?.id || !rightTeam?.id) return null;

    if (String(leftTeam.id) === String(rightTeam.id) && state.teams.length > 1) {
        const altIdx = state.teams.findIndex((t) => String(t.id) !== String(leftTeam.id));
        if (altIdx >= 0) {
            state.rightTeamIndex = altIdx;
        }
    }

    const finalLeft = state.teams[state.leftTeamIndex] || state.teams[0];
    const finalRight = state.teams[state.rightTeamIndex] || state.teams[1];
    if (!finalLeft?.id || !finalRight?.id || String(finalLeft.id) === String(finalRight.id)) {
        return null;
    }

    saveTeamSidesOverride(state.gameId, state.matchId, finalLeft.id, finalRight.id);

    const updated = await apiFetch(
        withClosedEdit(`/api/match/matches/${encodeURIComponent(String(state.matchId))}/score`),
        {
            method: 'PATCH',
            body: JSON.stringify({
                team_a_id: String(finalLeft.id),
                team_b_id: String(finalRight.id),
                team_a_score: Number(state.scoreLeft ?? 0) || 0,
                team_b_score: Number(state.scoreRight ?? 0) || 0,
                match_status: state.status || 'live',
                show_score_on_screen: Boolean(state.showScoreOnScreen),
                spawn_next_match: false,
            }),
        }
    );

    if (updated?.match) {
        state.matches = (state.matches || []).map((m) =>
            String(m.id) === String(state.matchId) ? updated.match : m
        );
        return updated.match;
    }
    return null;
}

function getLogMeta(entry) {
    const details = entry?.details && typeof entry.details === 'object' ? entry.details : {};
    const payload = entry?.payload && typeof entry.payload === 'object' ? entry.payload : {};
    return { details, payload };
}

function getLogEntryKey(entry) {
    if (!entry || typeof entry !== 'object') return '';
    if (entry.id != null) return `id:${String(entry.id)}`;
    const { details, payload } = getLogMeta(entry);
    const playerId = entry.player_id || details.player_id || payload.player_id || entry.actor_id || '';
    const actionLabel = entry.action_type || details.action_type || payload.action_type || entry.action_id || '';
    const createdAt = entry.created_at || details.created_at || payload.created_at || '';
    return [createdAt, actionLabel, playerId].join('|');
}

export function filterLogsForActiveMatch(logs, activeMatchId) {
    const list = Array.isArray(logs) ? logs : [];
    if (!activeMatchId) return list;
    const targetId = String(activeMatchId);
    return list.filter((item) => item && item.match_id != null && String(item.match_id) === targetId);
}

export function mergeRecentLogs(serverLogs, prevLogs, activeMatchId) {
    const filteredServer = filterLogsForActiveMatch(serverLogs, activeMatchId);
    const filteredPrev = filterLogsForActiveMatch(prevLogs, activeMatchId);
    const combined = [...filteredServer, ...filteredPrev];
    const seen = new Set();
    const result = [];
    for (const item of combined) {
        const key = getLogEntryKey(item);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        result.push(item);
        if (result.length >= MAX_VISIBLE_LOGS) break;
    }
    return result;
}


function applyTeamIdsToIndices(teamAId, teamBId) {
    if (teamAId) {
        const idxA = matchState.teams.findIndex((t) => String(t.id) === String(teamAId));
        if (idxA >= 0) matchState.leftTeamIndex = idxA;
    }
    if (teamBId) {
        const idxB = matchState.teams.findIndex((t) => String(t.id) === String(teamBId));
        if (idxB >= 0) matchState.rightTeamIndex = idxB;
    }
}

export function applyMatchRecord(matchObj) {
    if (!matchObj) {
        matchState.matchId = null;
        matchState.scoreLeft = 0;
        matchState.scoreRight = 0;
        matchState.status = 'idle';
        matchState.showScoreOnScreen = true;
        return;
    }
    matchState.matchId = matchObj.id ?? null;
    matchState.scoreLeft = matchObj.team_a_score ?? matchObj.left_score ?? 0;
    matchState.scoreRight = matchObj.team_b_score ?? matchObj.right_score ?? 0;
    matchState.status = matchObj.match_status || matchObj.status || 'live';
    matchState.showScoreOnScreen = matchObj.show_score_on_screen !== false;

    const savedSides = loadTeamSidesOverride(matchState.gameId, matchState.matchId);
    const effectiveA = savedSides?.team_a_id || matchObj.team_a_id || null;
    const effectiveB = savedSides?.team_b_id || matchObj.team_b_id || null;
    applyTeamIdsToIndices(effectiveA, effectiveB);
}

export async function createNewMatchForCurrentTeams(
    state = matchState,
    options = {}
) {
    if (!state?.gameId) return null;
    if (!Array.isArray(state.teams) || state.teams.length < 2) {
        return null;
    }

    const leftTeam = state.teams[state.leftTeamIndex] || state.teams[0];
    const rightTeam = state.teams[state.rightTeamIndex] || state.teams[1];
    if (!leftTeam?.id || !rightTeam?.id || String(leftTeam.id) === String(rightTeam.id)) {
        return null;
    }

    const existingMatches = Array.isArray(state.matches) ? state.matches : [];
    const nextOrder = existingMatches.length + 1;
    const nextSet = (options.setNumber ?? existingMatches.length + 1);
    const showScore = options.showScoreOnScreen !== undefined
        ? Boolean(options.showScoreOnScreen)
        : Boolean(state.showScoreOnScreen);

    const created = await apiFetch(withClosedEdit('/api/match/matches'), {
        method: 'POST',
        body: JSON.stringify({
            game_id: String(state.gameId),
            team_a_id: String(leftTeam.id),
            team_b_id: String(rightTeam.id),
            match_order: nextOrder,
            set_number: nextSet,
            show_score_on_screen: showScore,
            match_status: options.matchStatus || 'live',
        }),
    });

    const createdMatch = created?.match || null;
    if (!createdMatch?.id) return null;

    state.matches = [...existingMatches, createdMatch];
    state.logs = [];
    state.lastAction = null;
    applyMatchRecord(createdMatch);
    return state.matchId;
}

export function getMatchState() {
    return matchState;
}

export function getLineupForTeam(teamId) {
    const targetTeamId = teamId != null ? String(teamId) : '';
    if (!targetTeamId) return [];

    const overrides = matchState.matchLineupOverrides && typeof matchState.matchLineupOverrides === 'object'
        ? matchState.matchLineupOverrides
        : {};

    const seenIds = new Set();
    const result = [];

    (Array.isArray(matchState.lineups) ? matchState.lineups : [])
        .filter((l) => l.team_id != null && String(l.team_id) === targetTeamId)
        .forEach((l) => {
            const rawPidStr = l.player_id != null ? String(l.player_id) : '';
            const ov = rawPidStr ? overrides[rawPidStr] : null;
            const sameTeamOverride = ov && (!ov.team_id || String(ov.team_id) === targetTeamId);
            const effectivePidStr = sameTeamOverride && ov.player_id ? String(ov.player_id) : rawPidStr;
            if (!effectivePidStr || seenIds.has(effectivePidStr)) return;
            seenIds.add(effectivePidStr);

            const p = matchState.signups.find((s) => matchesPlayerIdentifier(s, effectivePidStr));
            const resolvedName =
                (sameTeamOverride && ov.player_name) ||
                (effectivePidStr === rawPidStr ? l.player_name : '') ||
                resolvePlayerName(p, effectivePidStr);

            result.push({
                ...l,
                player_id: effectivePidStr,
                name: resolvedName,
            });
        });

    return result;
}

