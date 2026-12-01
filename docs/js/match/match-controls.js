import {
    getMatchState,
    renderMatchUI,
    getLineupForTeam,
    initMatchView,
    clearPersistedOverrides,
    createNewMatchForCurrentTeams,
    applySubstitutionOverride,
} from './match-view.js';
import { apiFetch } from '../core/api.js';
import { escapeHtml, openModal, closeModal } from '../core/ui.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SWIPE_THRESHOLD_PX = 25;
const SWIPE_ANIM_DURATION_MS = 300;
const FINISH_MODAL_CLOSE_DELAY_MS = 900;

let swipeAndModalsInitialized = false;
let currentControlsCallbacks = {};
let activeMatchCreationPromise = null;
let isUndoing = false;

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

function withClosedEditQuery(url) {
    if (!window.ALLOW_CLOSED_EDIT) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}allow_closed_edit=true`;
}

function isScoreboardActive(matchState) {
    if (!matchState) return true;
    if (matchState.useScoreboard === false) return false;
    if (matchState.showScoreOnScreen === false) return false;
    return true;
}

function extractSignupPlayerId(signup) {
    const candidates = [
        signup?.player_id,
        signup?.player?.id,
        signup?.user?.player_id,
        signup?.id,
        signup?.user_id,
    ];
    for (const c of candidates) {
        if (c != null && String(c).trim() !== '') {
            return String(c);
        }
    }
    return '';
}

function getPlayerLabel(signup) {
    const u = signup?.user || {};
    const p = signup?.player || {};
    return (
        signup?.user_name ||
        signup?.player_name ||
        signup?.name ||
        signup?.first_name ||
        signup?.username ||
        p.name ||
        u.first_name ||
        u.username ||
        `Игрок ${extractSignupPlayerId(signup)}`
    );
}

function setFinishStatusIndicator(state, text) {
    const box = document.getElementById('finishStatusBadge');
    const icon = document.getElementById('finishStatusIcon');
    const label = document.getElementById('finishStatusText');
    if (!box || !icon || !label) return;

    box.classList.remove('is-success', 'is-error');

    if (!state) {
        box.style.display = 'none';
        label.textContent = '';
        return;
    }

    box.style.display = 'flex';
    label.textContent = text;

    if (state === 'success') {
        box.classList.add('is-success');
        icon.textContent = '✓';
    } else {
        box.classList.add('is-error');
        icon.textContent = '✕';
    }
}

function isConflictError(err) {
    if (!err) return false;
    if (err.status === 409 || err.statusCode === 409) return true;
    const msg = String(err.message || err.detail || '');
    return msg.includes('409') || /conflict|closed|cancelled/i.test(msg);
}

export function initMatchControls(callbacksOrViewSetter = {}) {
    if (typeof callbacksOrViewSetter === 'function') {
        currentControlsCallbacks = { setActiveView: callbacksOrViewSetter };
    } else if (callbacksOrViewSetter && typeof callbacksOrViewSetter === 'object') {
        currentControlsCallbacks = { ...currentControlsCallbacks, ...callbacksOrViewSetter };
    }

    const backBtn = document.getElementById('matchBackBtn');
    if (backBtn && !backBtn.dataset.boundByControls) {
        backBtn.dataset.boundByControls = 'true';
        backBtn.addEventListener('click', () => {
            if (typeof currentControlsCallbacks.setActiveView === 'function') {
                currentControlsCallbacks.setActiveView('signup');
            }
        });
    }

    ['Left', 'Right'].forEach((side) => {
        const btn = document.getElementById(`btnTeamName${side}`);
        if (!btn || btn.dataset.bound) return;
        btn.dataset.bound = 'true';
        btn.addEventListener('click', () => {
            const matchState = getMatchState();
            matchState.activeSide = side;
            const select = document.getElementById('teamChangeSelect');
            if (select) {
                select.innerHTML = '';
                const currentTeam = side === 'Left'
                    ? matchState.teams?.[matchState.leftTeamIndex]
                    : matchState.teams?.[matchState.rightTeamIndex];
                (matchState.teams || []).forEach((t) => {
                    const opt = document.createElement('option');
                    opt.value = String(t.id);
                    opt.textContent = t.name || 'Команда';
                    if (currentTeam && String(t.id) === String(currentTeam.id)) {
                        opt.selected = true;
                    }
                    select.appendChild(opt);
                });
            }
            openModal('teamChangeModal');
        });
    });

    const teamChangeConfirmBtn = document.getElementById('teamChangeConfirm');
    if (teamChangeConfirmBtn && !teamChangeConfirmBtn.dataset.bound) {
        teamChangeConfirmBtn.dataset.bound = 'true';
        teamChangeConfirmBtn.addEventListener('click', async () => {
            const select = document.getElementById('teamChangeSelect');
            const newTeamId = select?.value;
            const matchState = getMatchState();
            if (!newTeamId || !matchState.activeSide) return;

            const teamIdx = (matchState.teams || []).findIndex((t) => String(t.id) === String(newTeamId));
            if (teamIdx < 0) return;

            if (matchState.activeSide === 'Left') {
                matchState.leftTeamIndex = teamIdx;
            } else {
                matchState.rightTeamIndex = teamIdx;
            }

            const leftTeam = matchState.teams?.[matchState.leftTeamIndex];
            const rightTeam = matchState.teams?.[matchState.rightTeamIndex];

            renderMatchUI();
            closeModal('teamChangeModal');

            if (matchState.matchId && leftTeam?.id && rightTeam?.id && String(leftTeam.id) !== String(rightTeam.id)) {
                try {
                    const updated = await apiFetch(
                        withClosedEditQuery(`/api/match/matches/${encodeURIComponent(matchState.matchId)}/score`),
                        {
                            method: 'PATCH',
                            body: JSON.stringify({
                                team_a_id: String(leftTeam.id),
                                team_b_id: String(rightTeam.id),
                                team_a_score: matchState.scoreLeft ?? 0,
                                team_b_score: matchState.scoreRight ?? 0,
                                match_status: matchState.status || 'live',
                                show_score_on_screen: isScoreboardActive(matchState),
                                spawn_next_match: false,
                            }),
                        }
                    );
                    if (updated?.match) {
                        matchState.matches = (matchState.matches || []).map((m) =>
                            String(m.id) === String(matchState.matchId) ? updated.match : m
                        );
                    }
                } catch (err) {
                    if (isConflictError(err)) {
                        console.warn('Match or game is locked (409 Conflict):', err);
                    } else {
                        console.error('Team side sync failed:', err);
                    }
                }
            }
        });
    }

    const swapLeftBtn = document.getElementById('btnSwapTeamLeft') || document.getElementById('btnSubTeamLeft');
    const swapRightBtn = document.getElementById('btnSwapTeamRight') || document.getElementById('btnSubTeamRight');

    if (swapLeftBtn && !swapLeftBtn.dataset.bound) {
        swapLeftBtn.dataset.bound = 'true';
        swapLeftBtn.addEventListener('click', () => openReplaceModal('Left'));
    }
    if (swapRightBtn && !swapRightBtn.dataset.bound) {
        swapRightBtn.dataset.bound = 'true';
        swapRightBtn.addEventListener('click', () => openReplaceModal('Right'));
    }

    const undoBtn = document.getElementById('btnUndoAction');
    if (undoBtn && !undoBtn.dataset.bound) {
        undoBtn.dataset.bound = 'true';
        undoBtn.addEventListener('click', async () => {
            if (isUndoing) return;
            const matchState = getMatchState();
            if (!matchState.gameId) return;
            isUndoing = true;
            undoBtn.disabled = true;
            try {
                const matchQuery = matchState.matchId
                    ? `&match_id=${encodeURIComponent(matchState.matchId)}`
                    : '';
                await apiFetch(
                    withClosedEditQuery(`/api/match/logs/undo?game_id=${encodeURIComponent(matchState.gameId)}${matchQuery}`),
                    { method: 'POST' }
                );
                matchState.logs = (matchState.logs || []).slice(1);
                matchState.lastAction = matchState.logs[0] || null;
                if (typeof initMatchView === 'function') {
                    await initMatchView(matchState.gameId, matchState.matchId);
                } else {
                    renderMatchUI();
                }
            } catch (err) {
                if (isConflictError(err)) {
                    console.warn('Undo blocked by game/match state (409 Conflict):', err);
                } else {
                    console.error('Undo failed:', err);
                }
            } finally {
                isUndoing = false;
                undoBtn.disabled = false;
            }
        });
    }

    const finishBtn = document.getElementById('btnFinishMatch');
    if (finishBtn && !finishBtn.dataset.bound) {
        finishBtn.dataset.bound = 'true';
        finishBtn.addEventListener('click', () => {
            const matchState = getMatchState();
            const leftTeam = matchState.teams?.[matchState.leftTeamIndex] || matchState.teams?.[0];
            const rightTeam = matchState.teams?.[matchState.rightTeamIndex] || matchState.teams?.[1];
            const leftInput = document.getElementById('finishScoreLeft');
            const rightInput = document.getElementById('finishScoreRight');
            const leftNameEl = document.getElementById('finishTeamLeftName');
            const rightNameEl = document.getElementById('finishTeamRightName');

            if (leftNameEl) leftNameEl.textContent = leftTeam?.name || 'Команда 1';
            if (rightNameEl) rightNameEl.textContent = rightTeam?.name || 'Команда 2';
            if (leftInput) leftInput.value = matchState.scoreLeft ?? 0;
            if (rightInput) rightInput.value = matchState.scoreRight ?? 0;
            setFinishStatusIndicator(null, '');
            openModal('finishMatchModal');
        });
    }

    const finishConfirmBtn = document.getElementById('finishConfirm');
    if (finishConfirmBtn && !finishConfirmBtn.dataset.bound) {
        finishConfirmBtn.dataset.bound = 'true';
        finishConfirmBtn.addEventListener('click', async () => {
            const leftScore = Math.max(0, parseInt(document.getElementById('finishScoreLeft')?.value, 10) || 0);
            const rightScore = Math.max(0, parseInt(document.getElementById('finishScoreRight')?.value, 10) || 0);
            const matchState = getMatchState();

            finishConfirmBtn.disabled = true;
            setFinishStatusIndicator(null, '');

            try {
                const activeMatchId = matchState.matchId || await ensureActiveMatchId(matchState);
                let nextMatch = null;

                if (activeMatchId) {
                    const finishRes = await apiFetch(
                        withClosedEditQuery(`/api/match/matches/${encodeURIComponent(activeMatchId)}/finish`),
                        {
                            method: 'POST',
                            body: JSON.stringify({
                                team_a_score: leftScore,
                                team_b_score: rightScore,
                                spawn_next_match: true,
                                show_score_on_screen: isScoreboardActive(matchState),
                            }),
                        }
                    );
                    nextMatch = finishRes?.next_match || null;
                    matchState.matches = (matchState.matches || []).map((m) =>
                        String(m.id) === String(activeMatchId)
                            ? { ...m, team_a_score: leftScore, team_b_score: rightScore, match_status: 'finished' }
                            : m
                    );
                }

                setFinishStatusIndicator('success', 'Матч завершён');

                clearPersistedOverrides(matchState.gameId, activeMatchId);
                matchState.matchId = null;
                matchState.scoreLeft = 0;
                matchState.scoreRight = 0;
                matchState.status = 'idle';
                matchState.matchLineupOverrides = {};
                matchState.logs = [];
                matchState.lastAction = null;

                if (nextMatch?.id) {
                    matchState.matches = [...(matchState.matches || []), nextMatch];
                    matchState.matchId = nextMatch.id;
                    matchState.status = nextMatch.match_status || 'live';
                    matchState.showScoreOnScreen = nextMatch.show_score_on_screen !== false;
                    window.CURRENT_MATCH_ID = String(nextMatch.id);
                } else {
                    await createNewMatchForCurrentTeams(matchState, { matchStatus: 'live' });
                }

                renderMatchUI();

                if (typeof currentControlsCallbacks.onMatchFinished === 'function') {
                    await currentControlsCallbacks.onMatchFinished(nextMatch);
                }

                setTimeout(() => {
                    closeModal('finishMatchModal');
                    setFinishStatusIndicator(null, '');
                }, FINISH_MODAL_CLOSE_DELAY_MS);
            } catch (err) {
                console.error('Finish failed:', err);
                const errText = isConflictError(err)
                    ? 'Игра закрыта или матч уже завершён (409)'
                    : 'Ошибка сохранения. Повторите отправку';
                setFinishStatusIndicator('error', errText);
            } finally {
                finishConfirmBtn.disabled = false;
            }
        });
    }

    initMatchSwipeAndModals();
}

export function initMatchSwipeAndModals() {
    if (swipeAndModalsInitialized) return;
    swipeAndModalsInitialized = true;

    const replaceConfirmBtn = document.getElementById('replacePlayerConfirm');
    replaceConfirmBtn?.addEventListener('click', async () => {
        if (replaceConfirmBtn.disabled) return;
        const outSelect = document.getElementById('replaceOutSelect');
        const inSelect = document.getElementById('replaceInSelect');
        const fullSetCheckbox = document.getElementById('replacePlayedFullSet');
        const outId = outSelect?.value;
        const inId = inSelect?.value;
        const inName = inSelect?.selectedOptions?.[0]?.textContent || '';
        const playedFullSet = Boolean(fullSetCheckbox?.checked);
        const matchState = getMatchState();
        if (!outId || !inId) return;

        replaceConfirmBtn.disabled = true;
        try {
            const sideIdx = matchState.activeSide === 'Right'
                ? matchState.rightTeamIndex
                : matchState.leftTeamIndex;
            const teamId = matchState.teams?.[sideIdx]?.id;

            applySubstitutionOverride({
                teamId,
                outPlayerId: outId,
                inPlayerId: inId,
                inPlayerName: inName,
                playedFullSet,
            });

            closeModal('replacePlayerModal');
            if (fullSetCheckbox) fullSetCheckbox.checked = false;

            const activeMatchId = matchState.matchId || await ensureActiveMatchId(matchState);

            if (matchState.gameId && activeMatchId && teamId) {
                try {
                    await apiFetch(withClosedEditQuery('/api/match/substitutions'), {
                        method: 'POST',
                        body: JSON.stringify({
                            game_id: String(matchState.gameId),
                            match_id: String(activeMatchId),
                            team_id: String(teamId),
                            starter_player_id: String(outId),
                            substitute_player_id: String(inId),
                            played_full_set: playedFullSet,
                        }),
                    });
                } catch (err) {
                    console.error('Substitution sync failed:', err);
                }
            }

            if (typeof initMatchView === 'function' && matchState.gameId) {
                await initMatchView(matchState.gameId, activeMatchId || matchState.matchId);
            } else {
                renderMatchUI();
            }
        } finally {
            replaceConfirmBtn.disabled = false;
        }
    });

    let touchStartX = 0;
    let touchStartY = 0;

    [
        { blockId: 'scoreBlockLeft', digitId: 'scoreLeft', isLeft: true },
        { blockId: 'scoreBlockRight', digitId: 'scoreRight', isLeft: false },
    ].forEach(({ blockId, digitId, isLeft }) => {
        const swipeEl = document.getElementById(blockId) || document.getElementById(digitId);
        const animEl = document.getElementById(digitId) || swipeEl;

        swipeEl?.addEventListener(
            'touchstart',
            (e) => {
                if (e.touches && e.touches[0]) {
                    touchStartX = e.touches[0].clientX;
                    touchStartY = e.touches[0].clientY;
                }
            },
            { passive: true }
        );

        swipeEl?.addEventListener('touchend', (e) => {
            if (!e.changedTouches || !e.changedTouches[0]) return;
            const touchEndX = e.changedTouches[0].clientX;
            const touchEndY = e.changedTouches[0].clientY;
            const dx = touchEndX - touchStartX;
            const dy = touchEndY - touchStartY;

            if (Math.abs(dx) > SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy)) {
                const delta = dx > 0 ? 1 : -1;
                animEl?.classList.add('swipe-anim');
                setTimeout(() => animEl?.classList.remove('swipe-anim'), SWIPE_ANIM_DURATION_MS);
                updateScore(isLeft, delta);
            }
        });
    });

    document.getElementById('actionCancel')?.addEventListener('click', () => closeModal('actionModal'));
    document.getElementById('replacePlayerCancel')?.addEventListener('click', () => closeModal('replacePlayerModal'));
    document.getElementById('teamChangeCancel')?.addEventListener('click', () => closeModal('teamChangeModal'));
    document.getElementById('finishCancel')?.addEventListener('click', () => {
        setFinishStatusIndicator(null, '');
        closeModal('finishMatchModal');
    });

    document.querySelectorAll('.modal').forEach((modal) => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                if (modal.id === 'finishMatchModal') setFinishStatusIndicator(null, '');
                closeModal(modal);
            }
        });
    });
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
        btn.style.borderColor = '#22c55e';
        btn.style.color = '#ffffff';
    } else if (polarity === 'neg') {
        btn.style.background = 'linear-gradient(135deg, #dc2626, #b91c1c)';
        btn.style.borderColor = '#ef4444';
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

    const actions = rawActions.sort((a, b) => {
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

async function logAction(playerId, playerName, actionType, weight) {
    const matchState = getMatchState();
    if (!matchState.gameId) return;

    const activeMatchId = matchState.matchId || await ensureActiveMatchId(matchState);
    if (!activeMatchId) {
        console.warn('No active match_id available for logging action');
        return;
    }

    const numericId = Number(playerId);
    const safeActorId =
        playerId != null && String(playerId).trim() !== '' && Number.isSafeInteger(numericId)
            ? numericId
            : null;

    const nowIso = new Date().toISOString();
    const payloadObj = {
        weight,
        player_id: playerId != null ? String(playerId) : null,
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

export function openReplaceModal(side) {
    const matchState = getMatchState();
    const sideIdx = side === 'Right' ? matchState.rightTeamIndex : matchState.leftTeamIndex;
    const teamId = matchState.teams?.[sideIdx]?.id;
    const teamPlayers = typeof getLineupForTeam === 'function' ? getLineupForTeam(teamId) : [];

    const outSelect = document.getElementById('replaceOutSelect');
    const inSelect = document.getElementById('replaceInSelect');
    if (outSelect) outSelect.innerHTML = '';
    if (inSelect) inSelect.innerHTML = '';

    teamPlayers.forEach((pl) => {
        const opt = document.createElement('option');
        opt.value = String(pl.player_id);
        opt.textContent = pl.name;
        outSelect?.appendChild(opt);
    });

    const teamPlayerIds = new Set(
        teamPlayers
            .filter((pl) => pl.player_id != null)
            .map((pl) => String(pl.player_id))
    );

    const candidateMap = new Map();

    (matchState.lineups || []).forEach((l) => {
        const pid = l.player_id != null ? String(l.player_id) : '';
        if (!pid || teamPlayerIds.has(pid) || candidateMap.has(pid)) return;
        const signupMatch = (matchState.signups || []).find(
            (s) => extractSignupPlayerId(s) === pid ||
                   (s.user_id != null && String(s.user_id) === pid) ||
                   (s.id != null && String(s.id) === pid)
        );
        const label = signupMatch ? getPlayerLabel(signupMatch) : (l.player_name || `Игрок ${pid}`);
        candidateMap.set(pid, label);
    });

    (matchState.signups || []).forEach((s) => {
        const pid = extractSignupPlayerId(s);
        if (!pid) return;
        const uid = s.user_id != null ? String(s.user_id) : '';
        if (teamPlayerIds.has(pid) || (uid && teamPlayerIds.has(uid))) return;
        if (UUID_RE.test(pid) && candidateMap.has(pid)) return;
        if (!candidateMap.has(pid)) {
            candidateMap.set(pid, getPlayerLabel(s));
        }
    });

    candidateMap.forEach((label, pid) => {
        const opt = document.createElement('option');
        opt.value = pid;
        opt.textContent = label;
        inSelect?.appendChild(opt);
    });

    if (inSelect && inSelect.children.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = '(нет игроков вне этой команды)';
        opt.disabled = true;
        inSelect.appendChild(opt);
    }

    matchState.activeSide = side;
    openModal('replacePlayerModal');
}

async function ensureActiveMatchId(matchState) {
    if (matchState.matchId) return matchState.matchId;
    if (!activeMatchCreationPromise) {
        activeMatchCreationPromise = Promise.resolve(
            createNewMatchForCurrentTeams(matchState, { matchStatus: 'live' })
        ).finally(() => {
            activeMatchCreationPromise = null;
        });
    }
    return activeMatchCreationPromise;
}

async function updateScore(isLeft, delta) {
    const matchState = getMatchState();
    if (isLeft) matchState.scoreLeft = Math.max(0, (matchState.scoreLeft ?? 0) + delta);
    else matchState.scoreRight = Math.max(0, (matchState.scoreRight ?? 0) + delta);
    renderMatchUI();

    if (!isScoreboardActive(matchState)) {
        return;
    }

    try {
        const matchId = await ensureActiveMatchId(matchState);
        if (!matchId) return;
        await apiFetch(withClosedEditQuery(`/api/match/matches/${encodeURIComponent(matchId)}/score`), {
            method: 'PATCH',
            body: JSON.stringify({
                team_a_score: matchState.scoreLeft,
                team_b_score: matchState.scoreRight,
                match_status: 'live',
                show_score_on_screen: true,
                spawn_next_match: false,
            }),
        });
    } catch (err) {
        if (isConflictError(err)) {
            console.warn('Score update blocked (409 Conflict):', err);
        } else {
            console.error('Score update failed:', err);
        }
    }
}