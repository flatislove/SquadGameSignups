import { apiFetch } from '../core/api.js';
import { tg } from '../core/tg.js';
import { escapeHtml } from '../core/ui.js';
import { renderDayPlayerRecords } from '../roster/day_activities.js';

let currentGameId = null;
let currentGroupId = null;
let playersList = [];
let catalogList = [];
let allDayRecords = [];

function showStatus(msg, isError = false) {
    const el = document.getElementById('statusMessage');
    if (!el) return;
    el.classList.remove('is-error', 'is-success');
    if (msg) {
        el.classList.add(isError ? 'is-error' : 'is-success');
    }
    el.textContent = msg;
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

async function loadGameReportContext(gameId) {
    const playerSel = document.getElementById('reportPlayerSelect');
    if (!gameId) {
        currentGroupId = null;
        playersList = [];
        catalogList = [];
        allDayRecords = [];
        if (playerSel) playerSel.innerHTML = '<option value="">Выберите игрока</option>';
        renderPanels();
        return;
    }

    try {
        const [signupRes, matchStateRes] = await Promise.all([
            apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`).catch(() => null),
            apiFetch(`/api/match/${encodeURIComponent(gameId)}/state`).catch(async () =>
                apiFetch(`/api/gameplay/${encodeURIComponent(gameId)}/state`).catch(() => null)
            ),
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
            if (!prevPlayerId && playersList.length > 0) {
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

        const rawRecords =
            matchStateRes?.day_activities ||
            matchStateRes?.activities_log ||
            [];
        allDayRecords = Array.isArray(rawRecords) ? rawRecords : [];

        renderPanels();
    } catch (err) {
        showStatus('Ошибка загрузки отчёта: ' + (err?.message || 'ошибка'), true);
    }
}

function renderPanels() {
    const playerSel = document.getElementById('reportPlayerSelect');
    const selectedPlayerId = playerSel?.value || '';
    const recordsContainer = document.getElementById('dayPlayerActivitiesContainer');
    const summaryContainer = document.getElementById('daySummaryContainer');

    const playerRecords = allDayRecords.filter(
        (r) => String(r.player_id) === String(selectedPlayerId)
    );

    renderDayPlayerRecords(recordsContainer, {
        gameId: currentGameId,
        matchId: null,
        playerId: selectedPlayerId,
        catalog: catalogList,
        records: playerRecords,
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
        entry.weight += Number(rec.weight ?? 1);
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

    document.getElementById('reportPlayerSelect')?.addEventListener('change', () => {
        renderPanels();
    });

    await loadGames();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}