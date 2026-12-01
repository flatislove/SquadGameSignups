import { apiFetch } from '../core/api.js';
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

async function requestWithFallback(primaryUrl, fallbackUrl, options) {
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

function extractSavedTeamId(res, fallbackId) {
    const raw = res?.team?.id ?? res?.team_id ?? res?.id ?? fallbackId;
    return raw != null && String(raw).trim() !== '' ? String(raw).trim() : null;
}

function formatFallbackPlayerName(player, identityKey) {
    if (player?.telegram_id) return `Игрок #${player.telegram_id}`;
    const str = String(identityKey || '').trim();
    if (!str) return 'Игрок';
    return `Игрок (${str.slice(0, 8)})`;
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

export async function loadMatchData(gameId, { onRendered } = {}) {
    showStatus('Загрузка состава...', false);
    try {
        const [signupRes, matchStateRes] = await Promise.all([
            apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`).catch((err) => {
                console.warn('Signups status request failed:', err);
                return null;
            }),
            apiFetch(withClosedQuery(`/api/match/${encodeURIComponent(gameId)}/state`)).catch(async (err) => {
                console.warn('Match state request failed, trying gameplay state:', err);
                return apiFetch(withClosedQuery(`/api/gameplay/${encodeURIComponent(gameId)}/state`)).catch(() => null);
            }),
        ]);

        if (!matchStateRes && !signupRes) {
            showStatus('Не удалось загрузить данные игры и список записанных игроков', true);
            lineupState.allPlayers = [];
            if (typeof onRendered === 'function') onRendered();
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
            const pname = p.user_name || p.name || formatFallbackPlayerName(p, identityKey);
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

        if (typeof onRendered === 'function') onRendered();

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

            const res = await requestWithFallback(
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

            const savedId = extractSavedTeamId(res, team.id);
            lineupState.teams[i].id = savedId;
            lineupState.teams[i].name = cleanName;
            if (savedId && oldKey) {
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

        await runInBatches(assignablePlayers, LINEUPS_SAVE_BATCH_SIZE, (entry) => {
            if (entry.teamId) {
                return requestWithFallback(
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
                );
            }

            const delQuery = `?game_id=${encodeURIComponent(gameIdStr)}&player_id=${encodeURIComponent(entry.playerKey)}`;
            return requestWithFallback(
                `/api/match/lineups${delQuery}`,
                `/api/gameplay/lineups${delQuery}`,
                { method: 'DELETE' }
            ).catch(() => null);
        });

        if (typeof onAfterSave === 'function') onAfterSave();
        showStatus('✅ Составы и команды сохранены', false);
    } catch (e) {
        showStatus('Ошибка сохранения: ' + formatErrorMessage(e), true);
    } finally {
        if (btn) btn.disabled = false;
    }
}