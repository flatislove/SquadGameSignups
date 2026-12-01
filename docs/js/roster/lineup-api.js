import { apiFetch } from '../core/api.js';
import { initGroupActivityCatalog, loadDayRecords } from './day_activities.js';
import {
    LINEUPS_SAVE_BATCH_SIZE,
    lineupState,
    escapeAttrOrText,
    getTeamKey,
    resolvePlayerIdentityKey,
    getPlayerKey,
    formatErrorMessage,
    withClosedQuery,
    showStatus,
} from './lineup-store.js';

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

async function runInBatches(items, batchSize, worker) {
    for (let i = 0; i < items.length; i += batchSize) {
        const chunk = items.slice(i, i + batchSize);
        await Promise.all(chunk.map(worker));
    }
}

export async function loadGamesList() {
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

export async function loadActivitiesForGameAndGroup(gameId, groupId, onAfterLoad) {
    const catalogContainer = document.getElementById('groupActivityCatalogContainer');
    if (groupId) {
        try {
            const catData = await apiFetch(`/api/lineup-balance/groups/${encodeURIComponent(groupId)}/activities`);
            lineupState.activityCatalog = Array.isArray(catData?.activities) ? catData.activities : [];
        } catch (_) {
            lineupState.activityCatalog = [];
        }
        if (catalogContainer) {
            await initGroupActivityCatalog(catalogContainer, groupId);
        }
    } else {
        lineupState.activityCatalog = [];
        if (catalogContainer) {
            catalogContainer.innerHTML = '<div class="lb-muted">Группа не определена</div>';
        }
    }

    if (gameId) {
        try {
            const loaded = await loadDayRecords(gameId, null);
            lineupState.dayRecords = loaded.records;
            lineupState.daySummary = loaded.summary;
        } catch (_) {
            lineupState.dayRecords = [];
            lineupState.daySummary = null;
        }
    } else {
        lineupState.dayRecords = [];
        lineupState.daySummary = null;
    }

    if (typeof onAfterLoad === 'function') {
        onAfterLoad(lineupState.daySummary);
    }
}

export async function loadMatchData(gameId, { onRendered, onActivitiesLoaded } = {}) {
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
            }),
        ]);

        if (!matchStateRes && !signupRes) {
            showStatus('Не удалось загрузить данные игры и список записанных игроков', true);
            lineupState.allPlayers = [];
            if (typeof onRendered === 'function') onRendered();
            await loadActivitiesForGameAndGroup(gameId, null, onActivitiesLoaded);
            return;
        }

        lineupState.currentGroupId =
            matchStateRes?.group_id ||
            matchStateRes?.chat_id ||
            signupRes?.group_id ||
            signupRes?.chat_id ||
            matchStateRes?.game?.chat_id ||
            signupRes?.game?.chat_id ||
            null;

        const dbTeams = Array.isArray(matchStateRes?.teams) ? matchStateRes.teams : [];
        if (dbTeams.length > 0) {
            lineupState.teams = dbTeams.map((t, idx) => ({
                id: t.id != null ? String(t.id) : null,
                localKey: `local_${idx + 1}`,
                name: t.name || `Команда ${idx + 1}`,
            }));
            while (lineupState.teams.length < 2) {
                const n = lineupState.teams.length + 1;
                lineupState.teams.push({ id: null, localKey: `local_${n}`, name: `Команда ${n}` });
            }
        } else {
            lineupState.teams = [
                { id: null, localKey: 'local_1', name: 'Команда 1' },
                { id: null, localKey: 'local_2', name: 'Команда 2' },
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
            const lineKey = resolvePlayerIdentityKey(l, null);
            if (lineKey && l.team_id != null) {
                playerToTeamMap.set(lineKey, String(l.team_id));
            }
        });

        lineupState.allPlayers = (Array.isArray(roster) ? roster : []).map((p, i) => {
            const identityKey = resolvePlayerIdentityKey(p, i);
            const pname = p.user_name || p.name || `Игрок #${identityKey}`;
            const mappedTeamId = playerToTeamMap.get(identityKey) || null;
            const gRaw = String(p.gender || p.player?.gender || 'unknown').toLowerCase();
            const gender = gRaw === 'male' || gRaw === 'female' ? gRaw : 'unknown';
            const muVal = Number(p.mu ?? p.trueskill_mu ?? p.player?.mu ?? 25.0);
            const sigmaVal = Number(p.sigma ?? p.trueskill_sigma ?? p.player?.sigma ?? 8.333);
            return {
                id: identityKey,
                key: identityKey,
                rawId: identityKey,
                name: pname,
                gender,
                mu: Number.isFinite(muVal) ? muVal : 25.0,
                sigma: Number.isFinite(sigmaVal) ? sigmaVal : 8.333,
                teamKey: mappedTeamId,
            };
        });

        if (lineupState.allPlayers.length > 0) {
            const stillExists = lineupState.selectedPlayerKey
                ? lineupState.allPlayers.some(
                    (p, idx) => getPlayerKey(p, idx) === String(lineupState.selectedPlayerKey)
                )
                : false;
            if (!stillExists) {
                lineupState.selectedPlayerKey = getPlayerKey(lineupState.allPlayers[0], 0);
            }
        } else {
            lineupState.selectedPlayerKey = null;
        }

        if (typeof onRendered === 'function') onRendered();
        await loadActivitiesForGameAndGroup(gameId, lineupState.currentGroupId, onActivitiesLoaded);

        if (lineupState.allPlayers.length === 0) {
            showStatus('На эту игру пока никто не записан', false);
        } else {
            showStatus('', false);
        }
    } catch (e) {
        showStatus('Ошибка загрузки матча: ' + formatErrorMessage(e), true);
    }
}

export async function saveTeamsAndLineups(onAfterSave) {
    if (!lineupState.currentGameId) {
        showStatus('Сначала выберите игру', true);
        return;
    }

    const btn = document.getElementById('btnSaveTeams');
    if (btn) btn.disabled = true;
    showStatus('Сохранение...', false);

    try {
        const gameIdStr = String(lineupState.currentGameId);
        const keyToSavedTeamId = new Map();

        for (let i = 0; i < lineupState.teams.length; i++) {
            const team = lineupState.teams[i];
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
                        name: cleanName,
                    }),
                }
            );

            const savedId = res?.team?.id != null ? String(res.team.id) : (team.id ? String(team.id) : null);
            lineupState.teams[i].id = savedId;
            lineupState.teams[i].name = cleanName;
            if (savedId) {
                keyToSavedTeamId.set(oldKey, savedId);
            }
        }

        lineupState.allPlayers.forEach((p) => {
            if (p.teamKey && keyToSavedTeamId.has(p.teamKey)) {
                p.teamKey = keyToSavedTeamId.get(p.teamKey);
            }
        });

        const assignablePlayers = lineupState.allPlayers
            .map((p, idx) => ({
                playerKey: getPlayerKey(p, idx),
                teamId: p.teamKey ? String(p.teamKey) : null,
            }))
            .filter((item) => Boolean(item.playerKey));

        await runInBatches(assignablePlayers, LINEUPS_SAVE_BATCH_SIZE, (entry) =>
            postWithFallback(
                '/api/match/lineups',
                '/api/gameplay/lineups',
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        game_id: gameIdStr,
                        team_id: entry.teamId,
                        player_id: entry.playerKey,
                    }),
                }
            )
        );

        if (typeof onAfterSave === 'function') onAfterSave();
        showStatus('✅ Составы и команды сохранены', false);
    } catch (e) {
        showStatus('Ошибка сохранения: ' + formatErrorMessage(e), true);
    } finally {
        if (btn) btn.disabled = false;
    }
}