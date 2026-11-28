import { apiFetch } from '../core/api.js';

let matchState = {
    gameId: null,
    matchId: null,
    chatId: null,
    teams: [],
    lineups: [],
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

function findPlayerNameById(playerId) {
    if (playerId == null) return '';
    const pidStr = String(playerId);
    const lineupMatch = (matchState.lineups || []).find(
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

export function getMatchState() {
    return matchState;
}

export async function initMatchView(gameId) {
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

        const rawLogs = Array.isArray(stateRes?.logs)
            ? stateRes.logs
            : (Array.isArray(stateRes?.action_logs) ? stateRes.action_logs : []);

        matchState.lastAction = stateRes?.last_action || rawLogs[0] || null;
        matchState.logs = rawLogs.length > 0
            ? rawLogs
            : (matchState.lastAction ? [matchState.lastAction] : []);

        const roster =
            statusRes?.signups ||
            statusRes?.players ||
            statusRes?.confirmed_players ||
            stateRes?.players ||
            [];
        matchState.signups = Array.isArray(roster) ? roster : [];

        matchState.chatId = gameObj.group_id ?? gameObj.chatId ?? gameObj.chat_id ?? null;

        matchState.leftTeamIndex = 0;
        matchState.rightTeamIndex = matchState.teams.length > 1 ? 1 : 0;

        const matches = Array.isArray(stateRes?.matches) ? stateRes.matches : [];
        const liveMatch = matches.find(m => m.status === 'live') || matches[0];
        if (liveMatch) {
            matchState.matchId = liveMatch.id;
            matchState.scoreLeft = liveMatch.left_score || 0;
            matchState.scoreRight = liveMatch.right_score || 0;
            matchState.status = liveMatch.status || 'live';
        } else {
            const leftTeam = matchState.teams[0] || null;
            const rightTeam = matchState.teams[1] || null;

            if (leftTeam?.id && rightTeam?.id) {
                const createRes = await apiFetch('/api/match/matches', {
                    method: 'POST',
                    body: JSON.stringify({
                        game_id: gameId,
                        left_team_id: leftTeam.id,
                        right_team_id: rightTeam.id
                    })
                });
                matchState.matchId = createRes?.match?.id || null;
            } else {
                matchState.matchId = null;
            }

            matchState.scoreLeft = 0;
            matchState.scoreRight = 0;
            matchState.status = 'live';
        }

        if (titleEl) {
            titleEl.textContent = gameObj.title || gameObj.name || gameObj.loc_name || 'Игра';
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

    return matchState.lineups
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
                name: resolvePlayerName(p, l.player_id)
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

    const leftTeam = matchState.teams[matchState.leftTeamIndex] || matchState.teams[0] || { id: '', name: 'Команда слева' };
    const rightTeam = matchState.teams[matchState.rightTeamIndex] || matchState.teams[1] || { id: '', name: 'Команда справа' };

    const leftName = leftTeam.name || 'Команда слева';
    const rightName = rightTeam.name || 'Команда справа';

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
    players.forEach(pl => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'match-player-btn';
        btn.style.display = 'block';
        btn.style.width = '100%';
        btn.style.boxSizing = 'border-box';
        btn.style.textAlign = 'left';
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
    const payload = act.payload && typeof act.payload === 'object' ? act.payload : {};
    const playerName =
        payload.player_name ||
        act.player_name ||
        findPlayerNameById(payload.player_id || act.actor_id) ||
        '';
    const actionLabel = act.description || act.action_type || act.title || '';
    const weight = payload.weight ?? act.weight;
    const weightPart = weight !== undefined && weight !== null && weight !== '' ? ` (${weight})` : '';

    if (playerName && actionLabel) {
        return `${playerName}: ${actionLabel}${weightPart}`;
    }
    return `${actionLabel || playerName}${weightPart}`.trim();
}

function renderLog() {
    const container = document.getElementById('matchLogList');
    if (!container) return;

    const sourceLogs = Array.isArray(matchState.logs) && matchState.logs.length > 0
        ? matchState.logs
        : (matchState.lastAction ? [matchState.lastAction] : []);

    const entries = sourceLogs
        .map(formatLogEntry)
        .filter(Boolean);

    if (entries.length === 0) {
        container.innerHTML = '<div class="match-empty">Лог действий пуст</div>';
        return;
    }

    container.innerHTML = entries
        .map(label => `<div style="padding: 2px 0; border-bottom: 1px solid rgba(128,128,128,0.12);">${escapeHtml(label)}</div>`)
        .join('');
}