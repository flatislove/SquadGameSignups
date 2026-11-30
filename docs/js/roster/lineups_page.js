import { apiFetch } from '../core/api.js';
import { tg, getStartParam } from '../core/tg.js';
import { mountBalanceModal } from './balance_modal.js';
import {
    initGroupActivityCatalog,
    loadDayRecords,
    renderDayPlayerRecords,
} from './day_activities.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GAME_PREFIX = 'game_';
const LINEUPS_SAVE_BATCH_SIZE = 3;

let currentGameId = null;
let currentGroupId = null;
let hasStartapp = false;
let allowClosedEdit = false;
let teams = [
    { id: null, localKey: 'local_1', name: 'Команда 1' },
    { id: null, localKey: 'local_2', name: 'Команда 2' }
];
let allPlayers = [];
let selectedPlayerKey = null;
let activityCatalog = [];
let dayRecords = [];
let daySummary = null;
let draggedPlayerIdx = null;
let balanceModal = null;

function readStartParam() {
    return typeof getStartParam === 'function'
        ? (getStartParam() || tg?.initDataUnsafe?.start_param || '')
        : (tg?.initDataUnsafe?.start_param || '');
}

function escapeAttrOrText(raw) {
    return String(raw ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function getTeamKey(team) {
    return team.id != null ? String(team.id) : team.localKey;
}

function extractPlayerUuid(p) {
    const candidates = [
        p?.player_id,
        p?.player?.id,
        p?.user?.player_id,
        p?.id
    ];
    for (const c of candidates) {
        if (c != null && UUID_RE.test(String(c))) {
            return String(c);
        }
    }
    return null;
}

function getBalancerPlayerId(p, idx) {
    return p.id || p.rawId || `player_${idx}`;
}

function formatErrorMessage(err) {
    if (!err) return 'Неизвестная ошибка';
    if (err.status === 409 || err.statusCode === 409) {
        return 'Игра закрыта или отменена (409 Conflict). Изменения заблокированы';
    }
    if (typeof err === 'string') return err;
    if (typeof err.message === 'string' && err.message && err.message !== '[object Object]') {
        return err.message;
    }
    const detail = err.detail || err.error || err.data;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail)) {
        return detail.map((item) => item?.msg || JSON.stringify(item)).join('; ');
    }
    if (detail && typeof detail === 'object') {
        return detail.message || detail.msg || JSON.stringify(detail);
    }
    try {
        const json = JSON.stringify(err);
        return json && json !== '{}' ? json : 'Ошибка запроса';
    } catch (_) {
        return 'Ошибка запроса';
    }
}

function resolveGameId() {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('game_id') || params.get('gameId');
    if (fromQuery) return String(fromQuery).trim();

    const startParam = readStartParam();
    if (startParam && startParam.startsWith(GAME_PREFIX)) {
        return startParam.slice(GAME_PREFIX.length).trim();
    }
    return null;
}

function detectAllowClosedEdit() {
    const params = new URLSearchParams(window.location.search);
    return params.get('allow_closed_edit') === 'true' || params.get('allow_closed_edit') === '1';
}

function withClosedQuery(url) {
    if (!allowClosedEdit) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}allow_closed_edit=true`;
}

function detectFromGroup() {
    const params = new URLSearchParams(window.location.search);
    const startParam = readStartParam();
    return Boolean(
        params.get('from') === 'group' ||
        (startParam && startParam.startsWith(GAME_PREFIX)) ||
        params.has('startapp') ||
        params.has('tgWebAppStartParam')
    );
}

function setupBackButton() {
    const backBtn = document.getElementById('lineupsBackBtn');
    if (!backBtn) return;

    if (hasStartapp) {
        backBtn.style.display = 'none';
        return;
    }

    backBtn.style.display = 'inline-flex';
    backBtn.onclick = () => {
        if (currentGameId) {
            window.location.href = `match.html?game_id=${encodeURIComponent(currentGameId)}`;
        } else if (window.history.length > 1 && document.referrer) {
            window.history.back();
        } else {
            window.location.href = 'menu.html';
        }
    };
}

async function postWithFallback(primaryUrl, fallbackUrl, options) {
    try {
        return await apiFetch(withClosedQuery(primaryUrl), options);
    } catch (err) {
        const statusCode = err?.status || err?.statusCode || 0;
        if (statusCode === 404 || statusCode === 405) {
            return await apiFetch(withClosedQuery(fallbackUrl), options);
        }
        throw err;
    }
}

function getSelectedPlayer() {
    if (!allPlayers.length) return null;
    if (selectedPlayerKey) {
        const found = allPlayers.find((p, idx) => String(getBalancerPlayerId(p, idx)) === String(selectedPlayerKey));
        if (found) return found;
    }
    return allPlayers[0];
}

function refreshDayRecordsView(latestSummary = null) {
    const container = document.getElementById('dayPlayerRecordsContainer');
    const labelEl = document.getElementById('selectedActivityPlayerLabel');
    const activePlayer = getSelectedPlayer();

    if (labelEl) {
        labelEl.textContent = activePlayer
            ? `Игрок: ${activePlayer.name}`
            : 'Нет игроков для записи';
    }

    if (!container) return;
    if (!currentGameId || !activePlayer) {
        container.innerHTML = '<div class="lb-muted">Выберите игру и игрока</div>';
        return;
    }

    const playerIdStr = String(activePlayer.id || activePlayer.rawId);
    renderDayPlayerRecords(container, {
        gameId: currentGameId,
        matchId: null,
        playerId: playerIdStr,
        catalog: activityCatalog,
        records: dayRecords,
        summary: latestSummary || daySummary,
        onUpdated: async (mutationRes) => {
            if (mutationRes?.summary) {
                daySummary = mutationRes.summary;
            }
            const loaded = await loadDayRecords(currentGameId, null);
            dayRecords = loaded.records;
            daySummary = loaded.summary || daySummary;
            refreshDayRecordsView(daySummary);
        },
    });
}

async function loadActivitiesForGameAndGroup(gameId, groupId) {
    const catalogContainer = document.getElementById('groupActivityCatalogContainer');
    if (groupId) {
        try {
            const catData = await apiFetch(`/api/lineup-balance/groups/${encodeURIComponent(groupId)}/activities`);
            activityCatalog = Array.isArray(catData?.activities) ? catData.activities : [];
        } catch (_) {
            activityCatalog = [];
        }
        if (catalogContainer) {
            await initGroupActivityCatalog(catalogContainer, groupId);
        }
    } else {
        activityCatalog = [];
        if (catalogContainer) {
            catalogContainer.innerHTML = '<div class="lb-muted">Группа не определена</div>';
        }
    }

    if (gameId) {
        try {
            const loaded = await loadDayRecords(gameId, null);
            dayRecords = loaded.records;
            daySummary = loaded.summary;
        } catch (_) {
            dayRecords = [];
            daySummary = null;
        }
    } else {
        dayRecords = [];
        daySummary = null;
    }

    refreshDayRecordsView(daySummary);
}

function applyBalancedVariant(variant) {
    const variantTeams = Array.isArray(variant?.teams) ? variant.teams : [];
    if (!variantTeams.length) return;

    const existingBySlot = new Map(teams.map((t, idx) => [idx, t]));
    teams = variantTeams.map((vt, idx) => {
        const prev = existingBySlot.get(idx);
        return {
            id: prev?.id ?? null,
            localKey: prev?.localKey || `local_${idx + 1}`,
            name: vt.name || prev?.name || `Команда ${idx + 1}`
        };
    });

    const playerToTeamKey = new Map();
    variantTeams.forEach((vt, idx) => {
        const tKey = getTeamKey(teams[idx]);
        (vt.player_ids || []).forEach((pid) => {
            playerToTeamKey.set(String(pid), tKey);
        });
    });

    allPlayers.forEach((p, idx) => {
        const keyId = String(getBalancerPlayerId(p, idx));
        p.teamKey = playerToTeamKey.get(keyId) || null;
    });

    renderTeamsAndPlayers();
    showStatus(`⚡ Применён вариант #${variant.variant_id}. Составы можно поправить вручную перед сохранением.`, false);
}

async function init() {
    try {
        tg?.ready?.();
        tg?.expand?.();

        hasStartapp = detectFromGroup();
        allowClosedEdit = detectAllowClosedEdit();
        currentGameId = resolveGameId();

        setupBackButton();
        renderTeamsAndPlayers();
        refreshDayRecordsView();

        balanceModal = mountBalanceModal({
            triggerBtnId: 'btnAutoSplitIcon',
            getGameId: () => currentGameId,
            getGroupId: () => currentGroupId,
            getTeamNames: () => teams.map((t, idx) => (t.name || '').trim() || `Команда ${idx + 1}`),
            getUnassignedPlayerIds: () => allPlayers
                .map((p, idx) => (!p.teamKey ? String(getBalancerPlayerId(p, idx)) : null))
                .filter(Boolean),
            getInitialConfig: () => ({
                teamsCount: teams.length,
                teamSize: Math.max(1, Math.ceil((allPlayers.length || 12) / Math.max(2, teams.length))),
            }),
            getPlayers: () => allPlayers.map((p, idx) => ({
                player_id: String(getBalancerPlayerId(p, idx)),
                name: p.name,
                gender: p.gender || 'unknown',
                mu: Number.isFinite(p.mu) ? p.mu : 25.0,
                sigma: Number.isFinite(p.sigma) ? p.sigma : 8.333,
            })),
            onSelectVariant: applyBalancedVariant,
        });

        document.getElementById('btnAddTeam')?.addEventListener('click', handleAddTeam);
        document.getElementById('btnSaveTeams')?.addEventListener('click', saveTeamsAndLineups);
        document.getElementById('gameSelect')?.addEventListener('change', async (e) => {
            currentGameId = e.target.value || null;
            selectedPlayerKey = null;
            setupBackButton();
            if (currentGameId) {
                await loadMatchData(currentGameId);
            } else {
                currentGroupId = null;
                allPlayers = [];
                renderTeamsAndPlayers();
                await loadActivitiesForGameAndGroup(null, null);
            }
        });

        if (currentGameId) {
            await loadMatchData(currentGameId);
        } else {
            await loadGamesList();
        }
    } catch (err) {
        console.error(err);
        showStatus('Ошибка инициализации: ' + formatErrorMessage(err), true);
    }
}

function handleAddTeam() {
    const nextIndex = teams.length + 1;
    teams.push({
        id: null,
        localKey: `local_${nextIndex}_${Date.now().toString().slice(-4)}`,
        name: `Команда ${nextIndex}`
    });
    renderTeamsAndPlayers();
}

function handleRemoveTeam(teamKey) {
    if (teams.length <= 2) {
        showStatus('Должно оставаться минимум 2 команды', true);
        return;
    }
    teams = teams.filter((t) => getTeamKey(t) !== teamKey);
    allPlayers.forEach((p) => {
        if (p.teamKey === teamKey) {
            p.teamKey = null;
        }
    });
    renderTeamsAndPlayers();
}

async function loadGamesList() {
    const selContainer = document.getElementById('gameSelectorContainer');
    const sel = document.getElementById('gameSelect');
    if (selContainer) selContainer.classList.remove('is-hidden');

    try {
        const res = await apiFetch('/api/signups/my-games');
        const games = Array.isArray(res) ? res : (Array.isArray(res?.games) ? res.games : []);
        if (!games.length) {
            showStatus('Нет доступных игр', true);
            return;
        }

        if (sel) {
            sel.innerHTML = '<option value="">-- Выберите игру --</option>' + games.map((item) => {
                const g = item.game || item;
                const id = g.game_id || g.id;
                const title = g.venue_name || g.venue?.name || g.game_title || g.title || g.loc_name || `Игра #${id}`;
                return `<option value="${escapeAttrOrText(id)}">${escapeAttrOrText(title)}</option>`;
            }).join('');
        }
    } catch (e) {
        showStatus('Не удалось загрузить список игр: ' + formatErrorMessage(e), true);
    }
}

async function loadMatchData(gameId) {
    showStatus('Загрузка состава...', false);
    try {
        const [signupRes, matchStateRes] = await Promise.all([
            apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`).catch((err) => {
                console.warn('Signups status request failed:', err);
                return null;
            }),
            apiFetch(`/api/match/${encodeURIComponent(gameId)}/state`).catch(async (err) => {
                console.warn('Match state request failed, trying gameplay state:', err);
                return apiFetch(`/api/gameplay/${encodeURIComponent(gameId)}/state`).catch(() => null);
            })
        ]);

        if (!matchStateRes && !signupRes) {
            showStatus('Не удалось загрузить данные игры и список записанных игроков', true);
            allPlayers = [];
            renderTeamsAndPlayers();
            await loadActivitiesForGameAndGroup(gameId, null);
            return;
        }

        currentGroupId =
            matchStateRes?.group_id ||
            matchStateRes?.chat_id ||
            signupRes?.group_id ||
            signupRes?.chat_id ||
            matchStateRes?.game?.chat_id ||
            signupRes?.game?.chat_id ||
            null;

        const dbTeams = Array.isArray(matchStateRes?.teams) ? matchStateRes.teams : [];
        if (dbTeams.length > 0) {
            teams = dbTeams.map((t, idx) => ({
                id: t.id != null ? String(t.id) : null,
                localKey: `local_${idx + 1}`,
                name: t.name || `Команда ${idx + 1}`
            }));
            while (teams.length < 2) {
                const n = teams.length + 1;
                teams.push({ id: null, localKey: `local_${n}`, name: `Команда ${n}` });
            }
        } else {
            teams = [
                { id: null, localKey: 'local_1', name: 'Команда 1' },
                { id: null, localKey: 'local_2', name: 'Команда 2' }
            ];
        }

        const roster =
            signupRes?.signups ||
            signupRes?.players ||
            signupRes?.confirmed_players ||
            matchStateRes?.players ||
            [];

        const dbLineups = Array.isArray(matchStateRes?.lineups) ? matchStateRes.lineups : [];
        const playerToTeamMap = new Map();
        dbLineups.forEach((l) => {
            if (l.player_id != null && l.team_id != null) {
                playerToTeamMap.set(String(l.player_id), String(l.team_id));
            }
        });

        allPlayers = (Array.isArray(roster) ? roster : []).map((p, i) => {
            const uuid = extractPlayerUuid(p);
            const fallbackId = String(p.user_id ?? p.id ?? i);
            const pname = p.user_name || p.name || `Игрок #${fallbackId}`;
            const mappedTeamId = uuid ? playerToTeamMap.get(uuid) || null : null;
            const gRaw = String(p.gender || p.player?.gender || 'unknown').toLowerCase();
            const gender = gRaw === 'male' || gRaw === 'female' ? gRaw : 'unknown';
            const muVal = Number(p.mu ?? p.trueskill_mu ?? p.player?.mu ?? 25.0);
            const sigmaVal = Number(p.sigma ?? p.trueskill_sigma ?? p.player?.sigma ?? 8.333);
            return {
                id: uuid,
                rawId: fallbackId,
                isUuid: Boolean(uuid),
                name: pname,
                gender,
                mu: Number.isFinite(muVal) ? muVal : 25.0,
                sigma: Number.isFinite(sigmaVal) ? sigmaVal : 8.333,
                teamKey: mappedTeamId
            };
        });

        if (allPlayers.length > 0) {
            const stillExists = selectedPlayerKey
                ? allPlayers.some((p, idx) => String(getBalancerPlayerId(p, idx)) === String(selectedPlayerKey))
                : false;
            if (!stillExists) {
                selectedPlayerKey = String(getBalancerPlayerId(allPlayers[0], 0));
            }
        } else {
            selectedPlayerKey = null;
        }

        renderTeamsAndPlayers();
        await loadActivitiesForGameAndGroup(gameId, currentGroupId);

        if (allPlayers.length === 0) {
            showStatus('На эту игру пока никто не записан', false);
        } else {
            showStatus('', false);
        }
    } catch (e) {
        showStatus('Ошибка загрузки матча: ' + formatErrorMessage(e), true);
    }
}

function resolveDropTeamKey(clientX, clientY) {
    const target = document.elementFromPoint(clientX, clientY);
    const dropContainer = target?.closest('.team-column, .unassigned-box');
    if (!dropContainer) return undefined;
    if (dropContainer.classList.contains('unassigned-box')) return null;
    const zone = dropContainer.querySelector('.drop-zone');
    return zone ? (zone.dataset.teamKey || null) : null;
}

function attachDropZoneEvents(zoneEl, targetTeamKey) {
    zoneEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        zoneEl.closest('.team-column, .unassigned-box')?.classList.add('is-drop-target');
    });

    zoneEl.addEventListener('dragleave', () => {
        zoneEl.closest('.team-column, .unassigned-box')?.classList.remove('is-drop-target');
    });

    zoneEl.addEventListener('drop', (e) => {
        e.preventDefault();
        zoneEl.closest('.team-column, .unassigned-box')?.classList.remove('is-drop-target');
        if (draggedPlayerIdx !== null && allPlayers[draggedPlayerIdx]) {
            allPlayers[draggedPlayerIdx].teamKey = targetTeamKey || null;
            draggedPlayerIdx = null;
            renderTeamsAndPlayers();
        }
    });
}

function createPlayerCard(player, playerIdx) {
    const card = document.createElement('div');
    const playerKey = String(getBalancerPlayerId(player, playerIdx));
    const isSelected = selectedPlayerKey === playerKey;
    card.className = isSelected ? 'player-item is-selected' : 'player-item';
    card.draggable = true;

    card.addEventListener('click', () => {
        selectedPlayerKey = playerKey;
        renderTeamsAndPlayers();
        refreshDayRecordsView(daySummary);
    });

    card.addEventListener('dragstart', () => {
        draggedPlayerIdx = playerIdx;
        card.classList.add('is-dragging');
    });

    card.addEventListener('dragend', () => {
        draggedPlayerIdx = null;
        card.classList.remove('is-dragging');
        document.querySelectorAll('.is-drop-target').forEach((el) => el.classList.remove('is-drop-target'));
    });

    card.addEventListener('touchstart', () => {
        draggedPlayerIdx = playerIdx;
        card.classList.add('is-dragging');
    }, { passive: true });

    card.addEventListener('touchmove', (e) => {
        if (draggedPlayerIdx === null) return;
        const touch = e.touches[0];
        if (!touch) return;
        const target = document.elementFromPoint(touch.clientX, touch.clientY);
        const dropContainer = target?.closest('.team-column, .unassigned-box');
        document.querySelectorAll('.is-drop-target').forEach((el) => {
            if (el !== dropContainer) el.classList.remove('is-drop-target');
        });
        if (dropContainer) {
            dropContainer.classList.add('is-drop-target');
        }
    }, { passive: true });

    card.addEventListener('touchend', (e) => {
        if (draggedPlayerIdx === null) return;
        const touch = e.changedTouches[0];
        if (touch) {
            const newKey = resolveDropTeamKey(touch.clientX, touch.clientY);
            if (newKey !== undefined) {
                allPlayers[draggedPlayerIdx].teamKey = newKey;
            }
        }
        draggedPlayerIdx = null;
        card.classList.remove('is-dragging');
        document.querySelectorAll('.is-drop-target').forEach((el) => el.classList.remove('is-drop-target'));
        renderTeamsAndPlayers();
    });

    const handle = document.createElement('span');
    handle.className = 'player-drag-handle';
    handle.textContent = '⋮⋮';

    const nameEl = document.createElement('span');
    nameEl.className = 'player-name-label';
    nameEl.textContent = player.name;

    card.appendChild(handle);
    card.appendChild(nameEl);
    return card;
}

function renderTeamsAndPlayers() {
    const grid = document.getElementById('teamsGrid');
    const unassignedZone = document.getElementById('playersUnassigned');
    if (!grid || !unassignedZone) return;

    grid.innerHTML = '';
    unassignedZone.innerHTML = '';

    const validTeamKeys = new Set(teams.map(getTeamKey));
    allPlayers.forEach((p) => {
        if (p.teamKey && !validTeamKeys.has(p.teamKey)) {
            p.teamKey = null;
        }
    });

    teams.forEach((team, tIdx) => {
        const tKey = getTeamKey(team);
        const col = document.createElement('div');
        col.className = 'team-column';

        const headerRow = document.createElement('div');
        headerRow.className = 'team-col-header';

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'team-header-input';
        input.value = team.name;
        input.addEventListener('input', (e) => {
            teams[tIdx].name = e.target.value;
        });

        headerRow.appendChild(input);

        if (teams.length > 2) {
            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'btn-remove-team';
            delBtn.textContent = '✕';
            delBtn.title = 'Удалить команду';
            delBtn.addEventListener('click', () => handleRemoveTeam(tKey));
            headerRow.appendChild(delBtn);
        }

        const zone = document.createElement('div');
        zone.className = 'drop-zone';
        zone.dataset.teamKey = tKey;
        attachDropZoneEvents(zone, tKey);

        const teamPlayers = allPlayers
            .map((p, idx) => ({ p, idx }))
            .filter(({ p }) => p.teamKey === tKey);

        if (!teamPlayers.length) {
            const emptyEl = document.createElement('div');
            emptyEl.className = 'drop-zone-empty';
            emptyEl.textContent = 'Перетащите игроков сюда';
            zone.appendChild(emptyEl);
        } else {
            teamPlayers.forEach(({ p, idx }) => {
                zone.appendChild(createPlayerCard(p, idx));
            });
        }

        col.appendChild(headerRow);
        col.appendChild(zone);
        grid.appendChild(col);
    });

    attachDropZoneEvents(unassignedZone, null);

    const unassignedPlayers = allPlayers
        .map((p, idx) => ({ p, idx }))
        .filter(({ p }) => !p.teamKey);

    if (!unassignedPlayers.length) {
        unassignedZone.innerHTML = '<div class="unassigned-empty">Все игроки распределены</div>';
    } else {
        unassignedPlayers.forEach(({ p, idx }) => {
            unassignedZone.appendChild(createPlayerCard(p, idx));
        });
    }
}

async function runInBatches(items, batchSize, worker) {
    for (let i = 0; i < items.length; i += batchSize) {
        const chunk = items.slice(i, i + batchSize);
        await Promise.all(chunk.map(worker));
    }
}

async function saveTeamsAndLineups() {
    if (!currentGameId) {
        showStatus('Сначала выберите игру', true);
        return;
    }

    const btn = document.getElementById('btnSaveTeams');
    if (btn) btn.disabled = true;
    showStatus('Сохранение...', false);

    try {
        const gameIdStr = String(currentGameId);
        const keyToSavedTeamId = new Map();

        for (let i = 0; i < teams.length; i++) {
            const team = teams[i];
            const oldKey = getTeamKey(team);
            const cleanName = (team.name || '').trim() || `Команда ${i + 1}`;
            const query = team.id ? `?team_id=${encodeURIComponent(String(team.id))}` : '';

            const res = await postWithFallback(
                `/api/match/teams${query}`,
                `/api/gameplay/teams${query}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        game_id: gameIdStr,
                        name: cleanName
                    })
                }
            );

            const savedId = res?.team?.id != null ? String(res.team.id) : (team.id ? String(team.id) : null);
            teams[i].id = savedId;
            teams[i].name = cleanName;
            if (savedId) {
                keyToSavedTeamId.set(oldKey, savedId);
            }
        }

        allPlayers.forEach((p) => {
            if (p.teamKey && keyToSavedTeamId.has(p.teamKey)) {
                p.teamKey = keyToSavedTeamId.get(p.teamKey);
            }
        });

        const uuidPlayers = allPlayers.filter((p) => p.id && p.isUuid);
        const skippedWithoutUuid = allPlayers.filter((p) => p.teamKey && !p.isUuid);

        await runInBatches(uuidPlayers, LINEUPS_SAVE_BATCH_SIZE, (p) =>
            postWithFallback(
                '/api/match/lineups',
                '/api/gameplay/lineups',
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        game_id: gameIdStr,
                        team_id: p.teamKey ? String(p.teamKey) : null,
                        player_id: String(p.id)
                    })
                }
            )
        );

        renderTeamsAndPlayers();
        if (skippedWithoutUuid.length > 0) {
            showStatus(
                `✅ Сохранено (пропущены без UUID: ${skippedWithoutUuid.map((x) => x.name).join(', ')})`,
                false
            );
        } else {
            showStatus('✅ Составы и команды сохранены', false);
        }
    } catch (e) {
        showStatus('Ошибка сохранения: ' + formatErrorMessage(e), true);
    } finally {
        if (btn) btn.disabled = false;
    }
}

function showStatus(msg, isError) {
    const el = document.getElementById('statusMessage');
    if (!el) return;
    el.classList.remove('is-error', 'is-success');
    if (msg) {
        el.classList.add(isError ? 'is-error' : 'is-success');
    }
    el.textContent = msg;
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}