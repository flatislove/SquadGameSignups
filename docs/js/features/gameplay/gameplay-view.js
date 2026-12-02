import { apiFetch } from '../../core/api.js';
import { escapeHtml } from '../../core/ui.js';
import {
    MAX_VISIBLE_LOGS,
    withClosedEdit,
    loadSavedOverrides,
    loadSubstitutionStack,
    findPlayerNameById,
    findActionTitleById,
    filterLogsForActiveMatch,
    mergeRecentLogs,
    applyMatchRecord,
    createNewMatchForCurrentTeams,
    syncMatchTeamsToBackend,
    getMatchState,
    getLineupForTeam,
    registerStateChangeHandler,
} from './gameplay-state.js';

export {
    saveTeamSidesOverride,
    loadTeamSidesOverride,
    loadSavedOverrides,
    persistOverrides,
    clearPersistedOverrides,
    applySubstitutionOverride,
    undoLastSubstitutionOverride,
    syncMatchTeamsToBackend,
    createNewMatchForCurrentTeams,
    getMatchState,
    getLineupForTeam,
} from './gameplay-state.js';

let viewLoadSeq = 0;

registerStateChangeHandler(() => {
    renderMatchUI();
});

export async function setActiveMatchId(matchId) {
    const seq = ++viewLoadSeq;
    const matchState = getMatchState();
    const nextId = matchId ? String(matchId) : null;
    const found = (matchState.matches || []).find((m) => String(m.id) === nextId);

    if (found) {
        applyMatchRecord(found);
    } else {
        matchState.matchId = nextId;
    }

    matchState.matchLineupOverrides = loadSavedOverrides(matchState.gameId, matchState.matchId);
    matchState.substitutionStack = loadSubstitutionStack(matchState.gameId, matchState.matchId);
    matchState.logs = filterLogsForActiveMatch(matchState.logs, matchState.matchId);
    matchState.lastAction = matchState.logs[0] || null;
    renderMatchUI();

    if (matchState.gameId && matchState.matchId) {
        try {
            const stateRes = await apiFetch(
                withClosedEdit(
                    `/api/match/${encodeURIComponent(matchState.gameId)}/state?match_id=${encodeURIComponent(matchState.matchId)}`
                )
            );
            if (seq !== viewLoadSeq) return;

            if (Array.isArray(stateRes?.lineups)) {
                matchState.lineups = stateRes.lineups;
            }
            const rawLogs = Array.isArray(stateRes?.logs)
                ? stateRes.logs
                : (Array.isArray(stateRes?.action_logs) ? stateRes.action_logs : []);
            matchState.logs = mergeRecentLogs(rawLogs, [], matchState.matchId);
            matchState.lastAction = matchState.logs[0] || null;
            renderMatchUI();
        } catch (err) {
            console.warn('Failed to refresh logs for selected match:', err);
        }
    }
}

export async function initMatchView(gameId, preferredMatchId = null) {
    const seq = ++viewLoadSeq;
    const matchState = getMatchState();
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

        if (seq !== viewLoadSeq) return;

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

        if (seq !== viewLoadSeq) return;

        const savedOverrides = loadSavedOverrides(matchState.gameId, matchState.matchId);
        const currentOverrides = isSameGame && matchState.matchLineupOverrides
            ? matchState.matchLineupOverrides
            : {};
        matchState.matchLineupOverrides = {
            ...savedOverrides,
            ...currentOverrides,
        };

        const savedStack = loadSubstitutionStack(matchState.gameId, matchState.matchId);
        const currentStack = isSameGame && Array.isArray(matchState.substitutionStack)
            ? matchState.substitutionStack
            : [];
        matchState.substitutionStack = currentStack.length > 0 ? currentStack : savedStack;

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

function syncTeamSelectors() {
    const matchState = getMatchState();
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
        const nextIdx = Number(leftSel.value) || 0;
        if (nextIdx === matchState.leftTeamIndex) return;
        matchState.leftTeamIndex = nextIdx;
        renderMatchUI();
        try {
            await syncMatchTeamsToBackend(matchState);
        } catch (err) {
            console.error('Left team selector sync failed:', err);
        }
    };

    rightSel.onchange = async () => {
        const nextIdx = Number(rightSel.value) || 0;
        if (nextIdx === matchState.rightTeamIndex) return;
        matchState.rightTeamIndex = nextIdx;
        renderMatchUI();
        try {
            await syncMatchTeamsToBackend(matchState);
        } catch (err) {
            console.error('Right team selector sync failed:', err);
        }
    };
}

function syncMatchSelector() {
    const matchState = getMatchState();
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
        if (matchSel.value && String(matchSel.value) !== String(matchState.matchId || '')) {
            await setActiveMatchId(matchSel.value);
        }
    };
}

export function renderMatchUI() {
    const matchState = getMatchState();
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
    setElementText('scoreLeft', matchState.scoreLeft ?? 0);
    setElementText('scoreRight', matchState.scoreRight ?? 0);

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
        btn.dataset.playerId = String(pl.player_id ?? '');
        btn.addEventListener('click', () => {
            import('./gameplay-controls.js')
                .then((m) => m.openActionModal(pl.player_id, pl.name))
                .catch((err) => console.error('Failed to open action modal:', err));
        });
        container.appendChild(btn);
    });
}

function formatTimeOnly(rawDate) {
    if (!rawDate) {
        return new Date().toLocaleTimeString('ru-RU', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        });
    }

    const str = String(rawDate).trim();
    const parsed = new Date(str);
    if (!Number.isNaN(parsed.getTime())) {
        return parsed.toLocaleTimeString('ru-RU', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        });
    }

    const timeMatch = str.match(/(?:T|\s|^)(\d{1,2}:\d{2})(?::\d{2})?/);
    return timeMatch ? timeMatch[1].padStart(5, '0') : '';
}

function getLogMeta(entry) {
    const details = entry?.details && typeof entry.details === 'object' ? entry.details : {};
    const payload = entry?.payload && typeof entry.payload === 'object' ? entry.payload : {};
    return { details, payload };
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
    const matchState = getMatchState();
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