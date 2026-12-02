import {
    getMatchState,
    renderMatchUI,
    getLineupForTeam,
    initMatchView,
    clearPersistedOverrides,
    createNewMatchForCurrentTeams,
    applySubstitutionOverride,
    undoLastSubstitutionOverride,
} from './gameplay-view.js';
import { openActionModal, ensureActiveMatchId, withClosedEditQuery } from './gameplay-actions.js';
import { apiFetch } from '../../core/api.js';
import { openModal, closeModal } from '../../core/ui.js';

export { openActionModal };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SWIPE_THRESHOLD_PX = 25;
const SWIPE_ANIM_DURATION_MS = 300;
const FINISH_MODAL_CLOSE_DELAY_MS = 900;

let swipeAndModalsInitialized = false;
let currentControlsCallbacks = {};
let isUndoing = false;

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

    box.classList.remove('is-visible', 'is-success', 'is-error');

    if (!state) {
        box.style.display = 'none';
        label.textContent = '';
        icon.textContent = '';
        return;
    }

    box.classList.add('is-visible');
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

async function syncTeamsAndScoreToBackend(matchState) {
    const leftTeam = matchState.teams?.[matchState.leftTeamIndex];
    const rightTeam = matchState.teams?.[matchState.rightTeamIndex];
    if (!matchState.matchId || !leftTeam?.id || !rightTeam?.id) return;
    if (String(leftTeam.id) === String(rightTeam.id)) return;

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

function bindTeamSideButtons() {
    ['Left', 'Right'].forEach((side) => {
        const btn = document.getElementById(`btnTeamName${side}`);
        if (btn && !btn.dataset.bound) {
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
        }

        const sideSelect = document.getElementById(`selectTeam${side}`);
        if (sideSelect && !sideSelect.dataset.boundSideSync) {
            sideSelect.dataset.boundSideSync = 'true';
            sideSelect.addEventListener('change', async () => {
                const matchState = getMatchState();
                const idx = parseInt(sideSelect.value, 10);
                if (!Number.isNaN(idx) && matchState.teams?.[idx]) {
                    if (side === 'Left') matchState.leftTeamIndex = idx;
                    else matchState.rightTeamIndex = idx;
                }
                renderMatchUI();
                await syncTeamsAndScoreToBackend(matchState);
            });
        }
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

            renderMatchUI();
            closeModal('teamChangeModal');
            await syncTeamsAndScoreToBackend(matchState);
        });
    }
}

function bindUndoAndFinishButtons() {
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
                const revertedLocalSub = typeof undoLastSubstitutionOverride === 'function'
                    ? undoLastSubstitutionOverride()
                    : false;

                const matchQuery = matchState.matchId
                    ? `&match_id=${encodeURIComponent(matchState.matchId)}`
                    : '';
                await apiFetch(
                    withClosedEditQuery(`/api/match/logs/undo?game_id=${encodeURIComponent(matchState.gameId)}${matchQuery}`),
                    { method: 'POST' }
                ).catch((err) => {
                    if (!revertedLocalSub) throw err;
                });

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
}

function bindFinishConfirm() {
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
                matchState.substitutionStack = [];
                matchState.logs = [];
                matchState.lastAction = null;

                if (nextMatch?.id) {
                    matchState.matches = [...(matchState.matches || []), nextMatch];
                    matchState.matchId = nextMatch.id;
                    matchState.status = nextMatch.match_status || 'live';
                    matchState.showScoreOnScreen = nextMatch.show_score_on_screen !== false;
                    window.CURRENT_MATCH_ID = String(nextMatch.id);
                } else if (typeof createNewMatchForCurrentTeams === 'function') {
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

    bindTeamSideButtons();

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

    bindUndoAndFinishButtons();
    bindFinishConfirm();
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
        const outName = outSelect?.selectedOptions?.[0]?.textContent || '';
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
                outPlayerName: outName,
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