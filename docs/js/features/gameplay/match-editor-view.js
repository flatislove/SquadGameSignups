import { escapeHtml } from '../../core/ui.js';
import {
    chatId,
    editorState,
    formatGameLabel,
    getGameId,
    getLogsForMatch,
    getMatchId,
    getTeamId,
    getTeamName,
    getTeamNameById,
    initialGameId,
    isSubstitutionAction,
} from './match-editor-state.js';

export function syncBackLink() {
    const backBtn = document.getElementById('editorBackBtn');
    if (!backBtn) return;
    const url = new URL(backBtn.getAttribute('href') || 'menu.html', window.location.href);
    const activeGameId = String(editorState.selectedGameId || initialGameId || '').trim();
    const activeChatId = String(
        editorState.dayCache?.game?.chat_id ??
        editorState.dayCache?.game?.group_id ??
        chatId ??
        ''
    ).trim();
    if (activeGameId) url.searchParams.set('game_id', activeGameId);
    if (activeChatId) url.searchParams.set('chat_id', activeChatId);
    backBtn.href = url.toString();
}

export function setStatus(msg, isError = false) {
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

export function renderDaysList(handlers) {
    const container = document.getElementById('editorDaysList');
    if (!container) return;

    const games = editorState.gamesCache;
    if (!games.length) {
        container.innerHTML = '<div class="editor-muted">Нет доступных игровых дней</div>';
        return;
    }

    container.innerHTML = games.map((g) => {
        const gid = getGameId(g);
        const active = gid === editorState.selectedGameId ? ' is-active' : '';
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
            if (gid && typeof handlers.onSelectGame === 'function') {
                await handlers.onSelectGame(gid);
            }
        });
    });
}

export function renderAddMatchBox(handlers) {
    const box = document.getElementById('editorAddMatchBox');
    if (!box) return;

    if (!editorState.isAddingMatch || !editorState.selectedGameId) {
        box.style.display = 'none';
        box.innerHTML = '';
        return;
    }

    const teams = Array.isArray(editorState.dayCache.teams) ? editorState.dayCache.teams : [];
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
        editorState.isAddingMatch = false;
        renderAddMatchBox(handlers);
    });

    document.getElementById('btnConfirmAddMatch')?.addEventListener('click', async () => {
        if (typeof handlers.onCreateMatch === 'function') {
            await handlers.onCreateMatch();
        }
    });
}

export function renderMatchesList(handlers) {
    const titleEl = document.getElementById('editorDayMatchesTitle');
    const container = document.getElementById('editorDayMatchesList');
    const addBtn = document.getElementById('btnAddMatchToDay');
    if (!container) return;

    const currentGameObj =
        editorState.gamesCache.find((g) => getGameId(g) === editorState.selectedGameId) ||
        editorState.dayCache.game;

    if (titleEl) {
        titleEl.textContent = editorState.selectedGameId
            ? `Матчи — ${formatGameLabel(currentGameObj, editorState.selectedGameId)}`
            : 'Матчи дня';
    }

    if (addBtn) {
        addBtn.disabled =
            !editorState.selectedGameId || (editorState.dayCache.teams || []).length < 2;
    }

    if (!editorState.selectedGameId) {
        container.innerHTML = '<div class="editor-muted">Выберите игровой день</div>';
        renderAddMatchBox(handlers);
        return;
    }

    const matches = Array.isArray(editorState.dayCache.matches) ? editorState.dayCache.matches : [];
    if (!matches.length) {
        container.innerHTML = '<div class="editor-muted">В этом дне пока нет матчей</div>';
    } else {
        container.innerHTML = matches.map((m, idx) => {
            const mid = getMatchId(m);
            const active = mid === editorState.selectedMatchId ? ' is-active' : '';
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
                editorState.selectedMatchId = mid;
                editorState.editingLogKey = null;
                renderMatchesList(handlers);
                renderSelectedMatchSection(handlers);
            });
        });

        container.querySelectorAll('button[data-delete-match]').forEach((btn) => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const mid = btn.getAttribute('data-delete-match') || '';
                if (mid && typeof handlers.onDeleteMatch === 'function') {
                    await handlers.onDeleteMatch(mid);
                }
            });
        });
    }

    renderAddMatchBox(handlers);
}

export function renderActivitiesList(matchId, handlers) {
    const container = document.getElementById('editorActivitiesList');
    const countEl = document.getElementById('editorActivitiesCount');
    if (!container) return;

    const items = getLogsForMatch(matchId);
    if (countEl) countEl.textContent = String(items.length);

    if (!items.length) {
        container.innerHTML = '<div class="editor-muted">Нет активностей в этом матче</div>';
        return;
    }

    const actionDefs = (editorState.dayCache.actions || []).filter(
        (a) => !isSubstitutionAction(a?.title || a?.action_type || a?.name)
    );

    container.innerHTML = items.map((item) => {
        const isEditing = editorState.editingLogKey === item.key;
        const optsHtml = actionDefs.map((a) => {
            const title = a.title || a.action_type || a.name || 'Действие';
            const sel = title === item.actionTitle ? ' selected' : '';
            return `<option value="${escapeHtml(title)}"${sel}>${escapeHtml(title)}</option>`;
        }).join('');

        const hasCurrent = actionDefs.some(
            (a) => (a.title || a.action_type || a.name) === item.actionTitle
        );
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
            editorState.editingLogKey = btn.getAttribute('data-key');
            renderActivitiesList(matchId, handlers);
        });
    });

    container.querySelectorAll('.cancel-log-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            editorState.editingLogKey = null;
            renderActivitiesList(matchId, handlers);
        });
    });

    container.querySelectorAll('.save-log-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const key = btn.getAttribute('data-key');
            const sel = container.querySelector(`.log-action-select[data-key="${CSS.escape(key)}"]`);
            const nextAction = sel?.value;
            const target = items.find((x) => x.key === key);
            if (target && nextAction && typeof handlers.onUpdateActivity === 'function') {
                await handlers.onUpdateActivity(matchId, target, nextAction);
            }
        });
    });

    container.querySelectorAll('.delete-log-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const key = btn.getAttribute('data-key');
            const target = items.find((x) => x.key === key);
            if (target && typeof handlers.onDeleteActivity === 'function') {
                await handlers.onDeleteActivity(matchId, target);
            }
        });
    });
}

export function renderSelectedMatchSection(handlers) {
    const section = document.getElementById('editorSelectedMatchSection');
    if (!section) return;

    const match = (editorState.dayCache.matches || []).find(
        (m) => getMatchId(m) === editorState.selectedMatchId
    );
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

    const teams = Array.isArray(editorState.dayCache.teams) ? editorState.dayCache.teams : [];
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

    renderActivitiesList(editorState.selectedMatchId, handlers);
}