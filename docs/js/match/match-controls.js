import { getMatchState, renderMatchUI, getLineupForTeam, initMatchView } from './match-view.js';
import { apiFetch } from '../core/api.js';

let swipeAndModalsInitialized = false;

function escapeText(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getPlayerLabel(signup) {
    const u = signup?.user || {};
    return (
        signup?.user_name ||
        signup?.name ||
        signup?.first_name ||
        signup?.username ||
        u.first_name ||
        u.username ||
        `Игрок ${signup?.user_id ?? ''}`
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

            const team = (matchState.teams || []).find((t) => String(t.id) === String(newTeamId));
            if (!team) return;

            if (!Array.isArray(matchState.teams)) {
                matchState.teams = [];
            }

            if (matchState.activeSide === 'Left') {
                matchState.teams[0] = team;
            } else {
                matchState.teams[1] = team;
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
            const leftInput = document.getElementById('finishScoreLeft');
            const rightInput = document.getElementById('finishScoreRight');
            if (leftInput) leftInput.value = matchState.scoreLeft ?? 0;
            if (rightInput) rightInput.value = matchState.scoreRight ?? 0;
            openModal('finishMatchModal');
        });
    }

    const finishConfirmBtn = document.getElementById('finishConfirm');
    if (finishConfirmBtn && !finishConfirmBtn.dataset.bound) {
        finishConfirmBtn.dataset.bound = 'true';
        finishConfirmBtn.addEventListener('click', async () => {
            const leftScore = parseInt(document.getElementById('finishScoreLeft')?.value, 10) || 0;
            const rightScore = parseInt(document.getElementById('finishScoreRight')?.value, 10) || 0;
            const status = document.getElementById('finishStatus')?.value || 'finished';
            const matchState = getMatchState();

            try {
                if (matchState.matchId) {
                    await apiFetch(`/api/match/matches/${encodeURIComponent(matchState.matchId)}/score`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                            left_score: leftScore,
                            right_score: rightScore,
                            status,
                        }),
                    });
                }
                matchState.scoreLeft = leftScore;
                matchState.scoreRight = rightScore;
                matchState.status = status;
                renderMatchUI();
                closeModal('finishMatchModal');
            } catch (err) {
                console.error('Finish failed:', err);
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
            const teamId =
                matchState.activeSide === 'Left' ? matchState.teams?.[0]?.id : matchState.teams?.[1]?.id;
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
    document.getElementById('finishCancel')?.addEventListener('click', () => closeModal('finishMatchModal'));

    document.querySelectorAll('.modal').forEach((modal) => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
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
        matchState.logs = [newEntry, ...(Array.isArray(matchState.logs) ? matchState.logs : [])];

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
    const teamId = side === 'Left' ? matchState.teams?.[0]?.id : matchState.teams?.[1]?.id;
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

    const assignedIds = new Set((matchState.lineups || []).map((l) => String(l.player_id)));
    (matchState.signups || []).forEach((s) => {
        const uid = String(s.user_id);
        if (!assignedIds.has(uid)) {
            const opt = document.createElement('option');
            opt.value = uid;
            opt.textContent = getPlayerLabel(s);
            inSelect?.appendChild(opt);
        }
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

async function updateScore(isLeft, delta) {
    const matchState = getMatchState();
    if (isLeft) matchState.scoreLeft = Math.max(0, (matchState.scoreLeft ?? 0) + delta);
    else matchState.scoreRight = Math.max(0, (matchState.scoreRight ?? 0) + delta);
    renderMatchUI();

    if (!matchState.matchId) return;
    try {
        await apiFetch(`/api/match/matches/${encodeURIComponent(matchState.matchId)}/score`, {
            method: 'PATCH',
            body: JSON.stringify({
                left_score: matchState.scoreLeft,
                right_score: matchState.scoreRight,
            }),
        });
    } catch (err) {
        console.error('Score update failed:', err);
    }
}