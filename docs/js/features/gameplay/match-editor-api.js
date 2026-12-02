import { apiFetch } from '../../core/api.js';
import {
    chatId,
    editorState,
    getEditQuery,
    getGameId,
    getMatchId,
    initialGameId,
    resetDayCache,
    resolveLogKey,
} from './match-editor-state.js';
import {
    renderActivitiesList,
    renderDaysList,
    renderMatchesList,
    renderSelectedMatchSection,
    setStatus,
    syncBackLink,
} from './match-editor-view.js';

export async function loadGameDay(gameId, preferredMatchId = '', handlers = {}) {
    const seq = ++editorState.loadSeq;
    editorState.selectedGameId = String(gameId || '').trim();
    editorState.selectedMatchId = String(preferredMatchId || '').trim();
    editorState.editingLogKey = null;
    editorState.isAddingMatch = false;

    setStatus('', false);
    renderDaysList(handlers);
    syncBackLink();

    const matchesContainer = document.getElementById('editorDayMatchesList');
    if (matchesContainer) {
        matchesContainer.innerHTML = '<div class="editor-muted">Загрузка матчей дня...</div>';
    }
    const section = document.getElementById('editorSelectedMatchSection');
    if (section) section.style.display = 'none';

    if (!editorState.selectedGameId) {
        resetDayCache();
        renderMatchesList(handlers);
        return;
    }

    try {
        const [stateRes, statusRes, matchesRes] = await Promise.all([
            apiFetch(
                `/api/match/${encodeURIComponent(editorState.selectedGameId)}/state${getEditQuery(false)}`
            ),
            apiFetch(
                `/api/signups/status?game_id=${encodeURIComponent(editorState.selectedGameId)}`
            ).catch(() => ({})),
            apiFetch(
                `/api/match/${encodeURIComponent(editorState.selectedGameId)}/matches`
            ).catch(() => null),
        ]);

        if (seq !== editorState.loadSeq) return;

        const matchesFromList = Array.isArray(matchesRes?.matches)
            ? matchesRes.matches
            : (Array.isArray(stateRes?.matches) ? stateRes.matches : []);

        editorState.dayCache = {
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

        if (!editorState.selectedMatchId && editorState.dayCache.matches.length > 0) {
            editorState.selectedMatchId = getMatchId(editorState.dayCache.matches[0]);
        }

        syncBackLink();
        renderMatchesList(handlers);
        renderSelectedMatchSection(handlers);
    } catch (err) {
        if (seq !== editorState.loadSeq) return;
        setStatus(err?.data?.detail || err?.message || 'Ошибка загрузки игрового дня', true);
    }
}

export async function handleSaveMatch(handlers = {}) {
    if (
        !editorState.selectedGameId ||
        !editorState.selectedMatchId ||
        editorState.isSubmittingMatch
    ) {
        return;
    }

    const teamAId = String(document.getElementById('selectTeamA')?.value || '').trim();
    const teamBId = String(document.getElementById('selectTeamB')?.value || '').trim();
    const scoreA = Math.max(0, Number(document.getElementById('scoreTeamA')?.value ?? 0) || 0);
    const scoreB = Math.max(0, Number(document.getElementById('scoreTeamB')?.value ?? 0) || 0);
    const matchStatus = String(
        document.getElementById('selectMatchStatus')?.value || 'live'
    ).trim();

    if (!teamAId || !teamBId || teamAId === teamBId) {
        setStatus('Выберите две разные команды', true);
        return;
    }

    editorState.isSubmittingMatch = true;
    const btn = document.getElementById('btnSaveMatchScore');
    if (btn) btn.disabled = true;
    setStatus('', false);

    try {
        const res = await apiFetch(
            `/api/match/matches/${encodeURIComponent(editorState.selectedMatchId)}/score${getEditQuery(false)}`,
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

        editorState.dayCache.matches = (editorState.dayCache.matches || []).map((m) => {
            if (getMatchId(m) !== editorState.selectedMatchId) return m;
            return (
                res?.match || {
                    ...m,
                    team_a_id: teamAId,
                    team_b_id: teamBId,
                    team_a_score: scoreA,
                    team_b_score: scoreB,
                    match_status: matchStatus,
                }
            );
        });

        renderMatchesList(handlers);
        renderSelectedMatchSection(handlers);
        setStatus('Изменения матча сохранены', false);
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Ошибка сохранения матча', true);
    } finally {
        editorState.isSubmittingMatch = false;
        if (btn) btn.disabled = false;
    }
}

export async function createMatchForDay(handlers = {}) {
    if (!editorState.selectedGameId || editorState.isSubmittingMatch) return;

    const teamAId = String(document.getElementById('newMatchTeamA')?.value || '').trim();
    const teamBId = String(document.getElementById('newMatchTeamB')?.value || '').trim();
    const scoreA = Math.max(0, Number(document.getElementById('newMatchScoreA')?.value ?? 0) || 0);
    const scoreB = Math.max(0, Number(document.getElementById('newMatchScoreB')?.value ?? 0) || 0);

    if (!teamAId || !teamBId || teamAId === teamBId) {
        setStatus('Выберите две разные команды', true);
        return;
    }

    editorState.isSubmittingMatch = true;
    const confirmBtn = document.getElementById('btnConfirmAddMatch');
    if (confirmBtn) confirmBtn.disabled = true;

    const nextOrder = (editorState.dayCache.matches || []).length + 1;

    try {
        const created = await apiFetch(`/api/match/matches${getEditQuery(false)}`, {
            method: 'POST',
            body: JSON.stringify({
                game_id: editorState.selectedGameId,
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
            createdMatch =
                patched?.match || { ...createdMatch, team_a_score: scoreA, team_b_score: scoreB };
        }

        editorState.isAddingMatch = false;
        await loadGameDay(editorState.selectedGameId, getMatchId(createdMatch), handlers);
        setStatus('Матч добавлен в день', false);
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Не удалось добавить матч', true);
    } finally {
        editorState.isSubmittingMatch = false;
        if (confirmBtn) confirmBtn.disabled = false;
    }
}

export async function deleteMatchById(matchId, handlers = {}) {
    const targetId = String(matchId || '').trim();
    if (!targetId || editorState.isSubmittingMatch) return;

    editorState.isSubmittingMatch = true;
    try {
        await apiFetch(
            `/api/match/matches/${encodeURIComponent(targetId)}${getEditQuery(false)}`,
            { method: 'DELETE' }
        );
        editorState.dayCache.matches = (editorState.dayCache.matches || []).filter(
            (m) => getMatchId(m) !== targetId
        );
        if (editorState.selectedMatchId === targetId) {
            editorState.selectedMatchId = editorState.dayCache.matches[0]
                ? getMatchId(editorState.dayCache.matches[0])
                : '';
        }
        editorState.editingLogKey = null;
        renderMatchesList(handlers);
        renderSelectedMatchSection(handlers);
        setStatus('Матч удалён', false);
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Не удалось удалить матч', true);
    } finally {
        editorState.isSubmittingMatch = false;
    }
}

export async function updateActivityItem(matchId, item, nextActionType, handlers = {}) {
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

        editorState.dayCache.logs = (editorState.dayCache.logs || []).map((entry, idx) => {
            if (resolveLogKey(entry, idx) !== item.key) return entry;
            return {
                ...entry,
                action_type: nextActionType,
                details: entry?.details
                    ? { ...entry.details, action_type: nextActionType }
                    : entry?.details,
                payload: entry?.payload
                    ? { ...entry.payload, action_type: nextActionType }
                    : entry?.payload,
            };
        });

        editorState.editingLogKey = null;
        renderActivitiesList(matchId, handlers);
        setStatus('Активность обновлена', false);
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Не удалось обновить активность', true);
    }
}

export async function deleteActivityItem(matchId, item, handlers = {}) {
    try {
        if (item.hasBackendId && item.backendId != null) {
            await apiFetch(
                `/api/match/logs/${encodeURIComponent(String(item.backendId))}${getEditQuery(false)}`,
                { method: 'DELETE' }
            );
        }

        editorState.dayCache.logs = (editorState.dayCache.logs || []).filter(
            (entry, idx) => resolveLogKey(entry, idx) !== item.key
        );
        if (editorState.editingLogKey === item.key) editorState.editingLogKey = null;
        renderActivitiesList(matchId, handlers);
        setStatus('Активность удалена', false);
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Не удалось удалить активность', true);
    }
}

export async function loadGames(handlers = {}) {
    try {
        const res = await apiFetch('/api/signups/my-games');
        const raw = Array.isArray(res) ? res : (Array.isArray(res?.games) ? res.games : []);
        const all = raw.map((item) => item?.game || item).filter(Boolean);
        editorState.gamesCache = chatId
            ? all.filter((g) => String(g.chat_id ?? g.group_id ?? '') === chatId)
            : all;

        renderDaysList(handlers);

        const startId =
            initialGameId || (editorState.gamesCache[0] ? getGameId(editorState.gamesCache[0]) : '');
        if (startId) {
            await loadGameDay(startId, '', handlers);
        } else {
            renderMatchesList(handlers);
        }
    } catch (err) {
        setStatus(err?.data?.detail || err?.message || 'Ошибка загрузки игровых дней', true);
    }
}