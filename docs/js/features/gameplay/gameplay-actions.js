import {
    getMatchState,
    renderMatchUI,
    initMatchView,
} from './gameplay-view.js';
import { apiFetch } from '../../core/api.js';
import { escapeHtml, openModal, closeModal } from '../../core/ui.js';

let activeMatchCreationPromise = null;

export function withClosedEditQuery(url) {
    if (!window.ALLOW_CLOSED_EDIT) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}allow_closed_edit=true`;
}

async function createLiveMatchFallback(matchState) {
    if (!matchState?.gameId) return null;
    const teams = Array.isArray(matchState.teams) ? matchState.teams : [];
    const teamAId = teams[0]?.id ?? null;
    const teamBId = teams[1]?.id ?? null;

    try {
        const res = await apiFetch(
            withClosedEditQuery(`/api/match/${encodeURIComponent(String(matchState.gameId))}/ensure-live`),
            {
                method: 'POST',
                body: JSON.stringify({
                    match_status: 'live',
                    team_a_id: teamAId,
                    team_b_id: teamBId,
                }),
            }
        );
        const createdId = res?.match?.id || res?.match_id || null;
        if (createdId) {
            matchState.matchId = String(createdId);
        }
        return matchState.matchId || null;
    } catch (err) {
        console.error('Failed to ensure live match:', err);
        return null;
    }
}

export async function ensureActiveMatchId(matchState) {
    if (!matchState) return null;
    if (matchState.matchId) return String(matchState.matchId);
    if (!activeMatchCreationPromise) {
        activeMatchCreationPromise = createLiveMatchFallback(matchState).finally(() => {
            activeMatchCreationPromise = null;
        });
    }
    return activeMatchCreationPromise;
}

function isSubstitutionAction(action) {
    const raw = typeof action === 'string'
        ? action
        : (action?.title || action?.action_type || action?.name || '');
    const normalized = String(raw).trim().toLowerCase();
    return (
        normalized === 'substitution' ||
        normalized === 'замена' ||
        normalized === 'sub' ||
        normalized.includes('substitut') ||
        normalized.includes('замен')
    );
}

function resolveActionPolarity(actionObj, numW, label) {
    if (numW !== null && !Number.isNaN(numW)) {
        if (numW > 0) return 'pos';
        if (numW < 0) return 'neg';
    }
    const text = String(label || actionObj?.action_type || '').trim();
    if (/\(\s*\+\s*\)|\+\s*$/.test(text)) return 'pos';
    if (/\(\s*-\s*\)|-\s*$/.test(text)) return 'neg';
    return 'neu';
}

function getActionToneClass(polarity) {
    if (polarity === 'pos') return 'action-btn--pos';
    if (polarity === 'neg') return 'action-btn--neg';
    return 'action-btn--neu';
}

function applyActionToneStyle(btn, polarity) {
    if (polarity === 'pos') {
        btn.style.background = 'linear-gradient(135deg, #16a34a, #15803d)';
        btn.style.borderColor = 'var(--app-pos, #4ade80)';
        btn.style.color = '#ffffff';
    } else if (polarity === 'neg') {
        btn.style.background = 'linear-gradient(135deg, #dc2626, #b91c1c)';
        btn.style.borderColor = 'var(--app-neg, #f87171)';
        btn.style.color = '#ffffff';
    }
}

function getActionWeight(a) {
    const rawW = a?.weight ?? a?.action_weight ?? a?.points ?? a?.payload?.weight;
    if (rawW === undefined || rawW === null || rawW === '') return null;
    const numW = Number(rawW);
    return Number.isNaN(numW) ? null : numW;
}

export function openActionModal(playerId, playerName) {
    const nameEl = document.getElementById('actionPlayerName');
    if (nameEl) {
        nameEl.textContent = playerName || '';
    }
    const list = document.getElementById('actionList');
    if (!list) return;
    list.innerHTML = '';

    const matchState = getMatchState();
    const rawActions = Array.isArray(matchState.actions)
        ? matchState.actions.filter((a) => !isSubstitutionAction(a))
        : [];

    const actions = [...rawActions].sort((a, b) => {
        const wa = getActionWeight(a);
        const wb = getActionWeight(b);
        if (wa === null && wb === null) return 0;
        if (wa === null) return 1;
        if (wb === null) return -1;
        return wb - wa;
    });

    if (actions.length === 0) {
        const emptyHint = document.createElement('div');
        emptyHint.className = 'match-empty';
        emptyHint.textContent = 'Нет активностей для этой группы. Добавьте их в Настройках.';
        list.appendChild(emptyHint);
        openModal('actionModal');
        return;
    }

    actions.forEach((a) => {
        const numW = getActionWeight(a);
        const actionLabel = a.title || a.action_type || 'Действие';
        const polarity = resolveActionPolarity(a, numW, actionLabel);
        const toneClass = getActionToneClass(polarity);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `action-btn ${toneClass}`;
        applyActionToneStyle(btn, polarity);

        btn.innerHTML = `<span>${escapeHtml(actionLabel)}</span>`;
        btn.addEventListener('click', () => {
            logAction(playerId, playerName, actionLabel, numW);
            closeModal('actionModal');
        });
        list.appendChild(btn);
    });
    openModal('actionModal');
}

export async function logAction(playerId, playerName, actionType, weight) {
    const matchState = getMatchState();
    if (!matchState?.gameId) return;

    const activeMatchId = matchState.matchId || await ensureActiveMatchId(matchState);
    if (!activeMatchId) {
        console.warn('No active match_id available for logging action');
        return;
    }

    const rawPlayerId = playerId != null && String(playerId).trim() !== ''
        ? String(playerId).trim()
        : null;
    const numericId = rawPlayerId !== null ? Number(rawPlayerId) : NaN;
    const safeActorId =
        rawPlayerId !== null && Number.isSafeInteger(numericId)
            ? numericId
            : null;

    const nowIso = new Date().toISOString();
    const payloadObj = {
        weight,
        player_id: rawPlayerId,
        player_name: playerName || null,
        match_id: String(activeMatchId),
        created_at: nowIso,
    };

    try {
        const res = await apiFetch(withClosedEditQuery('/api/match/logs'), {
            method: 'POST',
            body: JSON.stringify({
                game_id: String(matchState.gameId),
                match_id: String(activeMatchId),
                action_id: null,
                player_id: rawPlayerId,
                action_type: actionType,
                actor_id: safeActorId,
                payload: payloadObj,
            }),
        });

        const savedLog = res?.action_log || {
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            match_id: String(activeMatchId),
            action_type: actionType,
            actor_id: safeActorId,
            player_id: rawPlayerId,
            payload: payloadObj,
            created_at: nowIso,
        };

        matchState.lastAction = savedLog;
        matchState.logs = [savedLog, ...(Array.isArray(matchState.logs) ? matchState.logs : [])].slice(0, 3);

        if (typeof initMatchView === 'function') {
            await initMatchView(matchState.gameId, activeMatchId);
        } else {
            renderMatchUI();
        }
    } catch (err) {
        console.error('Log action failed:', err);
    }
}