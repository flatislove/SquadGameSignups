<!DOCTYPE html>
<html lang="ru">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Редактор матчей - Squad Game Signups</title>
    <script src="https://telegram.org/js/telegram-web-app.js"></script>
    <link rel="stylesheet" href="css/match-and-menu.css">
    <link rel="stylesheet" href="css/lineup_balance.css">
    <style>
        .editor-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 15px;
        }
        .editor-title {
            margin: 0;
            font-size: 18px;
            flex: 1;
            text-align: center;
        }
        .editor-header-spacer {
            width: 56px;
        }
        .editor-card {
            margin-bottom: 14px;
            padding: 12px;
            border-radius: 10px;
            background: rgba(255, 255, 255, 0.04);
            border: 1px solid rgba(128, 128, 128, 0.2);
        }
        .editor-card-title {
            margin: 0 0 10px 0;
            font-size: 15px;
        }
        .editor-status {
            margin-bottom: 12px;
            font-size: 14px;
            text-align: center;
            min-height: 20px;
        }
        .editor-status.is-error {
            color: #ff6b6b;
        }
        .editor-status.is-success {
            color: #4ade80;
        }
        .editor-muted {
            opacity: 0.72;
            font-size: 13px;
        }
        .editor-teams-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 8px;
            margin-bottom: 10px;
        }
        .editor-score-grid {
            display: grid;
            grid-template-columns: 1fr auto 1fr;
            gap: 8px;
            align-items: center;
            margin-bottom: 10px;
        }
        .editor-score-sep {
            text-align: center;
            font-weight: 700;
            opacity: 0.8;
            padding-top: 18px;
        }
        .editor-lineup-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 10px;
            margin-bottom: 10px;
        }
        .editor-team-box {
            padding: 10px;
            border-radius: 8px;
            background: rgba(255, 255, 255, 0.03);
            border: 1px solid rgba(128, 128, 128, 0.18);
        }
        .editor-team-title {
            font-size: 13px;
            font-weight: 700;
            margin-bottom: 8px;
        }
        .editor-player-list {
            display: flex;
            flex-direction: column;
            gap: 6px;
            margin-bottom: 8px;
        }
        .editor-player-item {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            padding: 6px 8px;
            border-radius: 6px;
            background: rgba(255, 255, 255, 0.04);
            font-size: 12px;
        }
        .editor-player-name {
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .editor-btn-mini {
            padding: 4px 8px;
            border-radius: 6px;
            border: 1px solid rgba(128, 128, 128, 0.35);
            background: rgba(255, 255, 255, 0.06);
            color: inherit;
            font-size: 11px;
            font-weight: 600;
            cursor: pointer;
            flex-shrink: 0;
        }
        .editor-add-row {
            display: flex;
            gap: 6px;
        }
        .editor-actions-row {
            display: flex;
            gap: 8px;
            flex-wrap: wrap;
        }
        .editor-actions-row > button {
            flex: 1;
        }
        @media (max-width: 520px) {
            .editor-teams-grid,
            .editor-lineup-grid {
                grid-template-columns: 1fr;
            }
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="editor-header">
            <a href="menu.html" id="editorBackBtn" class="back-btn">← Меню</a>
            <h2 class="editor-title">✏️ Редактор матчей</h2>
            <span class="editor-header-spacer"></span>
        </div>

        <div id="editorStatus" class="editor-status"></div>

        <div class="editor-card">
            <div class="form-group">
                <label for="editorGameSelect">Игровой день:</label>
                <select id="editorGameSelect" class="modal-select">
                    <option value="">Загрузка игровых дней...</option>
                </select>
            </div>
            <div class="form-group" style="margin-bottom: 0;">
                <label for="editorMatchSelect">Матч дня:</label>
                <select id="editorMatchSelect" class="modal-select">
                    <option value="">Выберите матч</option>
                </select>
            </div>
        </div>

        <div class="editor-card" id="matchScoreCard">
            <h3 class="editor-card-title">Команды, счёт и статус матча</h3>
            <div id="matchScoreForm">
                <div class="editor-teams-grid">
                    <div class="form-group" style="margin-bottom: 0;">
                        <label for="selectTeamA">Команда А:</label>
                        <select id="selectTeamA" class="modal-select"></select>
                    </div>
                    <div class="form-group" style="margin-bottom: 0;">
                        <label for="selectTeamB">Команда Б:</label>
                        <select id="selectTeamB" class="modal-select"></select>
                    </div>
                </div>
                <div class="editor-score-grid">
                    <div>
                        <label for="scoreTeamA">Счёт А</label>
                        <input type="number" id="scoreTeamA" class="modal-select" min="0" step="1" value="0">
                    </div>
                    <div class="editor-score-sep">:</div>
                    <div>
                        <label for="scoreTeamB">Счёт Б</label>
                        <input type="number" id="scoreTeamB" class="modal-select" min="0" step="1" value="0">
                    </div>
                </div>
                <div class="form-group">
                    <label for="matchStatusSelect">Статус матча:</label>
                    <select id="matchStatusSelect" class="modal-select">
                        <option value="scheduled">Запланирован</option>
                        <option value="live">Идёт</option>
                        <option value="finished">Завершён</option>
                    </select>
                </div>
                <div class="editor-actions-row">
                    <button type="button" id="btnSaveMatchScore" class="btn-primary">Сохранить матч</button>
                </div>
            </div>
        </div>

        <div class="editor-card" id="matchLineupCard">
            <h3 class="editor-card-title">Составы и замены</h3>
            <div id="matchLineupContainer">
                <div class="editor-muted">Выберите игру для просмотра составов</div>
            </div>
        </div>
    </div>

    <script type="module">
        import { apiFetch } from './js/core/api.js';
        import { tg } from './js/core/tg.js';
        import { escapeHtml } from './js/core/ui.js';

        const params = new URLSearchParams(window.location.search);
        const initialGameId = (params.get('game_id') || params.get('gameId') || '').trim();
        const chatId = (params.get('chat_id') || params.get('chatId') || '').trim();
        const allowClosedEdit = params.get('allow_closed_edit') === '1';

        let gamesCache = [];
        let matchesCache = [];
        let teamsCache = [];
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
            const st = game?.status || 'open';
            return `${dateStr} — ${title} [${st}]`;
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
                player.name ||
                player.full_name ||
                player.display_name ||
                player.username ||
                `Игрок ${getPlayerKey(player).slice(0, 8)}`
            ).trim();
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
            const match = matchesCache.find((m) => getMatchId(m) === matchId);

            const teamAId = match?.team_a_id ?? getTeamId(teamsCache[0]) ?? '';
            const teamBId = match?.team_b_id ?? getTeamId(teamsCache[1]) ?? '';
            populateTeamSelects(teamAId, teamBId);

            document.getElementById('scoreTeamA').value = String(match?.team_a_score ?? 0);
            document.getElementById('scoreTeamB').value = String(match?.team_b_score ?? 0);
            document.getElementById('matchStatusSelect').value = String(match?.match_status || 'scheduled');
        }

        async function handleAssignPlayerToTeam(teamId, playerId) {
            const gameId = String(document.getElementById('editorGameSelect')?.value || '').trim();
            if (!gameId || !teamId || !playerId) return;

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
            } catch (err) {
                setStatus(err?.data?.detail || err?.message || 'Ошибка назначения игрока', true);
            }
        }

        async function handleReplacePlayerInTeam(teamId, oldPlayerId, newPlayerId) {
            const gameId = String(document.getElementById('editorGameSelect')?.value || '').trim();
            const matchId = String(document.getElementById('editorMatchSelect')?.value || '').trim();
            if (!gameId || !oldPlayerId || !newPlayerId || oldPlayerId === newPlayerId) return;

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
            } catch (err) {
                setStatus(err?.data?.detail || err?.message || 'Ошибка замены игрока', true);
            }
        }

        function renderGameTeamsOverview() {
            const container = document.getElementById('matchLineupContainer');
            if (!container) return;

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
                        const rawMembers = Array.isArray(team?.players)
                            ? team.players
                            : (Array.isArray(team?.members) ? team.members : []);
                        const membersHtml = rawMembers.length
                            ? rawMembers.map((p) => {
                                const key = typeof p === 'string' ? p : getPlayerKey(p);
                                const found = rosterPlayersCache.find((rp) => getPlayerKey(rp) === key);
                                const label = typeof p === 'object' && p !== null
                                    ? getPlayerName(p)
                                    : (found ? getPlayerName(found) : `Игрок ${String(key).slice(0, 8)}`);
                                return `
                                    <div class="editor-player-item">
                                        <span class="editor-player-name">${escapeHtml(label)}</span>
                                        <button type="button" class="editor-btn-mini" data-replace-trigger="${escapeHtml(teamId)}" data-old-player="${escapeHtml(key)}">Заменить</button>
                                    </div>
                                `;
                            }).join('')
                            : '<div class="editor-muted">Состав в ответе не передан</div>';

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
            rosterPlayersCache = [];
            if (!gameId) {
                populateTeamSelects();
                renderGameTeamsOverview();
                return;
            }

            const game = gamesCache.find((g) => getGameId(g) === gameId);
            const targetChatId = game?.chat_id ?? game?.group_id ?? chatId;

            if (targetChatId) {
                try {
                    const pRes = await apiFetch(`/api/signups/players?chat_id=${encodeURIComponent(targetChatId)}`);
                    rosterPlayersCache = Array.isArray(pRes?.players) ? pRes.players : (Array.isArray(pRes) ? pRes : []);
                } catch (_) {
                    rosterPlayersCache = [];
                }
            }

            try {
                const tRes = await apiFetch(`/api/match/${encodeURIComponent(gameId)}/teams`);
                teamsCache = Array.isArray(tRes?.teams) ? tRes.teams : (Array.isArray(tRes) ? tRes : []);
            } catch (_) {
                teamsCache = [];
            }

            renderGameTeamsOverview();
        }

        async function loadMatchesForGame(gameId) {
            const sel = document.getElementById('editorMatchSelect');
            matchesCache = [];
            if (!gameId) {
                sel.innerHTML = '<option value="">Выберите игровой день</option>';
                fillMatchForm();
                return;
            }

            sel.innerHTML = '<option value="">Загрузка матчей...</option>';
            await loadGameTeams(gameId);

            try {
                const res = await apiFetch(`/api/match/${encodeURIComponent(gameId)}/matches`);
                matchesCache = Array.isArray(res?.matches) ? res.matches : [];
                if (!matchesCache.length) {
                    sel.innerHTML = '<option value="">Матчей за день нет</option>';
                    fillMatchForm();
                    return;
                }

                const teamNameById = new Map(
                    teamsCache.map((t, idx) => [getTeamId(t), getTeamName(t, idx)])
                );

                sel.innerHTML = matchesCache.map((m, idx) => {
                    const id = getMatchId(m);
                    const order = m?.match_order ?? m?.set_number ?? (idx + 1);
                    const aName = teamNameById.get(String(m?.team_a_id || '')) || 'Команда А';
                    const bName = teamNameById.get(String(m?.team_b_id || '')) || 'Команда Б';
                    const scA = m?.team_a_score ?? 0;
                    const scB = m?.team_b_score ?? 0;
                    const st = m?.match_status || 'scheduled';
                    return `<option value="${escapeHtml(id)}">Матч #${escapeHtml(String(order))}: ${escapeHtml(aName)} ${escapeHtml(String(scA))}:${escapeHtml(String(scB))} ${escapeHtml(bName)} [${escapeHtml(String(st))}]</option>`;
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
                setStatus(err?.data?.detail || err?.message || 'Не удалось загрузить игры', true);
            }
        }

        async function handleSaveMatch() {
            const gameId = String(document.getElementById('editorGameSelect')?.value || '').trim();
            const matchId = String(document.getElementById('editorMatchSelect')?.value || '').trim();
            if (!gameId || !matchId) {
                setStatus('Выберите игру и матч', true);
                return;
            }

            const teamAId = String(document.getElementById('selectTeamA')?.value || '').trim();
            const teamBId = String(document.getElementById('selectTeamB')?.value || '').trim();
            const scoreA = Math.max(0, Number(document.getElementById('scoreTeamA')?.value ?? 0) || 0);
            const scoreB = Math.max(0, Number(document.getElementById('scoreTeamB')?.value ?? 0) || 0);
            const matchStatus = String(document.getElementById('matchStatusSelect')?.value || 'scheduled');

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
                        match_status: matchStatus,
                        spawn_next_match: false,
                    }),
                });
                setStatus('Изменения матча сохранены', false);
                await loadMatchesForGame(gameId);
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

            document.getElementById('btnSaveMatchScore')?.addEventListener('click', handleSaveMatch);
            loadGames();
        });
    </script>
</body>
</html>