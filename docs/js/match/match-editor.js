import { apiFetch } from '../core/api.js';
import { tg } from '../core/tg.js';
import { escapeHtml } from '../core/ui.js';

const params = new URLSearchParams(window.location.search);
const initialGameId = (params.get('game_id') || params.get('gameId') || '').trim();
const chatId = (params.get('chat_id') || params.get('chatId') || '').trim();
const allowClosedEdit = params.get('allow_closed_edit') === '1';

let gamesCache = [];
let finishedMatchesCache = [];
let teamsCache = [];
let lineupsCache = [];
let rosterPlayersCache = [];

function getEditQuery() {
    return allowClosedEdit ? '?allow_closed_edit=1' : '';
}

function syncBackLink() {
    const backBtn = document.getElementById('editorBackBtn');
    if (!backBtn) return;
    const url = new URL(backBtn.getAttribute('href') || 'menu.html', window.location.href);
    const activeGameId = String(document.getElementById('editorGameSelect')?.value || initialGameId || '').trim();
    if (activeGameId) url.searchParams.set('game_id', activeGameId);
    if (chatId) url.searchParams.set('chat_id', chatId);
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

function formatGameOption(game) {
    const dateStr = game?.date || 'Без даты';
    const title = game?.venue_name || game?.venue?.name || game?.title || `Игра #${getGameId(game)}`;
    return `${dateStr} — ${title}`;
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

function isFinishedMatch(match) {
    const st = String(match?.match_status || match?.status || '').toLowerCase();
    return st === 'finished';
}

function formatMatchLabel(match, idx = 0) {
    const teamNameById = new Map(
        teamsCache.map((t, tIdx) => [getTeamId(t), getTeamName(t, tIdx)])
    );
    const order = match?.match_order ?? match?.set_number ?? (idx + 1);
    const aName = teamNameById.get(String(match?.team_a_id || '')) || 'Команда А';
    const bName = teamNameById.get(String(match?.team_b_id || '')) || 'Команда Б';
    const scA = match?.team_a_score ?? 0;
    const scB = match?.team_b_score ?? 0;
    return `Матч #${order}: ${aName} ${scA}:${scB} ${bName}`;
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

function getPlayerKey(player) {
    for (const field of ['identity_key', 'player_id', 'telegram_id', 'user_id', 'id']) {
        const v = player?.[field];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
            return String(v).trim();
        }
    }
    return '';
}

function getPlayerName(player) {
    if (!player || typeof player !== 'object') return 'Игрок';
    return String(
        player.player_name ||
        player.name ||
        player.full_name ||
        player.display_name ||
        player.username ||
        `Игрок ${getPlayerKey(player).slice(0, 8)}`
    ).trim();
}

function setEditorEnabled(hasFinishedMatch) {
    const editBtn = document.getElementById('btnOpenMatchPopup');
    const saveBtn = document.getElementById('btnSaveMatchScore');
    const selA = document.getElementById('selectTeamA');
    const selB = document.getElementById('selectTeamB');
    const scA = document.getElementById('scoreTeamA');
    const scB = document.getElementById('scoreTeamB');

    if (editBtn) editBtn.disabled = !hasFinishedMatch;
    if (saveBtn) saveBtn.disabled = !hasFinishedMatch;
    if (selA) selA.disabled = !hasFinishedMatch;
    if (selB) selB.disabled = !hasFinishedMatch;
    if (scA) scA.disabled = !hasFinishedMatch;
    if (scB) scB.disabled = !hasFinishedMatch;
}

function populateTeamSelects(selectedA = '', selectedB = '') {
    const selA = document.getElementById('selectTeamA');
    const selB = document.getElementById('selectTeamB');
    if (!selA || !selB) return;

    const optionsHtml = teamsCache.length
        ? teamsCache.map((t, idx) => {
            const id = getTeamId(t);
            return `<option value="${escapeHtml(id)}">${escapeHtml(getTeamName(t, idx))}</option>`;
        }).join('')
        : '<option value="">Нет команд в игре</option>';

    selA.innerHTML = optionsHtml;
    selB.innerHTML = optionsHtml;

    if (selectedA) selA.value = String(selectedA);
    if (selectedB) selB.value = String(selectedB);
}

function fillMatchForm() {
    const matchId = String(document.getElementById('editorMatchSelect')?.value || '').trim();
    const match = finishedMatchesCache.find((m) => getMatchId(m) === matchId);

    if (!match) {
        populateTeamSelects('', '');
        document.getElementById('scoreTeamA').value = '0';
        document.getElementById('scoreTeamB').value = '0';
        setEditorEnabled(false);
        renderGameTeamsOverview(false);
        return;
    }

    const teamAId = match?.team_a_id ?? getTeamId(teamsCache[0]) ?? '';
    const teamBId = match?.team_b_id ?? getTeamId(teamsCache[1]) ?? '';
    populateTeamSelects(teamAId, teamBId);

    document.getElementById('scoreTeamA').value = String(match?.team_a_score ?? 0);
    document.getElementById('scoreTeamB').value = String(match?.team_b_score ?? 0);
    setEditorEnabled(true);
    renderGameTeamsOverview(true);
}

function openFinishedMatchesPopup() {
    if (!finishedMatchesCache.length) return;
    const currentId = String(document.getElementById('editorMatchSelect')?.value || '').trim();
    const popupList = document.getElementById('finishedMatchesPopupList');
    if (!popupList) return;

    popupList.innerHTML = finishedMatchesCache.map((m, idx) => {
        const id = getMatchId(m);
        const selectedClass = id === currentId ? ' is-selected' : '';
        return `<button type="button" class="editor-popup-item${selectedClass}" data-popup-match-id="${escapeHtml(id)}">${escapeHtml(formatMatchLabel(m, idx))}</button>`;
    }).join('');

    popupList.querySelectorAll('[data-popup-match-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const pickedId = btn.getAttribute('data-popup-match-id') || '';
            const matchSelect = document.getElementById('editorMatchSelect');
            if (matchSelect && pickedId) {
                matchSelect.value = pickedId;
                setStatus('', false);
                fillMatchForm();
            }
            closeFinishedMatchesPopup();
        });
    });

    document.getElementById('finishedMatchesPopup')?.classList.add('is-open');
}

function closeFinishedMatchesPopup() {
    document.getElementById('finishedMatchesPopup')?.classList.remove('is-open');
}

function getTeamMembers(team) {
    const teamId = getTeamId(team);
    const rawMembers = Array.isArray(team?.players)
        ? team.players
        : (Array.isArray(team?.members) ? team.members : []);

    if (rawMembers.length) {
        return rawMembers.map((p) => {
            const key = typeof p === 'string' ? p : getPlayerKey(p);
            const found = rosterPlayersCache.find((rp) => getPlayerKey(rp) === key);
            const label = typeof p === 'object' && p !== null
                ? getPlayerName(p)
                : (found ? getPlayerName(found) : `Игрок ${String(key).slice(0, 8)}`);
            return { key, label };
        }).filter((m) => Boolean(m.key));
    }

    return lineupsCache
        .filter((l) => String(l?.team_id || '') === teamId)
        .map((l) => {
            const key = getPlayerKey(l);
            const found = rosterPlayersCache.find((rp) => getPlayerKey(rp) === key);
            return {
                key,
                label: l?.player_name || (found ? getPlayerName(found) : `Игрок ${String(key).slice(0, 8)}`),
            };
        })
        .filter((m) => Boolean(m.key));
}

async function handleAssignPlayerToTeam(teamId, playerId) {
    const gameId = String(document.getElementById('editorGameSelect')?.value || '').trim();
    const matchId = String(document.getElementById('editorMatchSelect')?.value || '').trim();
    const match = finishedMatchesCache.find((m) => getMatchId(m) === matchId);
    if (!gameId || !teamId || !playerId || !match || !isFinishedMatch(match)) return;

    setStatus('', false);
    try {
        await apiFetch(`/api/match/lineups${getEditQuery()}`, {
            method: 'POST',
            body: JSON.stringify({
                game_id: gameId,
                team_id: teamId,
                player_id: playerId,
            }),
        });
        setStatus('Игрок добавлен в состав команды', false);
        await loadGameTeams(gameId);
        fillMatchForm();
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Ошибка назначения игрока', true);
    }
}

async function handleReplacePlayerInTeam(teamId, oldPlayerId, newPlayerId) {
    const gameId = String(document.getElementById('editorGameSelect')?.value || '').trim();
    const matchId = String(document.getElementById('editorMatchSelect')?.value || '').trim();
    const match = finishedMatchesCache.find((m) => getMatchId(m) === matchId);
    if (!gameId || !oldPlayerId || !newPlayerId || oldPlayerId === newPlayerId || !match || !isFinishedMatch(match)) return;

    setStatus('', false);
    try {
        if (matchId && teamId) {
            await apiFetch(`/api/match/substitutions${getEditQuery()}`, {
                method: 'POST',
                body: JSON.stringify({
                    game_id: gameId,
                    match_id: matchId,
                    team_id: teamId,
                    starter_player_id: oldPlayerId,
                    substitute_player_id: newPlayerId,
                    played_full_set: false,
                    update_lineup: true,
                }),
            });
        } else {
            await apiFetch(`/api/match/lineups/replace${getEditQuery()}`, {
                method: 'POST',
                body: JSON.stringify({
                    game_id: gameId,
                    old_player_id: oldPlayerId,
                    new_player_id: newPlayerId,
                    team_id: teamId || null,
                }),
            });
        }
        setStatus('Замена в составе сохранена', false);
        await loadGameTeams(gameId);
        fillMatchForm();
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Ошибка замены игрока', true);
    }
}

function renderGameTeamsOverview(canEdit = false) {
    const container = document.getElementById('matchLineupContainer');
    if (!container) return;

    if (!canEdit) {
        container.innerHTML = '<div class="editor-muted">Редактирование доступно только для завершённых матчей</div>';
        return;
    }

    if (!teamsCache.length) {
        container.innerHTML = '<div class="editor-muted">Команды игры не найдены</div>';
        return;
    }

    const playerOptionsHtml = rosterPlayersCache
        .map((p) => {
            const key = getPlayerKey(p);
            return `<option value="${escapeHtml(key)}">${escapeHtml(getPlayerName(p))}</option>`;
        })
        .join('');

    container.innerHTML = `
        <div class="editor-lineup-grid">
            ${teamsCache.map((team, idx) => {
                const teamId = getTeamId(team);
                const members = getTeamMembers(team);
                const membersHtml = members.length
                    ? members.map((m) => `
                        <div class="editor-player-item">
                            <span class="editor-player-name">${escapeHtml(m.label)}</span>
                            <button type="button" class="editor-btn-mini" data-replace-trigger="${escapeHtml(teamId)}" data-old-player="${escapeHtml(m.key)}">Заменить</button>
                        </div>
                    `).join('')
                    : '<div class="editor-muted">Игроки в составе не указаны</div>';

                return `
                    <div class="editor-team-box" data-team-box="${escapeHtml(teamId)}">
                        <div class="editor-team-title">${escapeHtml(getTeamName(team, idx))}</div>
                        <div class="editor-player-list">${membersHtml}</div>
                        <div class="editor-add-row">
                            <select class="modal-select" data-assign-select="${escapeHtml(teamId)}">
                                <option value="">+ Игрок в состав</option>
                                ${playerOptionsHtml}
                            </select>
                            <button type="button" class="editor-btn-mini" data-assign-btn="${escapeHtml(teamId)}">Назначить</button>
                        </div>
                    </div>
                `;
            }).join('')}
        </div>
    `;

    container.querySelectorAll('[data-assign-btn]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const tId = btn.getAttribute('data-assign-btn');
            const sel = container.querySelector(`[data-assign-select="${tId}"]`);
            const pId = String(sel?.value || '').trim();
            if (tId && pId) {
                await handleAssignPlayerToTeam(tId, pId);
            }
        });
    });

    container.querySelectorAll('[data-replace-trigger]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const tId = btn.getAttribute('data-replace-trigger');
            const oldPId = btn.getAttribute('data-old-player');
            const box = container.querySelector(`[data-team-box="${tId}"]`);
            const sel = box?.querySelector(`[data-assign-select="${tId}"]`);
            const newPId = String(sel?.value || '').trim();
            if (!newPId) {
                setStatus('Выберите нового игрока в выпадающем списке команды для замены', true);
                return;
            }
            await handleReplacePlayerInTeam(tId, oldPId, newPId);
        });
    });
}

async function loadGameTeams(gameId) {
    teamsCache = [];
    lineupsCache = [];
    rosterPlayersCache = [];
    if (!gameId) return;

    const game = gamesCache.find((g) => getGameId(g) === gameId);
    const targetChatId = game?.chat_id ?? game?.group_id ?? chatId;

    const [playersRes, teamsRes, stateRes] = await Promise.all([
        targetChatId
            ? apiFetch(`/api/signups/players?chat_id=${encodeURIComponent(targetChatId)}`).catch(() => null)
            : Promise.resolve(null),
        apiFetch(`/api/match/${encodeURIComponent(gameId)}/teams`).catch(() => null),
        apiFetch(`/api/match/${encodeURIComponent(gameId)}/state${getEditQuery()}`).catch(() => null),
    ]);

    rosterPlayersCache = Array.isArray(playersRes?.players)
        ? playersRes.players
        : (Array.isArray(playersRes) ? playersRes : []);
    teamsCache = Array.isArray(teamsRes?.teams)
        ? teamsRes.teams
        : (Array.isArray(teamsRes) ? teamsRes : (Array.isArray(stateRes?.teams) ? stateRes.teams : []));
    lineupsCache = Array.isArray(stateRes?.lineups) ? stateRes.lineups : [];
}

async function loadMatchesForGame(gameId, preferredMatchId = '') {
    const sel = document.getElementById('editorMatchSelect');
    finishedMatchesCache = [];
    setEditorEnabled(false);

    if (!gameId) {
        sel.innerHTML = '<option value="">Выберите игровой день</option>';
        fillMatchForm();
        return;
    }

    sel.innerHTML = '<option value="">Загрузка матчей...</option>';
    await loadGameTeams(gameId);

    try {
        const res = await apiFetch(`/api/match/${encodeURIComponent(gameId)}/matches`);
        const allMatches = Array.isArray(res?.matches) ? res.matches : [];
        finishedMatchesCache = allMatches.filter(isFinishedMatch);

        if (!finishedMatchesCache.length) {
            sel.innerHTML = '<option value="">Завершённых матчей за день нет</option>';
            fillMatchForm();
            return;
        }

        sel.innerHTML = finishedMatchesCache.map((m, idx) => {
            const id = getMatchId(m);
            const selected = preferredMatchId && id === preferredMatchId ? 'selected' : '';
            return `<option value="${escapeHtml(id)}" ${selected}>${escapeHtml(formatMatchLabel(m, idx))}</option>`;
        }).join('');

        fillMatchForm();
    } catch (err) {
        sel.innerHTML = '<option value="">Не удалось загрузить матчи</option>';
        setStatus(err?.data?.detail || err?.message || 'Ошибка загрузки матчей', true);
        fillMatchForm();
    }
}

async function loadGames() {
    const sel = document.getElementById('editorGameSelect');
    try {
        const res = await apiFetch('/api/signups/my-games');
        const raw = Array.isArray(res) ? res : (Array.isArray(res?.games) ? res.games : []);
        const all = raw.map((item) => item?.game || item).filter(Boolean);
        const filtered = chatId
            ? all.filter((g) => String(g.chat_id ?? g.group_id ?? '') === chatId)
            : all;
        gamesCache = filtered.length ? filtered : all;

        if (!gamesCache.length) {
            sel.innerHTML = '<option value="">Нет доступных игр</option>';
            setEditorEnabled(false);
            return;
        }

        sel.innerHTML = gamesCache.map((g) => {
            const id = getGameId(g);
            const selected = initialGameId && id === initialGameId ? 'selected' : '';
            return `<option value="${escapeHtml(id)}" ${selected}>${escapeHtml(formatGameOption(g))}</option>`;
        }).join('');

        const activeId = String(sel.value || '').trim();
        syncBackLink();
        await loadMatchesForGame(activeId);
    } catch (err) {
        sel.innerHTML = '<option value="">Ошибка загрузки игр</option>';
        setEditorEnabled(false);
        setStatus(err?.data?.detail || err?.message || 'Не удалось загрузить игры', true);
    }
}

async function handleSaveMatch() {
    const gameId = String(document.getElementById('editorGameSelect')?.value || '').trim();
    const matchId = String(document.getElementById('editorMatchSelect')?.value || '').trim();
    const match = finishedMatchesCache.find((m) => getMatchId(m) === matchId);
    if (!gameId || !matchId || !match || !isFinishedMatch(match)) {
        setStatus('Редактировать можно только завершённые матчи', true);
        return;
    }

    const teamAId = String(document.getElementById('selectTeamA')?.value || '').trim();
    const teamBId = String(document.getElementById('selectTeamB')?.value || '').trim();
    const scoreA = Math.max(0, Number(document.getElementById('scoreTeamA')?.value ?? 0) || 0);
    const scoreB = Math.max(0, Number(document.getElementById('scoreTeamB')?.value ?? 0) || 0);

    const btn = document.getElementById('btnSaveMatchScore');
    if (btn) btn.disabled = true;
    setStatus('', false);

    try {
        await apiFetch(`/api/match/matches/${encodeURIComponent(matchId)}/score${getEditQuery()}`, {
            method: 'PATCH',
            body: JSON.stringify({
                team_a_score: scoreA,
                team_b_score: scoreB,
                ...(teamAId ? { team_a_id: teamAId } : {}),
                ...(teamBId ? { team_b_id: teamBId } : {}),
                match_status: 'finished',
                spawn_next_match: false,
            }),
        });
        setStatus('Изменения завершённого матча сохранены', false);
        await loadMatchesForGame(gameId, matchId);
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Ошибка сохранения матча', true);
    } finally {
        if (btn) btn.disabled = false;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    tg?.ready?.();
    tg?.expand?.();
    syncBackLink();

    document.getElementById('editorGameSelect')?.addEventListener('change', async (e) => {
        syncBackLink();
        setStatus('', false);
        await loadMatchesForGame(String(e.target.value || '').trim());
    });

    document.getElementById('editorMatchSelect')?.addEventListener('change', () => {
        setStatus('', false);
        fillMatchForm();
    });

    document.getElementById('btnOpenMatchPopup')?.addEventListener('click', openFinishedMatchesPopup);
    document.getElementById('btnCloseMatchPopup')?.addEventListener('click', closeFinishedMatchesPopup);
    document.getElementById('finishedMatchesPopup')?.addEventListener('click', (e) => {
        if (e.target.id === 'finishedMatchesPopup') closeFinishedMatchesPopup();
    });

    document.getElementById('btnSaveMatchScore')?.addEventListener('click', handleSaveMatch);
    loadGames();
});