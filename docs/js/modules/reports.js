import { apiFetch } from '../core/api.js';
import { tg } from '../core/tg.js';
import { escapeHtml } from '../core/ui.js';
import { loadDayRecords } from '../roster/day_activities.js';

let currentGameId = null;
let currentGroupId = null;
let playersList = [];
let catalogList = [];
let allDayRecords = [];
let dayTeamsStandings = [];
let playerReportData = null;
let allTimePlayerReportData = null;
let contextRequestSeq = 0;
let playerRequestSeq = 0;

function resolveIdentityKey(item) {
    if (!item || typeof item !== 'object') return '';
    for (const field of ['identity_key', 'player_id', 'telegram_id', 'user_id', 'id']) {
        const val = item[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

function getGameKey(game) {
    if (!game || typeof game !== 'object') return '';
    for (const field of ['id', 'game_id', 'uuid']) {
        const val = game[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

function getGameLabel(game, fallbackId = '') {
    if (!game || typeof game !== 'object') return fallbackId ? `Игра #${fallbackId}` : 'Игра';
    const id = getGameKey(game) || fallbackId;
    const dateStr = game.date || '';
    const groupTitle = game.chat_title || game.group_title || '';
    const venue = game.venue_name || game.venue?.name || game.game_title || game.title || (id ? `Игра #${id}` : 'Игра');
    const score = game.current_score ? `счёт ${game.current_score}` : '';
    return [dateStr, groupTitle, venue, score].filter(Boolean).join(' · ') || (id ? `Игра #${id}` : 'Игра');
}

function showStatus(msg, isError = false) {
    const el = document.getElementById('statusMessage');
    if (!el) return;
    el.classList.remove('is-error', 'is-success');
    if (msg) {
        el.classList.add(isError ? 'is-error' : 'is-success');
    }
    el.textContent = msg;
}

function syncBackLink() {
    const backBtn = document.getElementById('reportsBackBtn');
    if (!backBtn) return;

    const params = new URLSearchParams(window.location.search);
    const url = new URL(backBtn.getAttribute('href') || 'menu.html', window.location.href);
    const gameId = currentGameId || (params.get('game_id') || params.get('gameId') || '').trim();
    const chatId = currentGroupId || (params.get('chat_id') || params.get('chatId') || '').trim();

    if (gameId) url.searchParams.set('game_id', String(gameId));
    if (chatId) url.searchParams.set('chat_id', String(chatId));
    backBtn.href = url.toString();
}

function formatLastVisited(val) {
    if (!val) return '—';
    const dt = new Date(val);
    if (Number.isNaN(dt.getTime())) return String(val);
    return dt.toLocaleDateString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    });
}

function resolveRecordActionName(rec) {
    const rawName =
        rec?.action_title ||
        rec?.title ||
        rec?.action_name ||
        rec?.action_type ||
        rec?.details?.action_title ||
        rec?.details?.action_type ||
        '';
    if (String(rawName).trim()) return String(rawName).trim();

    const actId = rec?.activity_id ?? rec?.action_id ?? rec?.details?.activity_id;
    if (actId != null && Array.isArray(catalogList)) {
        const found = catalogList.find((a) => String(a?.id ?? a?.activity_id ?? '') === String(actId));
        if (found?.title || found?.name) return String(found.title || found.name).trim();
    }
    return 'Действие';
}

async function loadGames() {
    const sel = document.getElementById('reportGameSelect');
    if (!sel) return;

    const params = new URLSearchParams(window.location.search);
    const presetGameId = params.get('game_id') || params.get('gameId') || '';

    try {
        const res = await apiFetch('/api/signups/my-games');
        const games = Array.isArray(res) ? res : (Array.isArray(res?.games) ? res.games : []);

        sel.innerHTML = '<option value="">-- Выберите игру --</option>' + games.map((item) => {
            const g = item?.game || item;
            const id = getGameKey(g);
            if (!id) return '';
            const label = getGameLabel(g, id);
            const selected = id === String(presetGameId) ? 'selected' : '';
            return `<option value="${escapeHtml(id)}" ${selected}>${escapeHtml(label)}</option>`;
        }).join('');

        if (presetGameId) {
            currentGameId = String(presetGameId);
            sel.value = currentGameId;
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            await loadGameReportContext(currentGameId);
        } else {
            syncBackLink();
        }
    } catch (err) {
        showStatus('Не удалось загрузить игры: ' + (err?.message || 'ошибка'), true);
    }
}

async function loadDayTeamsReport(gameId) {
    if (!gameId) {
        dayTeamsStandings = [];
        return;
    }
    const res = await apiFetch(`/api/reports/day/${encodeURIComponent(gameId)}/teams`).catch(() => null);
    const standings = Array.isArray(res?.standings) ? res.standings : [];
    dayTeamsStandings = standings.map((team) => ({
        ...team,
        players: Array.isArray(team?.players)
            ? team.players.map((pl) => ({
                ...pl,
                id: resolveIdentityKey(pl) || pl?.id || '',
            }))
            : [],
    }));
}

async function loadPlayerReport() {
    const reqId = ++playerRequestSeq;
    const playerSel = document.getElementById('reportPlayerSelect');
    const periodSel = document.getElementById('reportPeriodSelect');
    const selectedPlayerId = playerSel?.value || '';
    const period = periodSel?.value || 'all';

    if (!selectedPlayerId) {
        if (reqId === playerRequestSeq) {
            playerReportData = null;
            allTimePlayerReportData = null;
        }
        return;
    }

    const periodParams = new URLSearchParams({
        player_id: selectedPlayerId,
        period,
    });
    if (period === 'day' && currentGameId) {
        periodParams.set('game_id', currentGameId);
    }

    const allTimeParams = new URLSearchParams({
        player_id: selectedPlayerId,
        period: 'all',
    });

    const [periodRes, allTimeRes] = await Promise.all([
        apiFetch(`/api/reports/player?${periodParams.toString()}`).catch(() => null),
        period === 'all'
            ? Promise.resolve(null)
            : apiFetch(`/api/reports/player?${allTimeParams.toString()}`).catch(() => null),
    ]);

    if (reqId !== playerRequestSeq) return;
    playerReportData = periodRes;
    allTimePlayerReportData = period === 'all' ? periodRes : allTimeRes;
}

async function loadGameReportContext(gameId) {
    const reqId = ++contextRequestSeq;
    const playerSel = document.getElementById('reportPlayerSelect');
    const params = new URLSearchParams(window.location.search);
    const queryChatId = (params.get('chat_id') || params.get('chatId') || '').trim();

    if (!gameId) {
        currentGroupId = queryChatId || null;
        playersList = [];
        catalogList = [];
        allDayRecords = [];
        dayTeamsStandings = [];
        if (playerSel) playerSel.innerHTML = '<option value="">Выберите игрока</option>';
        syncBackLink();
        await loadPlayerReport();
        if (reqId === contextRequestSeq) renderPanels();
        return;
    }

    try {
        const [signupRes, matchStateRes, dayRecordsRes, teamsStandings] = await Promise.all([
            apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`).catch(() => null),
            apiFetch(`/api/match/${encodeURIComponent(gameId)}/state`).catch(async () =>
                apiFetch(`/api/gameplay/${encodeURIComponent(gameId)}/state`).catch(() => null)
            ),
            loadDayRecords(gameId, null).catch(() => null),
            apiFetch(`/api/reports/day/${encodeURIComponent(gameId)}/teams`).catch(() => null),
        ]);

        if (reqId !== contextRequestSeq) return;

        const standings = Array.isArray(teamsStandings?.standings) ? teamsStandings.standings : [];
        dayTeamsStandings = standings.map((team) => ({
            ...team,
            players: Array.isArray(team?.players)
                ? team.players.map((pl) => ({
                    ...pl,
                    id: resolveIdentityKey(pl) || pl?.id || '',
                }))
                : [],
        }));

        const signupGame = signupRes?.game && typeof signupRes.game === 'object' ? signupRes.game : {};
        const matchGame = matchStateRes?.game && typeof matchStateRes.game === 'object' ? matchStateRes.game : {};

        currentGroupId =
            matchStateRes?.group_id ||
            matchStateRes?.chat_id ||
            matchGame?.group_id ||
            matchGame?.chat_id ||
            signupRes?.group_id ||
            signupRes?.chat_id ||
            signupGame?.group_id ||
            signupGame?.chat_id ||
            queryChatId ||
            null;

        syncBackLink();

        const rawRoster =
            signupRes?.signups ||
            signupRes?.players ||
            signupRes?.confirmed_players ||
            matchStateRes?.players ||
            [];

        const dedupedPlayers = [];
        const seenKeys = new Set();
        (Array.isArray(rawRoster) ? rawRoster : []).forEach((p, idx) => {
            const key = resolveIdentityKey(p) || `player_${idx}`;
            if (seenKeys.has(key)) return;
            seenKeys.add(key);
            const fallbackName = p?.telegram_id
                ? `Игрок #${p.telegram_id}`
                : `Игрок (${key.slice(0, 8)})`;
            dedupedPlayers.push({
                id: key,
                identity_key: key,
                name: p?.user_name || p?.name || fallbackName,
            });
        });
        playersList = dedupedPlayers;

        if (playerSel) {
            const prevPlayerId = playerSel.value;
            playerSel.innerHTML = '<option value="">-- Выберите игрока --</option>' + playersList.map((p) => {
                const selected = p.id === prevPlayerId ? 'selected' : '';
                return `<option value="${escapeHtml(p.id)}" ${selected}>${escapeHtml(p.name)}</option>`;
            }).join('');
            const hasPrev = playersList.some((p) => p.id === prevPlayerId);
            if (!hasPrev && playersList.length > 0) {
                playerSel.value = playersList[0].id;
            }
        }

        if (currentGroupId) {
            const catRes = await apiFetch(
                `/api/lineup-balance/groups/${encodeURIComponent(String(currentGroupId))}/activities`
            ).catch(() => null);
            if (reqId !== contextRequestSeq) return;
            catalogList = Array.isArray(catRes?.activities) ? catRes.activities : [];
        } else {
            catalogList = [];
        }

        const rawRecordsSource = (dayRecordsRes && Array.isArray(dayRecordsRes.records))
            ? dayRecordsRes.records
            : (matchStateRes?.day_activities || matchStateRes?.activities_log || []);

        allDayRecords = (Array.isArray(rawRecordsSource) ? rawRecordsSource : []).map((rec) => ({
            ...rec,
            player_id: resolveIdentityKey(rec) || String(rec?.player_id || ''),
        }));

        await loadPlayerReport();
        if (reqId !== contextRequestSeq) return;
        renderPanels();
    } catch (err) {
        if (reqId !== contextRequestSeq) return;
        showStatus('Ошибка загрузки отчёта: ' + (err?.message || 'ошибка'), true);
    }
}

function renderDayTeamsPanel() {
    const container = document.getElementById('dayTeamsReportContainer');
    if (!container) return;

    if (!currentGameId) {
        container.innerHTML = '<div class="reports-muted">Выберите игру для формирования командного отчёта</div>';
        return;
    }

    if (!dayTeamsStandings.length) {
        container.innerHTML = '<div class="reports-muted">Нет завершённых матчей или команд за день</div>';
        return;
    }

    const cardsHtml = dayTeamsStandings.map((team, idx) => {
        const diff = Number(team.goal_diff ?? 0);
        const diffLabel = diff > 0 ? `+${diff}` : String(diff);
        const rosterText = Array.isArray(team.players) && team.players.length
            ? team.players.map((pl) => escapeHtml(pl.name || (pl.id ? `Игрок (${String(pl.id).slice(0, 8)})` : 'Игрок'))).join(', ')
            : '—';

        return `
            <div class="team-report-item">
                <div style="min-width: 0; flex: 1;">
                    <div><strong>${idx + 1}. ${escapeHtml(team.name || 'Команда')}</strong> · Очки: <strong>${Number(team.points ?? 0)}</strong></div>
                    <div class="reports-muted">В/Н/П: ${Number(team.wins ?? 0)}/${Number(team.draws ?? 0)}/${Number(team.losses ?? 0)} · Разница: ${escapeHtml(diffLabel)} (${Number(team.goals_for ?? 0)}:${Number(team.goals_against ?? 0)})</div>
                    <div class="reports-muted">Состав: ${rosterText}</div>
                </div>
            </div>
        `;
    }).join('');

    container.innerHTML = `<div class="team-report-list">${cardsHtml}</div>`;
}

function buildMetricsCardsHtml(reportData, { includeLastVisited = false } = {}) {
    if (!reportData) {
        return '<div class="reports-muted">Нет данных по выбранному игроку</div>';
    }

    const gamesCount = Number(reportData.games_count ?? 0);
    const totalActivities = Number(reportData.total_activities ?? 0);
    const avgActivities = Number(reportData.avg_activities_per_game ?? 0).toFixed(2);
    const winrate = Number(reportData.winrate ?? 0).toFixed(1);
    const lastVisited = formatLastVisited(reportData.last_visited_at);

    return `
        <div class="player-metrics-grid">
            <div class="player-metric-box">
                <div class="player-metric-label">Игр / дней</div>
                <div class="player-metric-value">${gamesCount}</div>
            </div>
            <div class="player-metric-box">
                <div class="player-metric-label">Активностей</div>
                <div class="player-metric-value">${totalActivities}</div>
            </div>
            <div class="player-metric-box">
                <div class="player-metric-label">Среднее за игру</div>
                <div class="player-metric-value">${avgActivities}</div>
            </div>
            <div class="player-metric-box">
                <div class="player-metric-label">Винрейт</div>
                <div class="player-metric-value">${winrate}%</div>
            </div>
        </div>
        ${includeLastVisited ? `<div class="reports-muted">Последнее посещение: <strong>${escapeHtml(lastVisited)}</strong></div>` : ''}
    `;
}

function renderPlayerMetricsPanel(selectedPlayerId) {
    const allTimeContainer = document.getElementById('allTimeMetricsContainer');
    const periodContainer = document.getElementById('playerMetricsContainer');

    if (!selectedPlayerId) {
        if (allTimeContainer) {
            allTimeContainer.innerHTML = '<div class="reports-muted">Выберите игрока для просмотра общей статистики</div>';
        }
        if (periodContainer) {
            periodContainer.innerHTML = '<div class="reports-muted">Выберите игрока для просмотра метрик за период</div>';
        }
        return;
    }

    if (allTimeContainer) {
        allTimeContainer.innerHTML = buildMetricsCardsHtml(allTimePlayerReportData, { includeLastVisited: true });
    }
    if (periodContainer) {
        periodContainer.innerHTML = buildMetricsCardsHtml(playerReportData, { includeLastVisited: false });
    }
}

function renderActivitiesMatrixPanel() {
    const summaryContainer = document.getElementById('daySummaryContainer');
    if (!summaryContainer) return;

    if (!currentGameId || (!playersList.length && !allDayRecords.length)) {
        summaryContainer.innerHTML = '<div class="reports-muted">Нет данных за день</div>';
        return;
    }

    const actionNames = [];
    const seenActions = new Set();

    (Array.isArray(catalogList) ? catalogList : []).forEach((act) => {
        const title = String(act?.title || act?.name || act?.action_type || '').trim();
        if (title && !seenActions.has(title)) {
            seenActions.add(title);
            actionNames.push(title);
        }
    });

    const playersMap = new Map();
    playersList.forEach((p) => {
        const key = String(p.id);
        playersMap.set(key, { name: p.name, counts: new Map() });
    });

    allDayRecords.forEach((rec) => {
        const pid = String(rec.player_id || '');
        if (!pid) return;
        if (!playersMap.has(pid)) {
            playersMap.set(pid, {
                name: rec.player_name || rec.user_name || `Игрок (${pid.slice(0, 8)})`,
                counts: new Map(),
            });
        }
        const actionName = resolveRecordActionName(rec);
        if (!seenActions.has(actionName)) {
            seenActions.add(actionName);
            actionNames.push(actionName);
        }
        const entry = playersMap.get(pid);
        entry.counts.set(actionName, (entry.counts.get(actionName) || 0) + 1);
    });

    if (!actionNames.length) {
        const rows = Array.from(playersMap.values())
            .map((p) => `<tr><td>${escapeHtml(p.name)}</td></tr>`)
            .join('');
        summaryContainer.innerHTML = `
            <div class="reports-table-wrap">
                <table class="reports-summary-table">
                    <thead><tr><th>Игрок</th></tr></thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>
        `;
        return;
    }

    const headHtml = `<th>Игрок</th>${actionNames.map((a) => `<th>${escapeHtml(a)}</th>`).join('')}`;
    const bodyHtml = Array.from(playersMap.values())
        .map((p) => {
            const cells = actionNames
                .map((a) => `<td>${Number(p.counts.get(a) || 0)}</td>`)
                .join('');
            return `<tr><td>${escapeHtml(p.name)}</td>${cells}</tr>`;
        })
        .join('');

    summaryContainer.innerHTML = `
        <div class="reports-table-wrap">
            <table class="reports-summary-table">
                <thead><tr>${headHtml}</tr></thead>
                <tbody>${bodyHtml}</tbody>
            </table>
        </div>
    `;
}

function renderPanels() {
    const playerSel = document.getElementById('reportPlayerSelect');
    const selectedPlayerId = playerSel?.value || '';

    renderDayTeamsPanel();
    renderPlayerMetricsPanel(selectedPlayerId);
    renderActivitiesMatrixPanel();
}

async function init() {
    tg?.ready?.();
    tg?.expand?.();
    syncBackLink();

    document.getElementById('reportGameSelect')?.addEventListener('change', async (e) => {
        currentGameId = e.target.value || null;
        syncBackLink();
        await loadGameReportContext(currentGameId);
    });

    document.getElementById('reportPlayerSelect')?.addEventListener('change', async () => {
        await loadPlayerReport();
        renderPanels();
    });

    document.getElementById('reportPeriodSelect')?.addEventListener('change', async () => {
        await loadPlayerReport();
        renderPanels();
    });

    await loadGames();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}