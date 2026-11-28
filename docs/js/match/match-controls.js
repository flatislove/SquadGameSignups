import { getMatchState, renderMatchUI, getLineupForTeam, initMatchView } from './match-view.js';
import { apiFetch } from '../core/api.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let swipeAndModalsInitialized = false;

function escapeText(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function extractSignupPlayerId(signup) {
    const candidates = [
        signup?.player_id,
        signup?.player?.id,
        signup?.user?.player_id,
        signup?.id,
        signup?.user_id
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

function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('is-open');
    el.style.display = 'flex';
}

function closeModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('is-open');
    el.style.display = 'none';
}

function setFinishStatusIndicator(state, text) {
    const box = document.getElementById('finishStatusBadge');
    const icon = document.getElementById('finishStatusIcon');
    const label = document.getElementById('finishStatusText');
    if (!box || !icon || !label) return;

    if (!state) {
        box.style.display = 'none';
        label.textContent = '';
        return;
    }

    box.style.display = 'flex';
    label.textContent = text;

    if (state === 'success') {
        box.style.background = 'rgba(34, 197, 94, 0.14)';
        box.style.borderColor = 'rgba(34, 197, 94, 0.45)';
        box.style.color = '#4ade80';
        icon.textContent = '✓';
        icon.style.background = '#22c55e';
        icon.style.color = '#0b1910';
    } else {
        box.style.background = 'rgba(239, 68, 68, 0.14)';
        box.style.borderColor = 'rgba(239, 68, 68, 0.45)';
        box.style.color = '#f87171';
        icon.textContent = '✕';
        icon.style.background = '#ef4444';
        icon.style.color = '#ffffff';
    }
}

export function initMatchControls(setActiveView) {
    const backBtn = document.getElementById('matchBackBtn');
    if (backBtn && !backBtn.dataset.boundByControls) {
        backBtn.dataset.boundByControls = 'true';
        backBtn.addEventListener('click', () => {
            if (typeof setActiveView === 'function') {
                setActiveView('signup');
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
                const currentTeam = side === 'Left' ? matchState.teams?.[0] : matchState.teams?.[1];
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

            renderMatchUI();
            closeModal('teamChangeModal');

            if (matchState.matchId) {
                try {
                    await apiFetch(`/api/match/matches/${encodeURIComponent(matchState.matchId)}/score`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                            left_score: matchState.scoreLeft ?? 0,
                            right_score: matchState.scoreRight ?? 0,
                        }),
                    });
                } catch (err) {
                    console.error('Team side sync failed:', err);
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
            const matchState = getMatchState();
            if (!matchState.gameId) return;
            try {
                await apiFetch(`/api/match/logs/undo?game_id=${encodeURIComponent(matchState.gameId)}`, {
                    method: 'POST',
                });
                if (typeof initMatchView === 'function') {
                    await initMatchView(matchState.gameId);
                } else {
                    renderMatchUI();
                }
            } catch (err) {
                console.error('Undo failed:', err);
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
                const leftTeam = matchState.teams?.[matchState.leftTeamIndex] || matchState.teams?.[0];
                const rightTeam = matchState.teams?.[matchState.rightTeamIndex] || matchState.teams?.[1];

                let activeMatchId = matchState.matchId;
                if (!activeMatchId && matchState.gameId && leftTeam?.id && rightTeam?.id) {
                    const created = await apiFetch('/api/match/matches', {
                        method: 'POST',
                        body: JSON.stringify({
                            game_id: String(matchState.gameId),
                            left_team_id: String(leftTeam.id),
                            right_team_id: String(rightTeam.id),
                        }),
                    });
                    activeMatchId = created?.match?.id || null;
                }

                if (activeMatchId) {
                    await apiFetch(`/api/match/matches/${encodeURIComponent(activeMatchId)}/score`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                            left_score: leftScore,
                            right_score: rightScore,
                            status: 'finished',
                        }),
                    });
                }

                setFinishStatusIndicator('success', 'Матч завершён');

                matchState.matchId = null;
                matchState.scoreLeft = 0;
                matchState.scoreRight = 0;
                matchState.status = 'idle';
                matchState.logs = [];
                matchState.lastAction = null;
                renderMatchUI();

                setTimeout(() => {
                    closeModal('finishMatchModal');
                    setFinishStatusIndicator(null, '');
                }, 900);
            } catch (err) {
                console.error('Finish failed:', err);
                setFinishStatusIndicator('error', 'Ошибка сохранения. Повторите отправку');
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

    document.getElementById('replacePlayerConfirm')?.addEventListener('click', async () => {
        const outSelect = document.getElementById('replaceOutSelect');
        const inSelect = document.getElementById('replaceInSelect');
        const outId = outSelect?.value;
        const inId = inSelect?.value;
        const matchState = getMatchState();
        if (!outId || !inId || !matchState.gameId) return;

        try {
            const sideIdx = matchState.activeSide === 'Right' ? matchState.rightTeamIndex : matchState.leftTeamIndex;
            const teamId = matchState.teams?.[sideIdx]?.id;
            await apiFetch('/api/match/lineups/replace', {
                method: 'POST',
                body: JSON.stringify({
                    game_id: String(matchState.gameId),
                    old_player_id: String(outId),
                    new_player_id: String(inId),
                    team_id: teamId ? String(teamId) : null,
                }),
            });
            const res = await apiFetch(`/api/match/${encodeURIComponent(matchState.gameId)}/state`);
            matchState.lineups = Array.isArray(res?.lineups) ? res.lineups : [];
            renderMatchUI();
            closeModal('replacePlayerModal');
        } catch (err) {
            console.error('Replace failed:', err);
        }
    });

    // Горизонтальные свайпы по блокам счёта: вправо (+1) и влево (-1)
    let touchStartX = 0;
    let touchStartY = 0;

    [
        { blockId: 'scoreBlockLeft', digitId: 'scoreLeft', isLeft: true },
        { blockId: 'scoreBlockRight', digitId: 'scoreRight', isLeft: false }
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

            if (Math.abs(dx) > 25 && Math.abs(dx) > Math.abs(dy)) {
                const delta = dx > 0 ? 1 : -1;
                animEl?.classList.add('swipe-anim');
                setTimeout(() => animEl?.classList.remove('swipe-anim'), 300);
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
                modal.classList.remove('is-open');
                modal.style.display = 'none';
            }
        });
    });
}

export function openActionModal(playerId, playerName) {
    const nameEl = document.getElementById('actionPlayerName');
    if (nameEl) nameEl.textContent = playerName || '';
    const list = document.getElementById('actionList');
    if (!list) return;
    list.innerHTML = '';

    const matchState = getMatchState();
    const actions = Array.isArray(matchState.actions) ? matchState.actions : [];

    if (actions.length === 0) {
        const emptyHint = document.createElement('div');
        emptyHint.style.cssText = 'font-size: 13px; opacity: 0.75; padding: 6px 0;';
        emptyHint.textContent = 'Нет активностей для этой группы. Добавьте их в Настройках.';
        list.appendChild(emptyHint);
        openModal('actionModal');
        return;
    }

    actions.forEach((a) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.style.display = 'block';
        btn.style.width = '100%';
        btn.style.textAlign = 'left';
        btn.style.padding = '8px';
        btn.style.borderRadius = '6px';
        btn.style.border = '1px solid rgba(128,128,128,0.16)';
        btn.style.background = 'var(--tg-theme-bg-color, #fff)';
        btn.style.color = 'inherit';
        btn.style.fontSize = '13px';
        btn.style.cursor = 'pointer';

        const rawW = a.weight ?? a.action_weight ?? a.points ?? a.payload?.weight;
        const hasWeight = rawW !== undefined && rawW !== null && rawW !== '';
        const numW = hasWeight ? Number(rawW) : null;

        let weightClass = 'match-log-weight-neu';
        if (numW !== null && !Number.isNaN(numW)) {
            if (numW > 0) weightClass = 'match-log-weight-pos';
            else if (numW < 0) weightClass = 'match-log-weight-neg';
        }

        const weightText = numW !== null && !Number.isNaN(numW) ? numW : '-';
        const actionLabel = a.title || a.action_type || 'Действие';
        btn.innerHTML = `${escapeText(actionLabel)} (<span class="${weightClass}">вес: ${escapeText(weightText)}</span>)`;
        btn.addEventListener('click', () => {
            logAction(playerId, playerName, a.title || a.action_type || 'Действие', numW);
            closeModal('actionModal');
        });
        list.appendChild(btn);
    });
    openModal('actionModal');
}

async function logAction(playerId, playerName, actionType, weight) {
    const matchState = getMatchState();
    if (!matchState.gameId) return;

    const numericId = Number(playerId);
    const safeActorId =
        playerId != null && String(playerId).trim() !== '' && Number.isSafeInteger(numericId)
            ? numericId
            : null;

    const payloadObj = {
        weight,
        player_id: playerId != null ? String(playerId) : null,
        player_name: playerName || null,
    };

    try {
        await apiFetch('/api/match/logs', {
            method: 'POST',
            body: JSON.stringify({
                game_id: String(matchState.gameId),
                match_id: matchState.matchId || null,
                action_type: actionType,
                actor_id: safeActorId,
                payload: payloadObj,
            }),
        });

        const newEntry = {
            action_type: actionType,
            actor_id: safeActorId,
            payload: payloadObj,
            created_at: new Date().toISOString(),
        };
        matchState.lastAction = newEntry;
        matchState.logs = [newEntry, ...(Array.isArray(matchState.logs) ? matchState.logs : [])].slice(0, 3);

        if (typeof initMatchView === 'function') {
            await initMatchView(matchState.gameId);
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
    const players = typeof getLineupForTeam === 'function' ? getLineupForTeam(teamId) : [];
    const outSelect = document.getElementById('replaceOutSelect');
    const inSelect = document.getElementById('replaceInSelect');
    if (outSelect) outSelect.innerHTML = '';
    if (inSelect) inSelect.innerHTML = '';

    players.forEach((pl) => {
        const opt = document.createElement('option');
        opt.value = String(pl.player_id);
        opt.textContent = pl.name;
        outSelect?.appendChild(opt);
    });

    const assignedIds = new Set(
        (matchState.lineups || [])
            .filter((l) => l.player_id != null)
            .map((l) => String(l.player_id))
    );

    const seenCandidateIds = new Set();
    (matchState.signups || []).forEach((s) => {
        const pid = extractSignupPlayerId(s);
        if (!pid) return;
        if (UUID_RE.test(pid) && assignedIds.has(pid)) return;
        if (seenCandidateIds.has(pid)) return;
        seenCandidateIds.add(pid);

        const opt = document.createElement('option');
        opt.value = pid;
        opt.textContent = getPlayerLabel(s);
        inSelect?.appendChild(opt);
    });

    if (inSelect && inSelect.children.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = '(нет свободных игроков)';
        opt.disabled = true;
        inSelect.appendChild(opt);
    }

    matchState.activeSide = side;
    openModal('replacePlayerModal');
}

async function ensureActiveMatchId(matchState) {
    if (matchState.matchId) return matchState.matchId;
    const leftTeam = matchState.teams?.[matchState.leftTeamIndex] || matchState.teams?.[0];
    const rightTeam = matchState.teams?.[matchState.rightTeamIndex] || matchState.teams?.[1];
    if (!matchState.gameId || !leftTeam?.id || !rightTeam?.id) return null;

    const created = await apiFetch('/api/match/matches', {
        method: 'POST',
        body: JSON.stringify({
            game_id: String(matchState.gameId),
            left_team_id: String(leftTeam.id),
            right_team_id: String(rightTeam.id),
        }),
    });
    matchState.matchId = created?.match?.id || null;
    matchState.status = 'live';
    return matchState.matchId;
}

async function updateScore(isLeft, delta) {
    const matchState = getMatchState();
    if (isLeft) matchState.scoreLeft = Math.max(0, (matchState.scoreLeft ?? 0) + delta);
    else matchState.scoreRight = Math.max(0, (matchState.scoreRight ?? 0) + delta);
    renderMatchUI();

    try {
        const matchId = await ensureActiveMatchId(matchState);
        if (!matchId) return;
        await apiFetch(`/api/match/matches/${encodeURIComponent(matchId)}/score`, {
            method: 'PATCH',
            body: JSON.stringify({
                left_score: matchState.scoreLeft,
                right_score: matchState.scoreRight,
                status: 'live',
            }),
        });
    } catch (err) {
        console.error('Score update failed:', err);
    }
}