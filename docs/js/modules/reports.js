import { apiFetch } from '../core/api.js';
import { tg } from '../core/tg.js';
import { escapeHtml } from '../core/ui.js';
import { loadDayRecords, renderDayPlayerRecords } from '../roster/day_activities.js';

let currentGameId = null;
let currentGroupId = null;
let playersList = [];
let catalogList = [];
let allDayRecords = [];
let daySummary = null;
let dayTeamsStandings = [];
let playerReportData = null;

function showStatus(msg, isError = false) {
    const el = document.getElementById('statusMessage');
    if (!el) return;
    el.classList.remove('is-error', 'is-success');
    if (msg) {
        el.classList.add(isError ? 'is-error' : 'is-success');
    }
    el.textContent = msg;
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

async function loadGames() {
    const sel = document.getElementById('reportGameSelect');
    if (!sel) return;

    const params = new URLSearchParams(window.location.search);
    const presetGameId = params.get('game_id') || params.get('gameId') || '';

    try {
        const res = await apiFetch('/api/signups/my-games');
        const games = Array.isArray(res) ? res : (Array.isArray(res?.games) ? res.games : []);

        sel.innerHTML = '<option value="">-- Выберите игру --</option>' + games.map((item) => {
            const g = item.game || item;
            const id = String(g.game_id || g.id || '');
            const title = g.venue_name || g.venue?.name || g.game_title || g.title || `Игра #${id}`;
            const selected = id === String(presetGameId) ? 'selected' : '';
            return `<option value="${escapeHtml(id)}" ${selected}>${escapeHtml(title)}</option>`;
        }).join('');

        if (presetGameId) {
            currentGameId = String(presetGameId);
            await loadGameReportContext(currentGameId);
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
    dayTeamsStandings = Array.isArray(res?.standings) ? res.standings : [];
}

async function loadPlayerReport() {
    const playerSel = document.getElementById('reportPlayerSelect');
    const periodSel = document.getElementById('reportPeriodSelect');
    const selectedPlayerId = playerSel?.value || '';
    const period = periodSel?.value || 'all';

    if (!selectedPlayerId) {
        playerReportData = null;
        return;
    }

    const params = new URLSearchParams({
        player_id: selectedPlayerId,
        period,
    });
    if (period === 'day' && currentGameId) {
        params.set('game_id', currentGameId);
    }

    playerReportData = await apiFetch(`/api/reports/player?${params.toString()}`).catch(() => null);
}

async function loadGameReportContext(gameId) {
    const playerSel = document.getElementById('reportPlayerSelect');
    if (!gameId) {
        currentGroupId = null;
        playersList = [];
        catalogList = [];
        allDayRecords = [];
        daySummary = null;
        dayTeamsStandings = [];
        playerReportData = null;
        if (playerSel) playerSel.innerHTML = '<option value="">Выберите игрока</option>';
        renderPanels();
        return;
    }

    try {
        const [signupRes, matchStateRes, dayRecordsRes] = await Promise.all([
            apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`).catch(() => null),
            apiFetch(`/api/match/${encodeURIComponent(gameId)}/state`).catch(async () =>
                apiFetch(`/api/gameplay/${encodeURIComponent(gameId)}/state`).catch(() => null)
            ),
            loadDayRecords(gameId, null).catch(() => null),
            loadDayTeamsReport(gameId),
        ]);

        currentGroupId =
            matchStateRes?.group_id ||
            matchStateRes?.chat_id ||
            signupRes?.group_id ||
            signupRes?.chat_id ||
            null;

        const rawRoster =
            signupRes?.signups ||
            signupRes?.players ||
            signupRes?.confirmed_players ||
            matchStateRes?.players ||
            [];

        playersList = (Array.isArray(rawRoster) ? rawRoster : []).map((p, idx) => ({
            id: String(p.player_id || p.user_id || p.id || `player_${idx}`),
            name: p.user_name || p.name || `Игрок #${idx + 1}`,
        }));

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
            catalogList = Array.isArray(catRes?.activities) ? catRes.activities : [];
        } else {
            catalogList = [];
        }

        if (dayRecordsRes && Array.isArray(dayRecordsRes.records)) {
            allDayRecords = dayRecordsRes.records;
            daySummary = dayRecordsRes.summary || null;
        } else {
            const rawRecords =
                matchStateRes?.day_activities ||
                matchStateRes?.activities_log ||
                [];
            allDayRecords = Array.isArray(rawRecords) ? rawRecords : [];
            daySummary = null;
        }

        await loadPlayerReport();
        renderPanels();
    } catch (err) {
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

    const rows = dayTeamsStandings.map((team, idx) => {
        const diff = Number(team.goal_diff ?? 0);
        const diffLabel = diff > 0 ? `+${diff}` : String(diff);
        const rosterText = Array.isArray(team.players) && team.players.length
            ? team.players.map((pl) => escapeHtml(pl.name)).join(', ')
            : '—';
        return `
            <tr>
                <td><strong>${idx + 1}. ${escapeHtml(team.name || 'Команда')}</strong></td>
                <td><strong>${Number(team.points ?? 0)}</strong></td>
                <td>${Number(team.wins ?? 0)} / ${Number(team.draws ?? 0)} / ${Number(team.losses ?? 0)}</td>
                <td>${escapeHtml(diffLabel)} (${Number(team.goals_for ?? 0)}:${Number(team.goals_against ?? 0)})</td>
                <td>${Number(team.activities_count ?? 0)} (${Number(team.activities_weight ?? 0).toFixed(1)})</td>
            </tr>
            <tr>
                <td colspan="5" class="reports-muted">Состав: ${rosterText}</td>
            </tr>
        `;
    }).join('');

    container.innerHTML = `
        <table class="reports-summary-table">
            <thead>
                <tr>
                    <th>Команда</th>
                    <th>Очки</th>
                    <th>В/Н/П</th>
                    <th>Разница</th>
                    <th>Активности</th>
                </tr>
            </thead>
            <tbody>${rows}</tbody>
        </table>
    `;
}

function renderPlayerMetricsPanel(selectedPlayerId) {
    const container = document.getElementById('playerMetricsContainer');
    if (!container) return;

    if (!selectedPlayerId) {
        container.innerHTML = '<div class="reports-muted">Выберите игрока для просмотра метрик</div>';
        return;
    }

    if (!playerReportData) {
        container.innerHTML = '<div class="reports-muted">Нет данных по выбранному игроку</div>';
        return;
    }

    const gamesCount = Number(playerReportData.games_count ?? 0);
    const totalActivities = Number(playerReportData.total_activities ?? 0);
    const avgActivities = Number(playerReportData.avg_activities_per_game ?? 0).toFixed(2);
    const winrate = Number(playerReportData.winrate ?? 0).toFixed(1);
    const lastVisited = formatLastVisited(playerReportData.last_visited_at);

    container.innerHTML = `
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
        <div class="reports-muted">Последнее посещение: <strong>${escapeHtml(lastVisited)}</strong></div>
    `;
}

function renderPanels() {
    const playerSel = document.getElementById('reportPlayerSelect');
    const selectedPlayerId = playerSel?.value || '';
    const recordsContainer = document.getElementById('dayPlayerActivitiesContainer');
    const summaryContainer = document.getElementById('daySummaryContainer');

    renderDayTeamsPanel();
    renderPlayerMetricsPanel(selectedPlayerId);

    const playerRecords = allDayRecords.filter(
        (r) => String(r.player_id) === String(selectedPlayerId)
    );

    renderDayPlayerRecords(recordsContainer, {
        gameId: currentGameId,
        matchId: null,
        playerId: selectedPlayerId,
        catalog: catalogList,
        records: playerRecords,
        summary: daySummary,
        onUpdated: async () => {
            showStatus('✅ Записи дня обновлены', false);
            await loadGameReportContext(currentGameId);
        },
    });

    if (!summaryContainer) return;
    if (!playersList.length) {
        summaryContainer.innerHTML = '<div class="reports-muted">Нет данных за день</div>';
        return;
    }

    const namesById = new Map(playersList.map((p) => [String(p.id), p.name]));
    const totalsByPlayer = new Map(playersList.map((p) => [String(p.id), { count: 0, weight: 0 }]));

    allDayRecords.forEach((rec) => {
        const pid = String(rec.player_id || '');
        if (!totalsByPlayer.has(pid)) {
            totalsByPlayer.set(pid, { count: 0, weight: 0 });
        }
        const entry = totalsByPlayer.get(pid);
        entry.count += 1;
        entry.weight += Number(rec.weight ?? rec.details?.weight ?? 1);
    });

    const rows = Array.from(totalsByPlayer.entries()).map(([pid, stats]) => `
        <tr>
            <td>${escapeHtml(namesById.get(pid) || pid)}</td>
            <td>${stats.count}</td>
            <td>${stats.weight.toFixed(1)}</td>
        </tr>
    `).join('');

    summaryContainer.innerHTML = `
        <table class="reports-summary-table">
            <thead>
                <tr>
                    <th>Игрок</th>
                    <th>Записей</th>
                    <th>Сумма весов</th>
                </tr>
            </thead>
            <tbody>${rows}</tbody>
        </table>
    `;
}

async function init() {
    tg?.ready?.();
    tg?.expand?.();

    const params = new URLSearchParams(window.location.search);
    const gameIdParam = params.get('game_id') || params.get('gameId');
    const backBtn = document.getElementById('reportsBackBtn');
    if (backBtn && gameIdParam) {
        backBtn.href = `menu.html?game_id=${encodeURIComponent(gameIdParam)}`;
    }

    document.getElementById('reportGameSelect')?.addEventListener('change', async (e) => {
        currentGameId = e.target.value || null;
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