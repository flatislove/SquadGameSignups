import { loadDayRecords, renderDayPlayerRecords } from './day_activities.js';
import {
    lineupState,
    getTeamKey,
    getPlayerKey,
    getSelectedPlayer,
    showStatus,
} from './lineup-store.js';

export function setupBackButton() {
    const backBtn = document.getElementById('lineupsBackBtn');
    if (!backBtn) return;

    if (lineupState.hasStartapp) {
        backBtn.style.display = 'none';
        return;
    }

    backBtn.style.display = 'inline-flex';
    backBtn.onclick = () => {
        if (lineupState.currentGameId) {
            window.location.href = `match.html?game_id=${encodeURIComponent(lineupState.currentGameId)}`;
        } else if (window.history.length > 1 && document.referrer) {
            window.history.back();
        } else {
            window.location.href = 'menu.html';
        }
    };
}

export function refreshDayRecordsView(latestSummary = null) {
    const container = document.getElementById('dayPlayerRecordsContainer');
    const labelEl = document.getElementById('selectedActivityPlayerLabel');
    const activePlayer = getSelectedPlayer();

    if (labelEl) {
        labelEl.textContent = activePlayer
            ? `Игрок: ${activePlayer.name}`
            : 'Нажмите на игрока для записи активности';
    }

    if (!container) return;
    if (!lineupState.currentGameId || !activePlayer) {
        container.innerHTML = '<div class="lb-muted">Выберите игру и игрока</div>';
        return;
    }

    const activeIdx = Math.max(0, lineupState.allPlayers.indexOf(activePlayer));
    const playerIdStr = getPlayerKey(activePlayer, activeIdx);
    renderDayPlayerRecords(container, {
        gameId: lineupState.currentGameId,
        matchId: null,
        playerId: playerIdStr,
        catalog: lineupState.activityCatalog,
        records: lineupState.dayRecords,
        summary: latestSummary || lineupState.daySummary,
        onUpdated: async (mutationRes) => {
            if (mutationRes?.summary) {
                lineupState.daySummary = mutationRes.summary;
            }
            const loaded = await loadDayRecords(lineupState.currentGameId, null);
            lineupState.dayRecords = loaded.records;
            lineupState.daySummary = loaded.summary || lineupState.daySummary;
            refreshDayRecordsView(lineupState.daySummary);
        },
    });
}

export function applyBalancedVariant(variant) {
    const variantTeams = Array.isArray(variant?.teams) ? variant.teams : [];
    if (!variantTeams.length) return;

    const existingBySlot = new Map(lineupState.teams.map((t, idx) => [idx, t]));
    lineupState.teams = variantTeams.map((vt, idx) => {
        const prev = existingBySlot.get(idx);
        return {
            id: prev?.id ?? null,
            localKey: prev?.localKey || `local_${idx + 1}`,
            name: vt.name || prev?.name || `Команда ${idx + 1}`,
        };
    });

    const playerToTeamKey = new Map();
    variantTeams.forEach((vt, idx) => {
        const tKey = getTeamKey(lineupState.teams[idx]);
        (vt.player_ids || []).forEach((pid) => {
            if (pid != null && String(pid).trim() !== '') {
                playerToTeamKey.set(String(pid).trim(), tKey);
            }
        });
    });

    lineupState.allPlayers.forEach((p, idx) => {
        const keyId = getPlayerKey(p, idx);
        p.teamKey = playerToTeamKey.get(keyId) || null;
    });

    renderTeamsAndPlayers();
    showStatus(`⚡ Применён вариант #${variant.variant_id}. Составы можно поправить вручную перед сохранением.`, false);
}

export function handleAddTeam() {
    const nextIndex = lineupState.teams.length + 1;
    lineupState.teams.push({
        id: null,
        localKey: `local_${nextIndex}_${Date.now().toString().slice(-4)}`,
        name: `Команда ${nextIndex}`,
    });
    renderTeamsAndPlayers();
}

export function handleRemoveTeam(teamKey) {
    if (lineupState.teams.length <= 2) {
        showStatus('Должно оставаться минимум 2 команды', true);
        return;
    }
    lineupState.teams = lineupState.teams.filter((t) => getTeamKey(t) !== teamKey);
    lineupState.allPlayers.forEach((p) => {
        if (p.teamKey === teamKey) {
            p.teamKey = null;
        }
    });
    renderTeamsAndPlayers();
}

export function handleResetLineups() {
    lineupState.allPlayers.forEach((p) => {
        p.teamKey = null;
    });
    renderTeamsAndPlayers();
    showStatus('↺ Все игроки возвращены в нераспределённые', false);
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
        if (lineupState.draggedPlayerIdx !== null && lineupState.allPlayers[lineupState.draggedPlayerIdx]) {
            lineupState.allPlayers[lineupState.draggedPlayerIdx].teamKey = targetTeamKey || null;
            lineupState.draggedPlayerIdx = null;
            renderTeamsAndPlayers();
        }
    });
}

function createPlayerCard(player, playerIdx) {
    const card = document.createElement('div');
    const playerKey = getPlayerKey(player, playerIdx);
    const isSelected = lineupState.selectedPlayerKey === playerKey;
    card.className = isSelected ? 'player-item is-selected' : 'player-item';
    card.draggable = true;

    card.addEventListener('click', () => {
        lineupState.selectedPlayerKey = playerKey;
        renderTeamsAndPlayers();
        refreshDayRecordsView(lineupState.daySummary);
    });

    card.addEventListener('dragstart', () => {
        lineupState.draggedPlayerIdx = playerIdx;
        card.classList.add('is-dragging');
    });

    card.addEventListener('dragend', () => {
        lineupState.draggedPlayerIdx = null;
        card.classList.remove('is-dragging');
        document.querySelectorAll('.is-drop-target').forEach((el) => el.classList.remove('is-drop-target'));
    });

    card.addEventListener('touchstart', () => {
        lineupState.draggedPlayerIdx = playerIdx;
        card.classList.add('is-dragging');
    }, { passive: true });

    card.addEventListener('touchmove', (e) => {
        if (lineupState.draggedPlayerIdx === null) return;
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
        if (lineupState.draggedPlayerIdx === null) return;
        const touch = e.changedTouches[0];
        if (touch) {
            const newKey = resolveDropTeamKey(touch.clientX, touch.clientY);
            if (newKey !== undefined) {
                lineupState.allPlayers[lineupState.draggedPlayerIdx].teamKey = newKey;
            }
        }
        lineupState.draggedPlayerIdx = null;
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

export function renderTeamsAndPlayers() {
    const grid = document.getElementById('teamsGrid');
    const unassignedZone = document.getElementById('playersUnassigned');
    if (!grid || !unassignedZone) return;

    grid.innerHTML = '';
    unassignedZone.innerHTML = '';

    const validTeamKeys = new Set(lineupState.teams.map(getTeamKey));
    lineupState.allPlayers.forEach((p) => {
        if (p.teamKey && !validTeamKeys.has(p.teamKey)) {
            p.teamKey = null;
        }
    });

    lineupState.teams.forEach((team, tIdx) => {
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
            lineupState.teams[tIdx].name = e.target.value;
        });

        headerRow.appendChild(input);

        if (lineupState.teams.length > 2) {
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

        const teamPlayers = lineupState.allPlayers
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

    const unassignedPlayers = lineupState.allPlayers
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