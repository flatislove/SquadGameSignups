import { apiFetch } from '../core/api.js';

const STORAGE_PREFIX = 'match_lineup_overrides_v1';

let matchState = {
    gameId: null,
    matchId: null,
    chatId: null,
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
    activeSide: null
};

function getOverridesStorageKey(gameId, matchId) {
    return `${STORAGE_PREFIX}:${String(gameId || '')}:${String(matchId || 'active')}`;
}

export function loadSavedOverrides(gameId, matchId) {
    if (!gameId) return {};
    try {
        const raw = sessionStorage.getItem(getOverridesStorageKey(gameId, matchId));
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') return parsed;
        }
        if (matchId) {
            const fallbackRaw = sessionStorage.getItem(getOverridesStorageKey(gameId, 'active'));
            if (fallbackRaw) {
                const parsed = JSON.parse(fallbackRaw);
                if (parsed && typeof parsed === 'object') return parsed;
            }
        }
    } catch (_) {}
    return {};
}

export function persistOverrides(state) {
    if (!state?.gameId) return;
    const data = JSON.stringify(state.matchLineupOverrides || {});
    try {
        sessionStorage.setItem(getOverridesStorageKey(state.gameId, state.matchId), data);
        sessionStorage.setItem(getOverridesStorageKey(state.gameId, 'active'), data);
    } catch (_) {}
}

export function clearPersistedOverrides(gameId, matchId) {
    if (!gameId) return;
    try {
        sessionStorage.removeItem(getOverridesStorageKey(gameId, matchId));
        sessionStorage.removeItem(getOverridesStorageKey(gameId, 'active'));
    } catch (_) {}
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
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

function getEffectiveLineups() {
    const base = Array.isArray(matchState.lineups) ? matchState.lineups : [];
    const overrides = matchState.matchLineupOverrides && typeof matchState.matchLineupOverrides === 'object'
        ? matchState.matchLineupOverrides
        : {};

    return base.map((item) => {
        const pid = item.player_id != null ? String(item.player_id) : '';
        if (pid && overrides[pid]) {
            return {
                ...item,
                player_id: overrides[pid].player_id,
                player_name: overrides[pid].player_name || item.player_name,
            };
        }
        return item;
    });
}

function findPlayerNameById(playerId) {
    if (playerId == null || String(playerId).trim() === '') return '';
    const pidStr = String(playerId);
    const effective = getEffectiveLineups();
    const lineupMatch = effective.find(
        l => l.player_id != null && String(l.player_id) === pidStr
    );
    const signupMatch = (matchState.signups || []).find(
        s => (s.player_id != null && String(s.player_id) === pidStr) ||
             (s.id != null && String(s.id) === pidStr) ||
             (s.user_id != null && String(s.user_id) === pidStr) ||
             (s.player?.id != null && String(s.player.id) === pidStr)
    );
    if (signupMatch) {
        return resolvePlayerName(signupMatch, pidStr);
    }
    return lineupMatch?.player_name || '';
}

function findActionTitleById(actionId) {
    if (actionId == null || String(actionId).trim() === '') return '';
    const aidStr = String(actionId);
    const found = (matchState.actions || []).find(a => a.id != null && String(a.id) === aidStr);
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
    const matched = list.filter(item => item && item.match_id != null && String(item.match_id) === targetId);
    return matched.length > 0 ? matched : list;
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
        if (result.length >= 3) break;
    }
    return result;
}

function formatTimeOnly(rawDate) {
    if (!rawDate) {
        return new Date().toTimeString().slice(0, 8);
    }

    const str = String(rawDate).trim();
    const parsed = new Date(str);
    if (!Number.isNaN(parsed.getTime())) {
        return parsed.toTimeString().slice(0, 8);
    }

    const timeMatch = str.match(/(?:T|\s|^)(\d{2}:\d{2}(?::\d{2})?)/);
    return timeMatch ? timeMatch[1] : '';
}

function applyMatchRecord(matchObj) {
    if (!matchObj) {
        matchState.matchId = null;
        matchState.scoreLeft = 0;
        matchState.scoreRight = 0;
        matchState.status = 'idle';
        return;
    }
    matchState.matchId = matchObj.id ?? null;
    matchState.scoreLeft = matchObj.team_a_score ?? matchObj.left_score ?? 0;
    matchState.scoreRight = matchObj.team_b_score ?? matchObj.right_score ?? 0;
    matchState.status = matchObj.match_status || matchObj.status || 'live';

    if (matchObj.team_a_id) {
        const idxA = matchState.teams.findIndex(t => String(t.id) === String(matchObj.team_a_id));
        if (idxA >= 0) matchState.leftTeamIndex = idxA;
    }
    if (matchObj.team_b_id) {
        const idxB = matchState.teams.findIndex(t => String(t.id) === String(matchObj.team_b_id));
        if (idxB >= 0) matchState.rightTeamIndex = idxB;
    }
}

export async function createNewMatchForCurrentTeams(state = matchState) {
    if (!state?.gameId) return null;
    const leftTeam = state.teams?.[state.leftTeamIndex] || state.teams?.[0];
    const rightTeam = state.teams?.[state.rightTeamIndex] || state.teams?.[1];
    if (!leftTeam?.id || !rightTeam?.id || String(leftTeam.id) === String(rightTeam.id)) {
        return null;
    }

    const existingMatches = Array.isArray(state.matches) ? state.matches : [];
    const nextOrder = existingMatches.length + 1;

    const created = await apiFetch('/api/match/matches', {
        method: 'POST',
        body: JSON.stringify({
            game_id: String(state.gameId),
            team_a_id: String(leftTeam.id),
            team_b_id: String(rightTeam.id),
            match_order: nextOrder,
            set_number: 1,
        }),
    });

    const createdMatch = created?.match || null;
    if (!createdMatch?.id) return null;

    state.matches = [...existingMatches, createdMatch];
    applyMatchRecord(createdMatch);
    persistOverrides(state);
    return state.matchId;
}

export function setActiveMatchId(matchId) {
    const found = (matchState.matches || []).find(m => String(m.id) === String(matchId));
    if (found) {
        applyMatchRecord(found);
    } else {
        matchState.matchId = matchId || null;
    }
    renderMatchUI();
}

export function getMatchState() {
    return matchState;
}

export async function initMatchView(gameId) {
    const isSameGame = String(matchState.gameId) === String(gameId);
    matchState.gameId = gameId;
    const titleEl = document.getElementById('matchGameTitle');
    if (titleEl) titleEl.textContent = 'Загрузка...';

    try {
        const [stateRes, statusRes] = await Promise.all([
            apiFetch(`/api/match/${encodeURIComponent(gameId)}/state`),
            apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`).catch(() => ({}))
        ]);

        const gameObj = statusRes?.game || stateRes?.game || {};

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

        const currentSelected = matchState.matchId
            ? matches.find(m => String(m.id) === String(matchState.matchId))
            : null;
        const liveMatch = matches.find(m => (m.match_status || m.status) === 'live');
        const chosenMatch = currentSelected || liveMatch || null;

        if (chosenMatch) {
            applyMatchRecord(chosenMatch);
        } else {
            matchState.matchId = null;
            matchState.scoreLeft = 0;
            matchState.scoreRight = 0;
            matchState.status = 'idle';
            try {
                await createNewMatchForCurrentTeams(matchState);
            } catch (createErr) {
                console.warn('Auto-create match on view init skipped/failed:', createErr);
            }
        }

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

        const saved = loadSavedOverrides(matchState.gameId, matchState.matchId);
        matchState.matchLineupOverrides = Object.keys(saved).length > 0
            ? saved
            : (isSameGame ? (matchState.matchLineupOverrides || {}) : {});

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

    return getEffectiveLineups()
        .filter(l => l.team_id != null && String(l.team_id) === targetTeamId)
        .map(l => {
            const pidStr = l.player_id != null ? String(l.player_id) : '';
            const p = matchState.signups.find(
                s => (s.player_id != null && String(s.player_id) === pidStr) ||
                     (s.id != null && String(s.id) === pidStr) ||
                     (s.user_id != null && String(s.user_id) === pidStr) ||
                     (s.player?.id != null && String(s.player.id) === pidStr)
            );
            return {
                ...l,
                name: l.player_name || resolvePlayerName(p, l.player_id)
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

    leftSel.onchange = () => {
        matchState.leftTeamIndex = Number(leftSel.value) || 0;
        renderMatchUI();
    };
    rightSel.onchange = () => {
        matchState.rightTeamIndex = Number(rightSel.value) || 0;
        renderMatchUI();
    };
}

export function renderMatchUI() {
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
        container.innerHTML = '<div class="match-empty" style="font-size: 15px; text-align: center;">Нет игроков</div>';
        return;
    }
    players.forEach(pl => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'match-player-btn';
        btn.style.display = 'block';
        btn.style.width = '100%';
        btn.style.boxSizing = 'border-box';
        btn.style.textAlign = 'center';
        btn.style.fontSize = '17px';
        btn.style.fontWeight = '700';
        btn.style.padding = '12px 12px';
        btn.style.borderRadius = '10px';
        btn.style.border = '1px solid rgba(255, 255, 255, 0.12)';
        btn.style.background = 'rgba(255, 255, 255, 0.06)';
        btn.style.color = 'var(--tg-theme-text-color, #ffffff)';
        btn.style.boxShadow = '0 2px 6px rgba(0, 0, 0, 0.22)';
        btn.style.cursor = 'pointer';
        btn.textContent = pl.name;
        btn.dataset.playerId = pl.player_id;
        btn.addEventListener('click', () => {
            import('./match-controls.js').then(m => m.openActionModal(pl.player_id, pl.name));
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
        container.innerHTML = `<div class="match-empty" style="text-align: left; padding: 4px 2px;">Лог пуст (match: ${escapeHtml(String(matchState.matchId || 'none'))})</div>`;
        return;
    }

    const entries = sourceLogs
        .map(formatLogEntry)
        .filter(Boolean)
        .slice(0, 3);

    if (entries.length === 0) {
        const preview = escapeHtml(JSON.stringify(sourceLogs[0]).slice(0, 140));
        container.innerHTML = `<div class="match-empty" style="text-align: left; padding: 4px 2px; font-size: 12px;">Не распарсился лог: ${preview}</div>`;
        return;
    }

    container.innerHTML = entries
        .map((label, idx) => {
            const borderStyle = idx < entries.length - 1
                ? 'border-bottom: 1px solid rgba(255,255,255,0.08);'
                : '';
            return `<div style="padding: 4px 2px; ${borderStyle} font-size: 14px; font-weight: 500; line-height: 1.3; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(label)}</div>`;
        })
        .join('');
}