import { escapeHtml, openSection } from './menu-page.js';
import { apiFetch } from '../core/api.js';

const RELOAD_DELAY_MS = 800;

let selectedGameId = null;
let currentSettingsGameId = null;
let currentSettingsTeams = [];
let isSavingTeams = false;
let saveButtonInitialized = false;

function withClosedEdit(url) {
    if (!window.ALLOW_CLOSED_EDIT) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}allow_closed_edit=true`;
}

function formatTimeHm(rawTime) {
    const val = String(rawTime ?? '').trim();
    if (!val) return '';
    const match = val.match(/^(\d{1,2}):(\d{2})(?::\d{2})?/);
    if (match) {
        return `${match[1].padStart(2, '0')}:${match[2]}`;
    }
    return val;
}

function getSignupPlayerKey(player) {
    if (!player || typeof player !== 'object') return '';
    const nestedUser = player.user || {};
    const nestedPlayer = player.player || {};
    const val =
        player.user_id ??
        player.telegram_id ??
        player.player_id ??
        nestedUser.id ??
        nestedPlayer.id ??
        player.id;
    return val != null ? String(val).trim() : '';
}

function signupMatchesKey(signup, key) {
    if (!signup || !key) return false;
    const k = String(key).trim();
    const candidates = [
        signup.user_id,
        signup.telegram_id,
        signup.player_id,
        signup.id,
        signup.user?.id,
        signup.player?.id,
    ];
    return candidates.some((c) => c != null && String(c).trim() === k);
}

function getPlayerDisplayName(player) {
    const nested = player?.user || {};
    return (
        player?.name ||
        player?.user_name ||
        player?.first_name ||
        player?.username ||
        nested.first_name ||
        nested.username ||
        `Игрок ${getSignupPlayerKey(player)}`
    );
}

function setSettingsBanner(errorEl, message, tone = 'error') {
    if (!errorEl) return;
    if (!message) {
        errorEl.style.display = 'none';
        errorEl.textContent = '';
        return;
    }
    errorEl.textContent = message;
    errorEl.style.color = tone === 'success' ? '#2e9e5b' : '#d9534f';
    errorEl.style.display = 'block';
}

function syncPlayerCardTeam(card, newTid) {
    const tidStr = newTid ? String(newTid) : '';
    card.dataset.teamId = tidStr;

    const dotEl = card.querySelector('span');
    if (dotEl) {
        dotEl.style.background = tidStr ? '#2e9e5b' : '#e68a1e';
    }

    const sel = card.querySelector('select');
    if (sel && sel.value !== tidStr) {
        sel.value = tidStr;
    }

    if (tidStr) {
        const targetZone = document.querySelector(`[data-drop-zone="true"][data-team-id="${tidStr}"]`);
        if (targetZone) targetZone.appendChild(card);
    } else {
        const playersList = document.getElementById('playersList');
        if (playersList) playersList.appendChild(card);
    }
}

export function initGameSection() {
    const gameSelect = document.getElementById('gameSelect');
    const btnGameStart = document.getElementById('btnGameStart');
    const btnGameSettings = document.getElementById('btnGameSettings');

    document.getElementById('menu-game')?.addEventListener('click', () => {
        loadGamesForDropdown();
        updateGameButtons(null);
    });

    gameSelect?.addEventListener('change', (e) => {
        updateGameButtons(e.target.value);
    });

    btnGameStart?.addEventListener('click', () => {
        if (!selectedGameId) return;
        window.location.href = `signup.html?game_id=${encodeURIComponent(selectedGameId)}`;
    });

    btnGameSettings?.addEventListener('click', () => {
        if (!selectedGameId) return;
        currentSettingsGameId = selectedGameId;
        openSection('gameSettingsSection');
        loadGameSettings(selectedGameId);
    });

    document.querySelectorAll('[data-back-to-game]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            document.querySelectorAll('.section-view').forEach((el) => el.classList.remove('is-open'));
            const target = document.getElementById('gameSection');
            if (target) target.classList.add('is-open');
        });
    });

    wireSaveButton();
}

async function loadGamesForDropdown() {
    const gameSelect = document.getElementById('gameSelect');
    if (!gameSelect) return;
    gameSelect.innerHTML = '<option value="">Загрузка игр...</option>';
    try {
        const res = await apiFetch('/api/signups/my-games');
        const games = Array.isArray(res?.games) ? res.games : [];
        gameSelect.innerHTML = '<option value="">— Выберите игру —</option>';
        games.forEach((item) => {
            const g = item.game || {};
            const dateStr = g.date || 'Уточняется';
            const formattedStartTime = formatTimeHm(g.start_time ?? g.time_start);
            const timeStr = formattedStartTime ? ` ${formattedStartTime}` : '';
            const locStr = g.venue_name || g.venue?.name || g.loc_name || 'Площадка';
            const option = document.createElement('option');
            option.value = String(g.id ?? item.game_id ?? '');
            option.textContent = `${dateStr}${timeStr} — ${locStr}`;
            gameSelect.appendChild(option);
        });
        if (games.length === 0) {
            gameSelect.innerHTML = '<option value="">Нет доступных игр</option>';
        }
    } catch (err) {
        console.error('Failed to load games for dropdown:', err);
        gameSelect.innerHTML = '<option value="">Ошибка загрузки игр</option>';
    }
}

function updateGameButtons(gameId) {
    selectedGameId = gameId || null;
    const btnGameStart = document.getElementById('btnGameStart');
    const btnGameSettings = document.getElementById('btnGameSettings');
    const gameInfo = document.getElementById('gameInfo');

    if (!selectedGameId) {
        if (btnGameStart) btnGameStart.disabled = true;
        if (btnGameSettings) btnGameSettings.style.display = 'none';
        if (gameInfo) gameInfo.style.display = 'none';
        return;
    }
    if (btnGameStart) btnGameStart.disabled = false;
    checkAdminForGame(selectedGameId);
}

async function checkAdminForGame(gameId) {
    const btnGameSettings = document.getElementById('btnGameSettings');
    const gameInfo = document.getElementById('gameInfo');
    try {
        const res = await apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`);
        if (btnGameSettings) {
            btnGameSettings.style.display = res?.is_admin ? 'block' : 'none';
        }
        const g = res?.game || {};
        if (gameInfo) {
            const title = escapeHtml(g.venue_name || g.venue?.name || g.title || g.name || 'Игра');
            const statusText = escapeHtml(res?.status || g.status || '-');
            gameInfo.innerHTML = `
                <div style="font-weight: bold; margin-bottom: 4px;">${title}</div>
                <div style="color: gray; font-size: 12px;">Статус: ${statusText}</div>
            `;
            gameInfo.style.display = 'block';
        }
    } catch (err) {
        console.error('Failed to check admin status:', err);
        if (btnGameSettings) btnGameSettings.style.display = 'none';
        if (gameInfo) gameInfo.style.display = 'none';
    }
}

export async function loadGameSettings(gameId) {
    currentSettingsGameId = gameId;
    const errorEl = document.getElementById('gameSettingsError');
    setSettingsBanner(errorEl, '');

    const playersList = document.getElementById('playersList');
    const teamsContainer = document.getElementById('teamsContainer');
    const actionsList = document.getElementById('actionsList');

    if (playersList) playersList.innerHTML = '<div style="color: gray; font-size: 13px;">Загрузка...</div>';
    if (teamsContainer) teamsContainer.innerHTML = '<div style="color: gray; font-size: 13px;">Загрузка...</div>';
    if (actionsList) actionsList.innerHTML = '<div style="color: gray; font-size: 13px;">Загрузка...</div>';

    try {
        const [stateRes, statusRes] = await Promise.all([
            apiFetch(withClosedEdit(`/api/match/${encodeURIComponent(gameId)}/state`)),
            apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`),
        ]);

        const teams = Array.isArray(stateRes?.teams) ? stateRes.teams : [];
        const lineups = Array.isArray(stateRes?.lineups) ? stateRes.lineups : [];
        const actions = Array.isArray(stateRes?.actions) ? stateRes.actions : [];
        const signups = Array.isArray(statusRes?.signups) ? statusRes.signups : [];

        const playerTeamMap = {};
        lineups.forEach((l) => {
            if (l.player_id != null && l.team_id != null) {
                const rawPid = String(l.player_id).trim();
                const matchedSignup = signups.find((s) => signupMatchesKey(s, rawPid));
                const canonicalKey = matchedSignup ? getSignupPlayerKey(matchedSignup) : rawPid;
                if (canonicalKey) {
                    playerTeamMap[canonicalKey] = String(l.team_id);
                }
            }
        });

        let teamsToRender = teams.slice();
        if (teamsToRender.length === 0) {
            teamsToRender = [
                { id: 'new_1', name: 'Команда 1', _new: true },
                { id: 'new_2', name: 'Команда 2', _new: true },
                { id: 'new_3', name: 'Команда 3', _new: true },
            ];
        }
        currentSettingsTeams = teamsToRender;

        renderTeams(teamsContainer, teamsToRender, signups, playerTeamMap);
        renderPlayers(playersList, signups, playerTeamMap);
        syncTeamSelectLabels();

        const commActions = await import('./community-actions.js');
        commActions.renderActions(actionsList, actions);
        commActions.wireAddActionButton(gameId);
    } catch (err) {
        console.error('Failed to load game settings:', err);
        setSettingsBanner(errorEl, `Ошибка загрузки: ${err?.message || 'Неизвестная ошибка'}`, 'error');
    }
}

function syncTeamSelectLabels() {
    const teamInputs = Array.from(document.querySelectorAll('input[data-team-id]'));
    const teamOptions = teamInputs.map((input) => ({
        id: String(input.dataset.teamId || ''),
        name: (input.value || '').trim() || 'Команда',
    }));

    document.querySelectorAll('select[data-player-id]').forEach((select) => {
        const currentVal = String(select.value || '');
        select.innerHTML = '';

        const noneOpt = document.createElement('option');
        noneOpt.value = '';
        noneOpt.textContent = '— Без команды —';
        select.appendChild(noneOpt);

        teamOptions.forEach((t) => {
            const opt = document.createElement('option');
            opt.value = t.id;
            opt.textContent = t.name;
            if (t.id === currentVal) opt.selected = true;
            select.appendChild(opt);
        });
    });
}

function renderTeams(container, teams, signups, playerTeamMap) {
    if (!container) return;
    container.innerHTML = '';

    teams.forEach((team, idx) => {
        const teamIdStr = String(team.id);
        const teamEl = document.createElement('div');
        teamEl.style.border = '1px solid rgba(128,128,128,0.16)';
        teamEl.style.borderRadius = '10px';
        teamEl.style.padding = '10px';
        teamEl.style.background = 'var(--tg-theme-secondary-bg-color, #f5f5f5)';
        teamEl.style.display = 'flex';
        teamEl.style.flexDirection = 'column';
        teamEl.style.gap = '8px';

        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.value = team.name || `Команда ${idx + 1}`;
        nameInput.style.padding = '6px 8px';
        nameInput.style.borderRadius = '6px';
        nameInput.style.border = '1px solid rgba(128,128,128,0.16)';
        nameInput.style.fontSize = '14px';
        nameInput.style.color = 'inherit';
        nameInput.style.background = 'var(--tg-theme-bg-color, #fff)';
        nameInput.dataset.teamId = teamIdStr;
        nameInput.addEventListener('input', syncTeamSelectLabels);
        teamEl.appendChild(nameInput);

        const zone = document.createElement('div');
        zone.style.border = '2px dashed rgba(128,128,128,0.3)';
        zone.style.borderRadius = '8px';
        zone.style.padding = '8px';
        zone.style.minHeight = '60px';
        zone.style.background = 'var(--tg-theme-bg-color, #fff)';
        zone.dataset.teamId = teamIdStr;
        zone.dataset.dropZone = 'true';
        zone.classList.add('drop-zone');

        const teamPlayers = signups.filter((s) => {
            const pKey = getSignupPlayerKey(s);
            return pKey && playerTeamMap[pKey] === teamIdStr;
        });
        teamPlayers.forEach((p) => {
            zone.appendChild(createPlayerCard(getSignupPlayerKey(p), getPlayerDisplayName(p), teamIdStr));
        });

        teamEl.appendChild(zone);
        container.appendChild(teamEl);
    });

    setupDropZones();
}

function renderPlayers(container, signups, playerTeamMap) {
    if (!container) return;
    container.innerHTML = '';

    const assignedPlayerIds = new Set(Object.keys(playerTeamMap));
    const unassigned = signups.filter((s) => {
        const pKey = getSignupPlayerKey(s);
        return pKey && !assignedPlayerIds.has(pKey);
    });

    if (unassigned.length === 0) {
        container.innerHTML =
            '<div style="color: gray; font-size: 13px; text-align: center; padding: 16px;">Все игроки распределены по командам</div>';
        return;
    }

    const label = document.createElement('div');
    label.style.fontWeight = 'bold';
    label.style.marginBottom = '4px';
    label.textContent = 'Без команды:';
    container.appendChild(label);

    unassigned.forEach((p) => {
        container.appendChild(createPlayerCard(getSignupPlayerKey(p), getPlayerDisplayName(p), ''));
    });
}

function createPlayerCard(playerId, name, teamId) {
    const pidStr = String(playerId || '');
    const tidStr = teamId ? String(teamId) : '';

    const card = document.createElement('div');
    card.className = 'game-player-card';
    card.style.padding = '8px 10px';
    card.style.borderRadius = '8px';
    card.style.background = 'var(--tg-theme-bg-color, #fff)';
    card.style.border = '1px solid rgba(128,128,128,0.16)';
    card.style.display = 'flex';
    card.style.alignItems = 'center';
    card.style.gap = '8px';
    card.dataset.playerId = pidStr;
    card.dataset.teamId = tidStr;

    const dot = document.createElement('span');
    dot.style.width = '8px';
    dot.style.height = '8px';
    dot.style.borderRadius = '50%';
    dot.style.background = tidStr ? '#2e9e5b' : '#e68a1e';
    card.appendChild(dot);

    const label = document.createElement('span');
    label.style.flex = '1';
    label.style.fontSize = '13px';
    label.style.color = 'inherit';
    label.textContent = name;
    card.appendChild(label);

    const teamSelect = document.createElement('select');
    teamSelect.style.fontSize = '12px';
    teamSelect.style.padding = '4px 6px';
    teamSelect.style.borderRadius = '6px';
    teamSelect.style.border = '1px solid rgba(128,128,128,0.16)';
    teamSelect.style.background = 'var(--tg-theme-secondary-bg-color, #f5f5f5)';
    teamSelect.style.color = 'inherit';
    teamSelect.dataset.playerId = pidStr;

    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = '— Без команды —';
    teamSelect.appendChild(noneOpt);

    const teamInputs = document.querySelectorAll('input[data-team-id]');
    teamInputs.forEach((input) => {
        const tid = String(input.dataset.teamId || '');
        const tname = (input.value || '').trim() || 'Команда';
        const opt = document.createElement('option');
        opt.value = tid;
        opt.textContent = tname;
        if (tid === tidStr) opt.selected = true;
        teamSelect.appendChild(opt);
    });

    teamSelect.addEventListener('change', (e) => {
        syncPlayerCardTeam(card, e.target.value);
    });
    card.appendChild(teamSelect);

    card.draggable = true;
    card.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/plain', pidStr);
        e.dataTransfer.effectAllowed = 'move';
        card.style.opacity = '0.5';
    });
    card.addEventListener('dragend', () => {
        card.style.opacity = '1';
    });

    return card;
}

function setupDropZones() {
    document.querySelectorAll('[data-drop-zone]').forEach((zone) => {
        zone.addEventListener('dragover', (e) => {
            e.preventDefault();
            zone.style.borderColor = '#2481cc';
        });
        zone.addEventListener('dragleave', () => {
            zone.style.borderColor = 'rgba(128,128,128,0.3)';
        });
        zone.addEventListener('drop', (e) => {
            e.preventDefault();
            const playerId = e.dataTransfer.getData('text/plain');
            const playerCard = document.querySelector(`.game-player-card[data-player-id="${playerId}"]`);
            if (playerCard) {
                syncPlayerCardTeam(playerCard, zone.dataset.teamId || '');
            }
            zone.style.borderColor = 'rgba(128,128,128,0.3)';
        });
    });
}

function wireSaveButton() {
    if (saveButtonInitialized) return;
    const saveBtn = document.getElementById('btnSaveTeams');
    if (!saveBtn) return;
    saveButtonInitialized = true;
    saveBtn.addEventListener('click', () => {
        saveTeamsAndLineups(currentSettingsGameId, currentSettingsTeams, saveBtn);
    });
}

async function saveTeamsAndLineups(gameId, teamsToRender, saveBtnEl = null) {
    if (isSavingTeams) return;
    isSavingTeams = true;

    const btn = saveBtnEl || document.getElementById('btnSaveTeams');
    const errorEl = document.getElementById('gameSettingsError');
    setSettingsBanner(errorEl, '');
    if (btn) btn.disabled = true;

    if (!gameId) {
        setSettingsBanner(errorEl, 'Ошибка: не указан ID игры для сохранения', 'error');
        isSavingTeams = false;
        if (btn) btn.disabled = false;
        return;
    }

    try {
        const idRemap = new Map();

        for (const team of teamsToRender) {
            const oldId = String(team.id);
            const input = document.querySelector(`input[data-team-id="${oldId}"]`);
            const newName = (input ? input.value.trim() : '') || team.name || 'Команда';
            const query = !team._new && team.id ? `?team_id=${encodeURIComponent(team.id)}` : '';

            const res = await apiFetch(withClosedEdit(`/api/match/teams${query}`), {
                method: 'POST',
                body: JSON.stringify({
                    game_id: String(gameId),
                    name: newName,
                }),
            });

            if (res?.team?.id) {
                const realId = String(res.team.id);
                idRemap.set(oldId, realId);
                team.id = realId;
                team._new = false;
            } else {
                idRemap.set(oldId, oldId);
            }
        }

        const cards = Array.from(document.querySelectorAll('.game-player-card[data-player-id]'));
        for (const card of cards) {
            const pid = card.dataset.playerId ? String(card.dataset.playerId) : '';
            if (!pid) continue;
            const rawTid = card.dataset.teamId ? String(card.dataset.teamId) : '';
            const mappedTid = rawTid ? (idRemap.get(rawTid) || rawTid) : '';

            if (mappedTid) {
                await apiFetch(withClosedEdit('/api/match/lineups'), {
                    method: 'POST',
                    body: JSON.stringify({
                        game_id: String(gameId),
                        team_id: String(mappedTid),
                        player_id: String(pid),
                    }),
                });
            } else {
                const delQuery = `?game_id=${encodeURIComponent(String(gameId))}&player_id=${encodeURIComponent(pid)}`;
                await apiFetch(withClosedEdit(`/api/match/lineups${delQuery}`), {
                    method: 'DELETE',
                }).catch(() => null);
            }
        }

        setSettingsBanner(errorEl, '✅ Сохранено успешно', 'success');
        setTimeout(() => loadGameSettings(gameId), RELOAD_DELAY_MS);
    } catch (err) {
        console.error('Failed to save teams/lineups:', err);
        setSettingsBanner(errorEl, `Ошибка сохранения: ${err?.message || 'Неизвестная ошибка'}`, 'error');
    } finally {
        isSavingTeams = false;
        if (btn) btn.disabled = false;
    }
}

export function getCurrentSettingsGameId() {
    return currentSettingsGameId;
}