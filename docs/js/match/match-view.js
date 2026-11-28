import { apiFetch } from '../core/api.js';

let matchState = {
    gameId: null,
    matchId: null,
    chatId: null,
    teams: [],
    lineups: [],
    actions: [],
    signups: [],
    leftTeamIndex: 0,
    rightTeamIndex: 1,
    scoreLeft: 0,
    scoreRight: 0,
    status: 'live',
    activeSide: null
};

function resolvePlayerName(signup, fallbackPlayerId) {
    if (!signup) return `Игрок ${fallbackPlayerId}`;
    const nested = signup.user || {};
    return (
        signup.user_name ||
        signup.name ||
        signup.first_name ||
        signup.username ||
        nested.first_name ||
        nested.username ||
        `Игрок ${signup.user_id ?? fallbackPlayerId}`
    );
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
            apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`)
        ]);

        const gameObj = statusRes?.game || {};

        matchState.teams = Array.isArray(stateRes?.teams) ? stateRes.teams : [];
        matchState.lineups = Array.isArray(stateRes?.lineups) ? stateRes.lineups : [];
        matchState.actions = Array.isArray(stateRes?.actions) ? stateRes.actions : [];
        matchState.signups = Array.isArray(statusRes?.signups) ? statusRes.signups : [];
        matchState.chatId = gameObj.group_id ?? gameObj.chatId ?? gameObj.chat_id ?? null;

        matchState.leftTeamIndex = 0;
        matchState.rightTeamIndex = matchState.teams.length > 1 ? 1 : 0;

        const matches = Array.isArray(stateRes?.matches) ? stateRes.matches : [];
        const liveMatch = matches.find(m => m.status === 'live');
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
                s => (s.user_id != null && String(s.user_id) === pidStr) ||
                     (s.player_id != null && String(s.player_id) === pidStr)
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
        .map((t, idx) => `<option value="${idx}">${t.name || `Команда ${idx + 1}`}</option>`)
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
        btn.textContent = pl.name;
        btn.dataset.playerId = pl.player_id;
        btn.addEventListener('click', () => {
            import('./match-controls.js').then(m => m.openActionModal(pl.player_id, pl.name));
        });
        container.appendChild(btn);
    });
}

function renderLog() {
    const container = document.getElementById('matchLogList');
    if (!container) return;

    const validEntries = (matchState.actions || [])
        .filter(act => act && typeof act === 'object' && (act.description || act.action_type))
        .map(act => String(act.description || act.action_type).trim())
        .filter(Boolean);

    if (validEntries.length === 0) {
        container.innerHTML = '<div class="match-empty">Лог действий пуст</div>';
        return;
    }

    container.innerHTML = validEntries
        .slice()
        .reverse()
        .map(label => `<div style="padding: 2px 0; border-bottom: 1px solid rgba(128,128,128,0.12);">${label}</div>`)
        .join('');
}