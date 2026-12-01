import { apiFetch } from '../core/api.js';
import { escapeHtml } from '../core/ui.js';
import { CONFIG } from '../core/config.js';

const TEAM_SIDES_STORAGE_PREFIX = CONFIG.STORAGE_KEYS.TEAM_SIDES;
const LINEUP_OVERRIDES_STORAGE_PREFIX = 'lineup_overrides';
const MAX_VISIBLE_LOGS = 3;

let matchState = {
    gameId: null,
    matchId: null,
    chatId: null,
    gameStatus: 'open',
    teams: [],
    matches: [],
    lineups: [],
    matchLineupOverrides: {},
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

function withClosedEdit(url) {
    if (!window.ALLOW_CLOSED_EDIT) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}allow_closed_edit=true`;
}

function getTeamSidesStorageKey(gameId, matchId) {
    return `${TEAM_SIDES_STORAGE_PREFIX}:${String(gameId || '')}:${String(matchId || 'active')}`;
}

function getLineupOverridesStorageKey(gameId, matchId) {
    return `${LINEUP_OVERRIDES_STORAGE_PREFIX}:${String(gameId || '')}:${String(matchId || 'active')}`;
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

export function persistOverrides(state = matchState) {
    if (!state?.gameId) return;
    const overrides = state.matchLineupOverrides && typeof state.matchLineupOverrides === 'object'
        ? state.matchLineupOverrides
        : {};
    try {
        const payload = JSON.stringify(overrides);
        sessionStorage.setItem(getLineupOverridesStorageKey(state.gameId, state.matchId), payload);
        sessionStorage.setItem(getLineupOverridesStorageKey(state.gameId, 'active'), payload);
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
    } catch (_) {
        // Ignore storage access restrictions
    }
}

export function applySubstitutionOverride({
    teamId,
    outPlayerId,
    inPlayerId,
    inPlayerName = '',
    playedFullSet = false,
}) {
    if (!outPlayerId || !inPlayerId) return;
    if (!matchState.matchLineupOverrides || typeof matchState.matchLineupOverrides !== 'object') {
        matchState.matchLineupOverrides = {};
    }

    matchState.matchLineupOverrides[String(outPlayerId)] = {
        team_id: teamId != null ? String(teamId) : '',
        out_player_id: String(outPlayerId),
        player_id: String(inPlayerId),
        player_name: inPlayerName || '',
        played_full_set: Boolean(playedFullSet),
    };

    if (Array.isArray(matchState.lineups) && matchState.lineups.length > 0) {
        const targetTeamStr = teamId != null ? String(teamId) : '';
        matchState.lineups = matchState.lineups.map((item) => {
            const sameTeam = !targetTeamStr || (item.team_id != null && String(item.team_id) === targetTeamStr);
            const isOut = sameTeam && item.player_id != null && String(item.player_id) === String(outPlayerId);
            if (!isOut) return item;
            return {
                ...item,
                player_id: String(inPlayerId),
                player_name: inPlayerName || item.player_name || '',
            };
        });
    }

    persistOverrides(matchState);
    renderMatchUI();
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

function matchesPlayerIdentifier(signup, pidStr) {
    if (!signup || !pidStr) return false;
    const candidates = [
        signup.player_id,
        signup.id,
        signup.user_id,
        signup.player?.id,
    ];
    return candidates.some((val) => val != null && String(val) === pidStr);
}

function resolvePlayerName(signup, fallbackPlayerId) {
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

function findPlayerNameById(playerId) {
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

function findActionTitleById(actionId) {
    if (actionId == null || String(actionId).trim() === '') return '';
    const aidStr = String(actionId);
    const found = (matchState.actions || []).find((a) => a.id != null && String(a.id) === aidStr);
    return found?.title || found?.action_type || found?.name || '';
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

function filterLogsForActiveMatch(logs, activeMatchId) {
    const list = Array.isArray(logs) ? logs : [];
    if (!activeMatchId) return list;
    const targetId = String(activeMatchId);
    return list.filter((item) => item && item.match_id != null && String(item.match_id) === targetId);
}

function mergeRecentLogs(serverLogs, prevLogs, activeMatchId) {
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

function formatTimeOnly(rawDate) {
    if (!rawDate) {
        return new Date().toTimeString().slice(0, 5);
    }

    const str = String(rawDate).trim();
    const parsed = new Date(str);
    if (!Number.isNaN(parsed.getTime())) {
        return parsed.toTimeString().slice(0, 5);
    }

    const timeMatch = str.match(/(?:T|\s|^)(\d{1,2}:\d{2})(?::\d{2})?/);
    return timeMatch ? timeMatch[1].padStart(5, '0') : '';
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

function applyMatchRecord(matchObj) {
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

export async function setActiveMatchId(matchId) {
    const nextId = matchId ? String(matchId) : null;
    const found = (matchState.matches || []).find((m) => String(m.id) === nextId);
    if (found) {
        applyMatchRecord(found);
    } else {
        matchState.matchId = nextId;
    }
    matchState.matchLineupOverrides = loadSavedOverrides(matchState.gameId, matchState.matchId);
    matchState.logs = filterLogsForActiveMatch(matchState.logs, matchState.matchId);
    matchState.lastAction = matchState.logs[0] || null;
    renderMatchUI();

    if (matchState.gameId && matchState.matchId) {
        try {
            const stateRes = await apiFetch(
                withClosedEdit(`/api/match/${encodeURIComponent(matchState.gameId)}/state?match_id=${encodeURIComponent(matchState.matchId)}`)
            );
            if (Array.isArray(stateRes?.lineups)) {
                matchState.lineups = stateRes.lineups;
            }
            const rawLogs = Array.isArray(stateRes?.logs) ? stateRes.logs : [];
            matchState.logs = mergeRecentLogs(rawLogs, [], matchState.matchId);
            matchState.lastAction = matchState.logs[0] || null;
            renderMatchUI();
        } catch (err) {
            console.warn('Failed to refresh logs for selected match:', err);
        }
    }
}

export function getMatchState() {
    return matchState;
}

export async function initMatchView(gameId, preferredMatchId = null) {
    const isSameGame = String(matchState.gameId) === String(gameId);
    matchState.gameId = gameId;
    const titleEl = document.getElementById('matchGameTitle');
    if (titleEl) titleEl.textContent = 'Загрузка...';

    try {
        const qParts = [];
        if (preferredMatchId) qParts.push(`match_id=${encodeURIComponent(preferredMatchId)}`);
        if (window.ALLOW_CLOSED_EDIT) qParts.push('allow_closed_edit=true');
        const query = qParts.length ? `?${qParts.join('&')}` : '';

        const [stateRes, statusRes] = await Promise.all([
            apiFetch(`/api/match/${encodeURIComponent(gameId)}/state${query}`),
            apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`).catch(() => ({})),
        ]);

        const gameObj = statusRes?.game || stateRes?.game || {};
        matchState.gameStatus = String(gameObj.status || 'open').toLowerCase();

        matchState.teams = Array.isArray(stateRes?.teams) ? stateRes.teams : [];
        matchState.lineups = Array.isArray(stateRes?.lineups) ? stateRes.lineups : [];
        matchState.actions = Array.isArray(stateRes?.actions) ? stateRes.actions : [];

        const roster =
            statusRes?.signups ||
            statusRes?.players ||
            statusRes?.confirmed_players ||
            stateRes?.players ||
            [];
        matchState.signups = Array.isArray(roster) ? roster : [];

        matchState.chatId = gameObj.chat_id ?? gameObj.group_id ?? gameObj.chatId ?? null;

        if (matchState.leftTeamIndex >= matchState.teams.length) matchState.leftTeamIndex = 0;
        if (matchState.rightTeamIndex >= matchState.teams.length) {
            matchState.rightTeamIndex = matchState.teams.length > 1 ? 1 : 0;
        }

        const matches = Array.isArray(stateRes?.matches) ? stateRes.matches : [];
        matchState.matches = matches;

        const targetId = preferredMatchId || matchState.matchId;
        const currentSelected = targetId
            ? matches.find((m) => String(m.id) === String(targetId))
            : null;
        const liveMatches = matches.filter(
            (m) => String(m.match_status || m.status || '').toLowerCase() === 'live'
        );
        const liveMatch = liveMatches[liveMatches.length - 1] || null;
        const chosenMatch = currentSelected || liveMatch || null;

        if (chosenMatch) {
            applyMatchRecord(chosenMatch);
        } else {
            matchState.matchId = null;
            matchState.scoreLeft = 0;
            matchState.scoreRight = 0;
            matchState.status = 'idle';
            const canAutoCreate = matchState.gameStatus !== 'closed' || Boolean(window.ALLOW_CLOSED_EDIT);
            if (canAutoCreate && matchState.teams.length >= 2) {
                try {
                    await createNewMatchForCurrentTeams(matchState, { matchStatus: 'live' });
                } catch (createErr) {
                    console.warn('Auto-create match on view init skipped/failed:', createErr);
                }
            }
        }

        const savedOverrides = loadSavedOverrides(matchState.gameId, matchState.matchId);
        const currentOverrides = isSameGame && matchState.matchLineupOverrides
            ? matchState.matchLineupOverrides
            : {};
        matchState.matchLineupOverrides = {
            ...savedOverrides,
            ...currentOverrides,
        };

        const rawLogs = Array.isArray(stateRes?.logs)
            ? stateRes.logs
            : (Array.isArray(stateRes?.action_logs) ? stateRes.action_logs : []);
        const serverLatest = rawLogs.length > 0
            ? rawLogs
            : (stateRes?.last_action ? [stateRes.last_action] : []);

        matchState.logs = mergeRecentLogs(
            serverLatest,
            isSameGame ? matchState.logs : [],
            matchState.matchId
        );
        matchState.lastAction = matchState.logs[0] || null;

        if (titleEl) {
            titleEl.textContent =
                gameObj.venue_name ||
                gameObj.venue?.name ||
                gameObj.loc_name ||
                gameObj.title ||
                gameObj.name ||
                'Игра';
        }
        renderMatchUI();
    } catch (err) {
        console.error('Failed to init match view:', err);
        if (titleEl) titleEl.textContent = 'Ошибка загрузки матча';
    }
}

export function getLineupForTeam(teamId) {
    const targetTeamId = teamId != null ? String(teamId) : '';
    if (!targetTeamId) return [];

    const overrides = matchState.matchLineupOverrides && typeof matchState.matchLineupOverrides === 'object'
        ? matchState.matchLineupOverrides
        : {};

    return (Array.isArray(matchState.lineups) ? matchState.lineups : [])
        .filter((l) => l.team_id != null && String(l.team_id) === targetTeamId)
        .map((l) => {
            const rawPidStr = l.player_id != null ? String(l.player_id) : '';
            const ov = rawPidStr ? overrides[rawPidStr] : null;
            const sameTeamOverride = ov && (!ov.team_id || String(ov.team_id) === targetTeamId);
            const effectivePidStr = sameTeamOverride && ov.player_id ? String(ov.player_id) : rawPidStr;
            const p = matchState.signups.find((s) => matchesPlayerIdentifier(s, effectivePidStr));
            const resolvedName =
                (sameTeamOverride && ov.player_name) ||
                (effectivePidStr === rawPidStr ? l.player_name : '') ||
                resolvePlayerName(p, effectivePidStr);

            return {
                ...l,
                player_id: effectivePidStr,
                name: resolvedName,
            };
        });
}

function syncTeamSelectors() {
    const leftSel = document.getElementById('selectTeamLeft');
    const rightSel = document.getElementById('selectTeamRight');
    if (!leftSel || !rightSel || matchState.teams.length === 0) return;

    const optionsHtml = matchState.teams
        .map((t, idx) => `<option value="${idx}">${escapeHtml(t.name || `Команда ${idx + 1}`)}</option>`)
        .join('');

    leftSel.innerHTML = optionsHtml;
    rightSel.innerHTML = optionsHtml;

    if (matchState.leftTeamIndex >= matchState.teams.length) matchState.leftTeamIndex = 0;
    if (matchState.rightTeamIndex >= matchState.teams.length) {
        matchState.rightTeamIndex = matchState.teams.length > 1 ? 1 : 0;
    }

    leftSel.value = String(matchState.leftTeamIndex);
    rightSel.value = String(matchState.rightTeamIndex);

    leftSel.onchange = async () => {
        matchState.leftTeamIndex = Number(leftSel.value) || 0;
        renderMatchUI();
        try {
            await syncMatchTeamsToBackend(matchState);
        } catch (err) {
            console.error('Left team selector sync failed:', err);
        }
    };
    rightSel.onchange = async () => {
        matchState.rightTeamIndex = Number(rightSel.value) || 0;
        renderMatchUI();
        try {
            await syncMatchTeamsToBackend(matchState);
        } catch (err) {
            console.error('Right team selector sync failed:', err);
        }
    };
}

function syncMatchSelector() {
    const matchSel = document.getElementById('matchSelect');
    if (!matchSel) return;
    const list = Array.isArray(matchState.matches) ? matchState.matches : [];
    if (list.length === 0) {
        matchSel.innerHTML = '<option value="">Нет матчей</option>';
        return;
    }

    matchSel.innerHTML = list.map((m, idx) => {
        const st = String(m.match_status || m.status || 'live');
        const label = `Матч #${m.match_order || idx + 1} (${st}) — ${m.team_a_score ?? 0}:${m.team_b_score ?? 0}`;
        const selected = String(m.id) === String(matchState.matchId) ? 'selected' : '';
        return `<option value="${escapeHtml(String(m.id))}" ${selected}>${escapeHtml(label)}</option>`;
    }).join('');

    matchSel.onchange = async () => {
        await setActiveMatchId(matchSel.value);
    };
}

export function renderMatchUI() {
    syncMatchSelector();
    syncTeamSelectors();

    const leftTeam = matchState.teams[matchState.leftTeamIndex] || matchState.teams[0] || { id: '', name: 'Команда 1' };
    const rightTeam = matchState.teams[matchState.rightTeamIndex] || matchState.teams[1] || { id: '', name: 'Команда 2' };

    const leftName = leftTeam.name || 'Команда 1';
    const rightName = rightTeam.name || 'Команда 2';

    setElementText('btnTeamNameLeft', leftName);
    setElementText('btnTeamNameRight', rightName);
    setElementText('teamLeftLabel', leftName);
    setElementText('teamRightLabel', rightName);
    setElementText('teamLeftTitle', leftName);
    setElementText('teamRightTitle', rightName);
    setElementText('scoreLeft', matchState.scoreLeft);
    setElementText('scoreRight', matchState.scoreRight);

    renderPlayersColumn('playersLeft', leftTeam.id);
    renderPlayersColumn('playersRight', rightTeam.id);
    renderLog();
}

function setElementText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}

function renderPlayersColumn(containerId, teamId) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = '';
    const players = getLineupForTeam(teamId);
    if (players.length === 0) {
        container.innerHTML = '<div class="match-empty">Нет игроков</div>';
        return;
    }
    players.forEach((pl) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'match-player-btn';
        btn.textContent = pl.name;
        btn.dataset.playerId = pl.player_id;
        btn.addEventListener('click', () => {
            import('./match-controls.js').then((m) => m.openActionModal(pl.player_id, pl.name));
        });
        container.appendChild(btn);
    });
}

function formatLogEntry(act) {
    if (!act || typeof act !== 'object') return '';
    const { details, payload } = getLogMeta(act);

    const playerId =
        act.player_id ||
        details.player_id ||
        payload.player_id ||
        act.actor_id ||
        details.actor_id ||
        payload.actor_id ||
        '';

    const playerName =
        details.player_name ||
        payload.player_name ||
        act.player_name ||
        findPlayerNameById(playerId) ||
        '';

    const actionLabel =
        act.description ||
        act.action_type ||
        details.action_type ||
        payload.action_type ||
        act.title ||
        findActionTitleById(act.action_id || details.action_id || payload.action_id) ||
        '';

    const timeStr = formatTimeOnly(act.created_at || details.created_at || payload.created_at);

    const core = playerName && actionLabel
        ? `${playerName}: ${actionLabel}`
        : (actionLabel || playerName || (act.id ? `Действие #${String(act.id).slice(0, 6)}` : ''));

    if (!core) return '';
    return timeStr ? `${timeStr} — ${core}` : core;
}

function renderLog() {
    const container = document.getElementById('matchLogList');
    if (!container) return;

    const sourceLogs = Array.isArray(matchState.logs) && matchState.logs.length > 0
        ? matchState.logs
        : (matchState.lastAction ? [matchState.lastAction] : []);

    if (sourceLogs.length === 0) {
        container.innerHTML = '<div class="match-empty">Лог пуст</div>';
        return;
    }

    const entries = sourceLogs
        .map(formatLogEntry)
        .filter(Boolean)
        .slice(0, MAX_VISIBLE_LOGS);

    if (entries.length === 0) {
        const preview = escapeHtml(JSON.stringify(sourceLogs[0]).slice(0, 140));
        container.innerHTML = `<div class="match-empty">Не распарсился лог: ${preview}</div>`;
        return;
    }

    container.innerHTML = entries
        .map((label, idx) => {
            const dividerClass = idx < entries.length - 1 ? ' has-divider' : '';
            return `<div class="match-log-entry${dividerClass}">${escapeHtml(label)}</div>`;
        })
        .join('');
}