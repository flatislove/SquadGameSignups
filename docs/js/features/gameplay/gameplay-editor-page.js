import { apiFetch } from '../../core/api.js';
import { tg } from '../../core/telegram.js';
import { escapeHtml } from '../../core/ui.js';

const params = new URLSearchParams(window.location.search);
const initialGameId = (params.get('game_id') || params.get('gameId') || '').trim();
const chatId = (params.get('chat_id') || params.get('chatId') || '').trim();
const allowClosedEdit = params.get('allow_closed_edit') === '1' || Boolean(window.ALLOW_CLOSED_EDIT);

let gamesCache = [];
let selectedGameId = '';
let selectedMatchId = '';
let editingLogKey = null;
let isAddingMatch = false;
let isSubmittingMatch = false;
let loadSeq = 0;

let dayCache = {
    game: null,
    teams: [],
    matches: [],
    lineups: [],
    actions: [],
    logs: [],
    signups: [],
};

function getEditQuery(hasExistingQuery = false) {
    if (!allowClosedEdit) return '';
    return hasExistingQuery ? '&allow_closed_edit=1' : '?allow_closed_edit=1';
}

function isSubstitutionAction(label) {
    const normalized = String(label || '').trim().toLowerCase();
    return (
        normalized === 'substitution' ||
        normalized === 'замена' ||
        normalized === 'sub' ||
        normalized.includes('substitut') ||
        normalized.includes('замен')
    );
}

function syncBackLink() {
    const backBtn = document.getElementById('editorBackBtn');
    if (!backBtn) return;
    const url = new URL(backBtn.getAttribute('href') || 'menu.html', window.location.href);
    const activeGameId = String(selectedGameId || initialGameId || '').trim();
    const activeChatId = String(dayCache?.game?.chat_id ?? dayCache?.game?.group_id ?? chatId ?? '').trim();
    if (activeGameId) url.searchParams.set('game_id', activeGameId);
    if (activeChatId) url.searchParams.set('chat_id', activeChatId);
    backBtn.href = url.toString();
}

function setStatus(msg, isError = false) {
    const el = document.getElementById('editorStatus');
    if (!el) return;
    el.classList.remove('is-error', 'is-success');
    if (!msg) {
        el.textContent = '';
        return;
    }
    el.classList.add(isError ? 'is-error' : 'is-success');
    el.textContent = msg;
}

function getGameId(game) {
    for (const field of ['id', 'game_id', 'uuid']) {
        const v = game?.[field];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
            return String(v).trim();
        }
    }
    return '';
}

function formatGameLabel(game, fallbackId = '') {
    if (!game || typeof game !== 'object') {
        return fallbackId ? `День #${fallbackId}` : 'Игровой день';
    }
    const dateStr = game.date || '';
    const title = game.venue_name || game.venue?.name || game.title || game.name || '';
    const chatTitle = game.chat_title || game.group_title || '';
    return [dateStr, title || chatTitle].filter(Boolean).join(' — ') || (fallbackId ? `День #${fallbackId}` : 'Игровой день');
}

function getMatchId(match) {
    for (const field of ['id', 'match_id', 'uuid']) {
        const v = match?.[field];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
            return String(v).trim();
        }
    }
    return '';
}

function getTeamId(team) {
    for (const field of ['id', 'team_id', 'uuid']) {
        const v = team?.[field];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
            return String(v).trim();
        }
    }
    return '';
}

function getTeamName(team, fallbackIdx = 0) {
    if (!team || typeof team !== 'object') return `Команда ${fallbackIdx + 1}`;
    return String(team.name || team.title || team.team_name || `Команда ${fallbackIdx + 1}`).trim();
}

function getTeamNameById(teamId) {
    const target = String(teamId || '').trim();
    const idx = (dayCache.teams || []).findIndex((t) => getTeamId(t) === target);
    return idx >= 0 ? getTeamName(dayCache.teams[idx], idx) : 'Команда';
}

function getLogMeta(entry) {
    const details = entry?.details && typeof entry.details === 'object' ? entry.details : {};
    const payload = entry?.payload && typeof entry.payload === 'object' ? entry.payload : {};
    return { details, payload };
}

function resolveLogKey(entry, index) {
    if (entry?.id != null && String(entry.id).trim() !== '') return String(entry.id);
    if (entry?.log_id != null && String(entry.log_id).trim() !== '') return String(entry.log_id);
    return `idx_${index}`;
}

function resolvePlayerId(entry) {
    const { details, payload } = getLogMeta(entry);
    const raw =
        entry?.player_id ??
        details.player_id ??
        payload.player_id ??
        entry?.actor_id ??
        details.actor_id ??
        payload.actor_id ??
        '';
    return raw != null ? String(raw).trim() : '';
}

function resolvePlayerName(entry) {
    const { details, payload } = getLogMeta(entry);
    const direct = details.player_name || payload.player_name || entry?.player_name || '';
    if (String(direct).trim()) return String(direct).trim();

    const pid = resolvePlayerId(entry);
    if (!pid) return 'Игрок';

    const inLineup = (dayCache.lineups || []).find((l) => String(l?.player_id ?? '') === pid);
    if (inLineup?.player_name) return String(inLineup.player_name);

    const inSignups = (dayCache.signups || []).find((s) => {
        const ids = [s?.player_id, s?.id, s?.user_id, s?.player?.id];
        return ids.some((c) => c != null && String(c) === pid);
    });
    if (inSignups) {
        return (
            inSignups.user_name ||
            inSignups.player_name ||
            inSignups.name ||
            inSignups.first_name ||
            `Игрок #${pid}`
        );
    }

    return `Игрок #${pid}`;
}

function resolveActionTitle(entry) {
    const { details, payload } = getLogMeta(entry);
    const direct = entry?.action_type || details.action_type || payload.action_type || entry?.title || '';
    if (String(direct).trim()) return String(direct).trim();

    const aid = entry?.action_id ?? details.action_id ?? payload.action_id ?? '';
    if (aid !== '') {
        const found = (dayCache.actions || []).find((a) => String(a?.id ?? '') === String(aid));
        if (found?.title || found?.action_type || found?.name) {
            return String(found.title || found.action_type || found.name).trim();
        }
    }
    return 'Действие';
}

function getLogsForMatch(matchId) {
    if (!matchId) return [];
    const target = String(matchId);
    return (Array.isArray(dayCache.logs) ? dayCache.logs : [])
        .map((entry, idx) => ({
            raw: entry,
            key: resolveLogKey(entry, idx),
            hasBackendId: entry?.id != null || entry?.log_id != null,
            backendId: entry?.id ?? entry?.log_id ?? null,
            matchId: entry?.match_id != null ? String(entry.match_id) : '',
            playerName: resolvePlayerName(entry),
            actionTitle: resolveActionTitle(entry),
            createdAt: entry?.created_at || '',
        }))
        .filter((item) => item.matchId === target && !isSubstitutionAction(item.actionTitle));
}

function renderDaysList() {
    const container = document.getElementById('editorDaysList');
    if (!container) return;

    if (!gamesCache.length) {
        container.innerHTML = '<div class="editor-muted">Нет доступных игровых дней</div>';
        return;
    }

    container.innerHTML = gamesCache.map((g) => {
        const gid = getGameId(g);
        const active = gid === selectedGameId ? ' is-active' : '';
        const title = formatGameLabel(g, gid);
        const sub = g?.status ? `Статус дня: ${g.status}` : '';
        return `
            <div class="editor-row-card${active}">
                <button type="button" class="editor-row-trigger" data-game-id="${escapeHtml(gid)}">
                    <span class="editor-row-title">${escapeHtml(title)}</span>
                    ${sub ? `<span class="editor-row-sub">${escapeHtml(sub)}</span>` : ''}
                </button>
            </div>
        `;
    }).join('');

    container.querySelectorAll('button[data-game-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const gid = btn.getAttribute('data-game-id') || '';
            if (gid) await loadGameDay(gid);
        });
    });
}

function renderMatchesList() {
    const titleEl = document.getElementById('editorDayMatchesTitle');
    const container = document.getElementById('editorDayMatchesList');
    const addBtn = document.getElementById('btnAddMatchToDay');
    if (!container) return;

    const currentGameObj = gamesCache.find((g) => getGameId(g) === selectedGameId) || dayCache.game;
    if (titleEl) {
        titleEl.textContent = selectedGameId
            ? `Матчи — ${formatGameLabel(currentGameObj, selectedGameId)}`
            : 'Матчи дня';
    }

    if (addBtn) {
        addBtn.disabled = !selectedGameId || (dayCache.teams || []).length < 2;
    }

    if (!selectedGameId) {
        container.innerHTML = '<div class="editor-muted">Выберите игровой день</div>';
        renderAddMatchBox();
        return;
    }

    const matches = Array.isArray(dayCache.matches) ? dayCache.matches : [];
    if (!matches.length) {
        container.innerHTML = '<div class="editor-muted">В этом дне пока нет матчей</div>';
    } else {
        container.innerHTML = matches.map((m, idx) => {
            const mid = getMatchId(m);
            const active = mid === selectedMatchId ? ' is-active' : '';
            const teamA = getTeamNameById(m?.team_a_id);
            const teamB = getTeamNameById(m?.team_b_id);
            const scoreA = m?.team_a_score ?? 0;
            const scoreB = m?.team_b_score ?? 0;
            const status = m?.match_status || m?.status || 'live';
            const order = m?.match_order ?? m?.set_number ?? (idx + 1);

            return `
                <div class="editor-row-card${active}">
                    <button type="button" class="editor-row-trigger" data-match-id="${escapeHtml(mid)}">
                        <span class="editor-row-title">#${escapeHtml(String(order))} · ${escapeHtml(teamA)} ${escapeHtml(String(scoreA))} : ${escapeHtml(String(scoreB))} ${escapeHtml(teamB)}</span>
                        <span class="editor-row-sub">Статус: ${escapeHtml(String(status))}</span>
                    </button>
                    <button type="button" class="editor-btn-sm editor-btn-danger" data-delete-match="${escapeHtml(mid)}">Удалить</button>
                </div>
            `;
        }).join('');

        container.querySelectorAll('button[data-match-id]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const mid = btn.getAttribute('data-match-id') || '';
                if (!mid) return;
                selectedMatchId = mid;
                editingLogKey = null;
                renderMatchesList();
                renderSelectedMatchSection();
            });
        });

        container.querySelectorAll('button[data-delete-match]').forEach((btn) => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const mid = btn.getAttribute('data-delete-match') || '';
                if (mid) await deleteMatchById(mid);
            });
        });
    }

    renderAddMatchBox();
}

function renderAddMatchBox() {
    const box = document.getElementById('editorAddMatchBox');
    if (!box) return;

    if (!isAddingMatch || !selectedGameId) {
        box.style.display = 'none';
        box.innerHTML = '';
        return;
    }

    const teams = Array.isArray(dayCache.teams) ? dayCache.teams : [];
    const optionsHtml = teams.map((t, idx) =>
        `<option value="${escapeHtml(getTeamId(t))}">${escapeHtml(getTeamName(t, idx))}</option>`
    ).join('');

    box.style.display = 'block';
    box.innerHTML = `
        <div class="editor-teams-grid">
            <div class="form-group editor-field-last">
                <label for="newMatchTeamA">Команда А:</label>
                <select id="newMatchTeamA" class="modal-select">${optionsHtml}</select>
            </div>
            <div class="form-group editor-field-last">
                <label for="newMatchTeamB">Команда Б:</label>
                <select id="newMatchTeamB" class="modal-select">${optionsHtml}</select>
            </div>
        </div>
        <div class="editor-score-grid">
            <div>
                <label for="newMatchScoreA">Счёт А</label>
                <input type="number" id="newMatchScoreA" class="modal-select" min="0" step="1" value="0">
            </div>
            <div class="editor-score-sep">:</div>
            <div>
                <label for="newMatchScoreB">Счёт Б</label>
                <input type="number" id="newMatchScoreB" class="modal-select" min="0" step="1" value="0">
            </div>
        </div>
        <div class="editor-actions-row">
            <button type="button" id="btnConfirmAddMatch" class="btn-primary">Добавить матч</button>
            <button type="button" id="btnCancelAddMatch" class="editor-btn-sm">Отмена</button>
        </div>
    `;

    const selA = document.getElementById('newMatchTeamA');
    const selB = document.getElementById('newMatchTeamB');
    if (selA && teams[0]) selA.value = getTeamId(teams[0]);
    if (selB && teams[1]) selB.value = getTeamId(teams[1]);

    document.getElementById('btnCancelAddMatch')?.addEventListener('click', () => {
        isAddingMatch = false;
        renderAddMatchBox();
    });

    document.getElementById('btnConfirmAddMatch')?.addEventListener('click', async () => {
        await createMatchForDay();
    });
}

function renderSelectedMatchSection() {
    const section = document.getElementById('editorSelectedMatchSection');
    if (!section) return;

    const match = (dayCache.matches || []).find((m) => getMatchId(m) === selectedMatchId);
    if (!match) {
        section.style.display = 'none';
        return;
    }

    section.style.display = 'block';

    const badge = document.getElementById('editorSelectedMatchBadge');
    if (badge) {
        const order = match?.match_order ?? match?.set_number ?? '';
        badge.textContent = order ? `Матч #${order}` : '';
    }

    const teams = Array.isArray(dayCache.teams) ? dayCache.teams : [];
    const optionsHtml = teams.map((t, idx) =>
        `<option value="${escapeHtml(getTeamId(t))}">${escapeHtml(getTeamName(t, idx))}</option>`
    ).join('');

    const selA = document.getElementById('selectTeamA');
    const selB = document.getElementById('selectTeamB');
    const scA = document.getElementById('scoreTeamA');
    const scB = document.getElementById('scoreTeamB');
    const statusSel = document.getElementById('selectMatchStatus');

    if (selA) {
        selA.innerHTML = optionsHtml;
        if (match?.team_a_id != null) selA.value = String(match.team_a_id);
    }
    if (selB) {
        selB.innerHTML = optionsHtml;
        if (match?.team_b_id != null) selB.value = String(match.team_b_id);
    }
    if (scA) scA.value = String(match?.team_a_score ?? 0);
    if (scB) scB.value = String(match?.team_b_score ?? 0);
    if (statusSel) {
        const st = String(match?.match_status || match?.status || 'live').toLowerCase();
        statusSel.value = st === 'finished' ? 'finished' : 'live';
    }

    renderActivitiesList(selectedMatchId);
}

function renderActivitiesList(matchId) {
    const container = document.getElementById('editorActivitiesList');
    const countEl = document.getElementById('editorActivitiesCount');
    if (!container) return;

    const items = getLogsForMatch(matchId);
    if (countEl) countEl.textContent = String(items.length);

    if (!items.length) {
        container.innerHTML = '<div class="editor-muted">Нет активностей в этом матче</div>';
        return;
    }

    const actionDefs = (dayCache.actions || []).filter(
        (a) => !isSubstitutionAction(a?.title || a?.action_type || a?.name)
    );

    container.innerHTML = items.map((item) => {
        const isEditing = editingLogKey === item.key;
        const optsHtml = actionDefs.map((a) => {
            const title = a.title || a.action_type || a.name || 'Действие';
            const sel = title === item.actionTitle ? ' selected' : '';
            return `<option value="${escapeHtml(title)}"${sel}>${escapeHtml(title)}</option>`;
        }).join('');

        const hasCurrent = actionDefs.some((a) => (a.title || a.action_type || a.name) === item.actionTitle);
        const selectOptions = hasCurrent
            ? optsHtml
            : `<option value="${escapeHtml(item.actionTitle)}" selected>${escapeHtml(item.actionTitle)}</option>${optsHtml}`;

        return `
            <div class="editor-activity-card">
                <div class="editor-activity-top">
                    <div class="editor-activity-info">
                        <div class="editor-row-title">${escapeHtml(item.playerName)} — ${escapeHtml(item.actionTitle)}</div>
                        ${item.createdAt ? `<div class="editor-row-sub">${escapeHtml(item.createdAt)}</div>` : ''}
                    </div>
                    ${!isEditing ? `
                        <div class="editor-activity-btns">
                            <button type="button" class="editor-btn-sm edit-log-btn" data-key="${escapeHtml(item.key)}">Редактировать</button>
                            <button type="button" class="editor-btn-sm editor-btn-danger delete-log-btn" data-key="${escapeHtml(item.key)}">Удалить</button>
                        </div>
                    ` : ''}
                </div>
                ${isEditing ? `
                    <div class="editor-activity-edit-box">
                        <select class="modal-select log-action-select" data-key="${escapeHtml(item.key)}">${selectOptions}</select>
                        <div class="editor-actions-row">
                            <button type="button" class="btn-primary save-log-btn" data-key="${escapeHtml(item.key)}">Сохранить</button>
                            <button type="button" class="editor-btn-sm cancel-log-btn">Отмена</button>
                        </div>
                    </div>
                ` : ''}
            </div>
        `;
    }).join('');

    container.querySelectorAll('.edit-log-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            editingLogKey = btn.getAttribute('data-key');
            renderActivitiesList(matchId);
        });
    });

    container.querySelectorAll('.cancel-log-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            editingLogKey = null;
            renderActivitiesList(matchId);
        });
    });

    container.querySelectorAll('.save-log-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const key = btn.getAttribute('data-key');
            const sel = container.querySelector(`.log-action-select[data-key="${CSS.escape(key)}"]`);
            const nextAction = sel?.value;
            const target = items.find((x) => x.key === key);
            if (target && nextAction) {
                await updateActivityItem(matchId, target, nextAction);
            }
        });
    });

    container.querySelectorAll('.delete-log-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const key = btn.getAttribute('data-key');
            const target = items.find((x) => x.key === key);
            if (target) {
                await deleteActivityItem(matchId, target);
            }
        });
    });
}

async function loadGameDay(gameId, preferredMatchId = '') {
    const seq = ++loadSeq;
    selectedGameId = String(gameId || '').trim();
    selectedMatchId = String(preferredMatchId || '').trim();
    editingLogKey = null;
    isAddingMatch = false;

    setStatus('', false);
    renderDaysList();
    syncBackLink();

    const matchesContainer = document.getElementById('editorDayMatchesList');
    if (matchesContainer) {
        matchesContainer.innerHTML = '<div class="editor-muted">Загрузка матчей дня...</div>';
    }
    const section = document.getElementById('editorSelectedMatchSection');
    if (section) section.style.display = 'none';

    if (!selectedGameId) {
        renderMatchesList();
        return;
    }

    try {
        const [stateRes, statusRes, matchesRes] = await Promise.all([
            apiFetch(`/api/match/${encodeURIComponent(selectedGameId)}/state${getEditQuery(false)}`),
            apiFetch(`/api/signups/status?game_id=${encodeURIComponent(selectedGameId)}`).catch(() => ({})),
            apiFetch(`/api/match/${encodeURIComponent(selectedGameId)}/matches`).catch(() => null),
        ]);

        if (seq !== loadSeq) return;

        const matchesFromList = Array.isArray(matchesRes?.matches)
            ? matchesRes.matches
            : (Array.isArray(stateRes?.matches) ? stateRes.matches : []);

        dayCache = {
            game: statusRes?.game || stateRes?.game || null,
            teams: Array.isArray(stateRes?.teams) ? stateRes.teams : [],
            matches: matchesFromList,
            lineups: Array.isArray(stateRes?.lineups) ? stateRes.lineups : [],
            actions: Array.isArray(stateRes?.actions) ? stateRes.actions : [],
            logs: Array.isArray(stateRes?.logs)
                ? stateRes.logs
                : (Array.isArray(stateRes?.action_logs) ? stateRes.action_logs : []),
            signups: Array.isArray(statusRes?.signups) ? statusRes.signups : [],
        };

        if (!selectedMatchId && dayCache.matches.length > 0) {
            selectedMatchId = getMatchId(dayCache.matches[0]);
        }

        syncBackLink();
        renderMatchesList();
        renderSelectedMatchSection();
    } catch (err) {
        if (seq !== loadSeq) return;
        setStatus(err?.data?.detail || err?.message || 'Ошибка загрузки игрового дня', true);
    }
}

async function handleSaveMatch() {
    if (!selectedGameId || !selectedMatchId || isSubmittingMatch) return;
    const teamAId = String(document.getElementById('selectTeamA')?.value || '').trim();
    const teamBId = String(document.getElementById('selectTeamB')?.value || '').trim();
    const scoreA = Math.max(0, Number(document.getElementById('scoreTeamA')?.value ?? 0) || 0);
    const scoreB = Math.max(0, Number(document.getElementById('scoreTeamB')?.value ?? 0) || 0);
    const matchStatus = String(document.getElementById('selectMatchStatus')?.value || 'live').trim();

    if (!teamAId || !teamBId || teamAId === teamBId) {
        setStatus('Выберите две разные команды', true);
        return;
    }

    isSubmittingMatch = true;
    const btn = document.getElementById('btnSaveMatchScore');
    if (btn) btn.disabled = true;
    setStatus('', false);

    try {
        const res = await apiFetch(
            `/api/match/matches/${encodeURIComponent(selectedMatchId)}/score${getEditQuery(false)}`,
            {
                method: 'PATCH',
                body: JSON.stringify({
                    team_a_id: teamAId,
                    team_b_id: teamBId,
                    team_a_score: scoreA,
                    team_b_score: scoreB,
                    match_status: matchStatus,
                    spawn_next_match: false,
                }),
            }
        );

        dayCache.matches = (dayCache.matches || []).map((m) => {
            if (getMatchId(m) !== selectedMatchId) return m;
            return res?.match || {
                ...m,
                team_a_id: teamAId,
                team_b_id: teamBId,
                team_a_score: scoreA,
                team_b_score: scoreB,
                match_status: matchStatus,
            };
        });

        renderMatchesList();
        renderSelectedMatchSection();
        setStatus('Изменения матча сохранены', false);
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Ошибка сохранения матча', true);
    } finally {
        isSubmittingMatch = false;
        if (btn) btn.disabled = false;
    }
}

async function createMatchForDay() {
    if (!selectedGameId || isSubmittingMatch) return;
    const teamAId = String(document.getElementById('newMatchTeamA')?.value || '').trim();
    const teamBId = String(document.getElementById('newMatchTeamB')?.value || '').trim();
    const scoreA = Math.max(0, Number(document.getElementById('newMatchScoreA')?.value ?? 0) || 0);
    const scoreB = Math.max(0, Number(document.getElementById('newMatchScoreB')?.value ?? 0) || 0);

    if (!teamAId || !teamBId || teamAId === teamBId) {
        setStatus('Выберите две разные команды', true);
        return;
    }

    isSubmittingMatch = true;
    const confirmBtn = document.getElementById('btnConfirmAddMatch');
    if (confirmBtn) confirmBtn.disabled = true;

    const nextOrder = (dayCache.matches || []).length + 1;

    try {
        const created = await apiFetch(`/api/match/matches${getEditQuery(false)}`, {
            method: 'POST',
            body: JSON.stringify({
                game_id: selectedGameId,
                team_a_id: teamAId,
                team_b_id: teamBId,
                match_order: nextOrder,
                set_number: nextOrder,
                match_status: 'finished',
                show_score_on_screen: false,
            }),
        });

        let createdMatch = created?.match || null;
        if (createdMatch && getMatchId(createdMatch) && (scoreA > 0 || scoreB > 0)) {
            const patched = await apiFetch(
                `/api/match/matches/${encodeURIComponent(getMatchId(createdMatch))}/score${getEditQuery(false)}`,
                {
                    method: 'PATCH',
                    body: JSON.stringify({
                        team_a_id: teamAId,
                        team_b_id: teamBId,
                        team_a_score: scoreA,
                        team_b_score: scoreB,
                        match_status: 'finished',
                        spawn_next_match: false,
                    }),
                }
            );
            createdMatch = patched?.match || { ...createdMatch, team_a_score: scoreA, team_b_score: scoreB };
        }

        isAddingMatch = false;
        await loadGameDay(selectedGameId, getMatchId(createdMatch));
        setStatus('Матч добавлен в день', false);
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Не удалось добавить матч', true);
    } finally {
        isSubmittingMatch = false;
        if (confirmBtn) confirmBtn.disabled = false;
    }
}

async function deleteMatchById(matchId) {
    const targetId = String(matchId || '').trim();
    if (!targetId || isSubmittingMatch) return;

    isSubmittingMatch = true;
    try {
        await apiFetch(
            `/api/match/matches/${encodeURIComponent(targetId)}${getEditQuery(false)}`,
            { method: 'DELETE' }
        );
        dayCache.matches = (dayCache.matches || []).filter((m) => getMatchId(m) !== targetId);
        if (selectedMatchId === targetId) {
            selectedMatchId = dayCache.matches[0] ? getMatchId(dayCache.matches[0]) : '';
        }
        editingLogKey = null;
        renderMatchesList();
        renderSelectedMatchSection();
        setStatus('Матч удалён', false);
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Не удалось удалить матч', true);
    } finally {
        isSubmittingMatch = false;
    }
}

async function updateActivityItem(matchId, item, nextActionType) {
    try {
        if (item.hasBackendId && item.backendId != null) {
            await apiFetch(
                `/api/match/logs/${encodeURIComponent(String(item.backendId))}${getEditQuery(false)}`,
                {
                    method: 'PATCH',
                    body: JSON.stringify({ action_type: nextActionType }),
                }
            );
        }

        dayCache.logs = (dayCache.logs || []).map((entry, idx) => {
            if (resolveLogKey(entry, idx) !== item.key) return entry;
            return {
                ...entry,
                action_type: nextActionType,
                details: entry?.details ? { ...entry.details, action_type: nextActionType } : entry?.details,
                payload: entry?.payload ? { ...entry.payload, action_type: nextActionType } : entry?.payload,
            };
        });

        editingLogKey = null;
        renderActivitiesList(matchId);
        setStatus('Активность обновлена', false);
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Не удалось обновить активность', true);
    }
}

async function deleteActivityItem(matchId, item) {
    try {
        if (item.hasBackendId && item.backendId != null) {
            await apiFetch(
                `/api/match/logs/${encodeURIComponent(String(item.backendId))}${getEditQuery(false)}`,
                { method: 'DELETE' }
            );
        }

        dayCache.logs = (dayCache.logs || []).filter((entry, idx) => resolveLogKey(entry, idx) !== item.key);
        if (editingLogKey === item.key) editingLogKey = null;
        renderActivitiesList(matchId);
        setStatus('Активность удалена', false);
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Не удалось удалить активность', true);
    }
}

async function loadGames() {
    try {
        const res = await apiFetch('/api/signups/my-games');
        const raw = Array.isArray(res) ? res : (Array.isArray(res?.games) ? res.games : []);
        const all = raw.map((item) => item?.game || item).filter(Boolean);
        gamesCache = chatId
            ? all.filter((g) => String(g.chat_id ?? g.group_id ?? '') === chatId)
            : all;

        renderDaysList();

        const startId = initialGameId || (gamesCache[0] ? getGameId(gamesCache[0]) : '');
        if (startId) {
            await loadGameDay(startId);
        } else {
            renderMatchesList();
        }
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Ошибка загрузки игровых дней', true);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    tg?.ready?.();
    tg?.expand?.();
    syncBackLink();

    document.getElementById('btnAddMatchToDay')?.addEventListener('click', () => {
        if (!selectedGameId) return;
        isAddingMatch = !isAddingMatch;
        renderAddMatchBox();
    });

    document.getElementById('btnSaveMatchScore')?.addEventListener('click', handleSaveMatch);

    document.getElementById('btnDeleteSelectedMatch')?.addEventListener('click', async () => {
        if (selectedMatchId) await deleteMatchById(selectedMatchId);
    });

    loadGames();
});