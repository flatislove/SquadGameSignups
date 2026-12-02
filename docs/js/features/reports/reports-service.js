import { CONFIG } from '../../core/config.js';
import { apiFetch } from '../../core/api.js';
import { tg } from '../../core/telegram.js';
import { escapeHtml } from '../../core/ui.js';
import { loadDayRecords } from '../lineup-balance/day-activities.js';

let currentGameId = null;
let currentGroupId = null;
let currentTelegramUser = null;
let resolvedPlayerRecord = null;
let playersList = [];
let catalogList = [];
let allDayRecords = [];
let dayTeamsStandings = [];
let playerReportData = null;
let contextRequestSeq = 0;
let playerRequestSeq = 0;
let bannerRequestSeq = 0;

function getBackendOrigin() {
    const base = String(CONFIG?.API_BASE_URL || '').trim().replace(/\/+$/, '');
    return base.replace(/\/api$/i, '') || window.location.origin;
}

function buildLivePageUrl(gameId) {
    return `${getBackendOrigin()}/live/${encodeURIComponent(String(gameId).trim())}`;
}

function buildPngReportUrl(gameId) {
    return `${getBackendOrigin()}/api/games/${encodeURIComponent(String(gameId).trim())}/report.png`;
}

function openExternalLink(url) {
    if (!url) return;
    if (typeof tg?.openLink === 'function') {
        tg.openLink(url);
        return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
}

async function copyLink(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
}

function showStatus(msg, isError = false) {
    const el = document.getElementById('statusMessage');
    if (!el) return;
    el.classList.remove('is-error', 'is-success');
    if (msg) {
        el.classList.add(isError ? 'is-error' : 'is-success');
    }
    el.textContent = msg || '';
}

function bindLiveBannerButtons(gameId, isLive = false) {
    const cleanId = String(gameId || '').trim();
    const enabled = Boolean(cleanId && isLive);
    const openBtn = document.getElementById('btnReportOpenLive');
    const copyBtn = document.getElementById('btnReportCopyLive');
    const pngBtn = document.getElementById('btnReportOpenPng');

    [openBtn, copyBtn, pngBtn].forEach((btn) => {
        if (btn) btn.disabled = !enabled;
    });

    if (!cleanId) {
        if (openBtn) openBtn.onclick = null;
        if (copyBtn) copyBtn.onclick = null;
        if (pngBtn) pngBtn.onclick = null;
        return;
    }

    const liveUrl = buildLivePageUrl(cleanId);
    const pngUrl = buildPngReportUrl(cleanId);

    if (openBtn) {
        openBtn.onclick = () => openExternalLink(liveUrl);
    }
    if (pngBtn) {
        pngBtn.onclick = () => openExternalLink(pngUrl);
    }
    if (copyBtn) {
        copyBtn.onclick = async () => {
            try {
                await copyLink(liveUrl);
                showStatus('Ссылка на лайв-таблицу скопирована', false);
            } catch (err) {
                showStatus('Не удалось скопировать ссылку: ' + (err?.message || 'ошибка'), true);
            }
        };
    }
}

async function syncLiveBanner(gameId) {
    const reqId = ++bannerRequestSeq;
    const banner = document.getElementById('liveBannerCard');
    const cleanId = String(gameId || '').trim();

    if (!cleanId) {
        bindLiveBannerButtons('', false);
        banner?.classList.remove('is-active');
        return;
    }

    try {
        const res = await apiFetch(`/api/match/${encodeURIComponent(cleanId)}/matches`);
        if (reqId !== bannerRequestSeq) return;
        const matches = Array.isArray(res?.matches) ? res.matches : [];
        const liveMatch = matches.find((m) => String(m?.match_status || m?.status || '').toLowerCase() === 'live');
        const hasLive = Boolean(liveMatch);
        bindLiveBannerButtons(cleanId, hasLive);
        banner?.classList.toggle('is-active', hasLive);
    } catch (_) {
        if (reqId !== bannerRequestSeq) return;
        bindLiveBannerButtons(cleanId, false);
        banner?.classList.remove('is-active');
    }
}

function isSubstitutionAction(name) {
    const normalized = String(name || '').trim().toLowerCase();
    return (
        normalized === 'substitution' ||
        normalized === 'замена' ||
        normalized === 'sub' ||
        normalized.includes('substitut') ||
        normalized.includes('замен')
    );
}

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

function formatTelegramDisplayName(tgUser) {
    if (!tgUser || typeof tgUser !== 'object') return 'Пользователь Telegram';
    const fullName = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim();
    const uname = tgUser.username ? `@${String(tgUser.username).replace(/^@+/, '')}` : '';
    if (fullName && uname) return `${fullName} (${uname})`;
    if (fullName) return fullName;
    if (uname) return uname;
    if (tgUser.id) return `ID ${tgUser.id}`;
    return 'Пользователь Telegram';
}

async function resolveCurrentTelegramUser() {
    const rawTgUser = tg?.initDataUnsafe?.user || window.Telegram?.WebApp?.initDataUnsafe?.user || null;
    if (rawTgUser?.id) {
        return {
            id: String(rawTgUser.id).trim(),
            username: rawTgUser.username ? String(rawTgUser.username).trim() : '',
            first_name: rawTgUser.first_name ? String(rawTgUser.first_name).trim() : '',
            last_name: rawTgUser.last_name ? String(rawTgUser.last_name).trim() : '',
        };
    }

    for (const path of ['/api/auth/me', '/api/users/me']) {
        try {
            const me = await apiFetch(path);
            const u = me?.user || me;
            const tgId = u?.telegram_id ?? u?.tg_id ?? u?.id;
            if (tgId) {
                return {
                    id: String(tgId).trim(),
                    username: u?.username || u?.telegram_username || '',
                    first_name: u?.first_name || u?.name || '',
                    last_name: u?.last_name || '',
                };
            }
        } catch (_) {}
    }

    return null;
}

async function lookupPlayerByTelegramId(tgId) {
    if (!tgId) return null;

    const cleanTgId = String(tgId).trim();
    const matchesPlayer = (p) => {
        if (!p || typeof p !== 'object') return false;
        const pTg = p?.telegram_id != null ? String(p.telegram_id).trim() : '';
        const pUser = p?.user_id != null ? String(p.user_id).trim() : '';
        const pKey = p?.identity_key != null ? String(p.identity_key).trim() : '';
        return pTg === cleanTgId || pUser === cleanTgId || pKey === cleanTgId;
    };

    const fromRoster = playersList.find(matchesPlayer);
    if (fromRoster) return fromRoster;

    if (currentGameId) {
        try {
            const statusRes = await apiFetch(`/api/signups/status?game_id=${encodeURIComponent(String(currentGameId))}`);
            const roster = statusRes?.signups || statusRes?.players || statusRes?.confirmed_players || [];
            const matched = (Array.isArray(roster) ? roster : []).find(matchesPlayer);
            if (matched) {
                return {
                    ...matched,
                    id: resolveIdentityKey(matched),
                    name: matched.user_name || matched.name || formatTelegramDisplayName(currentTelegramUser),
                };
            }
        } catch (_) {}
    }

    return null;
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

    showStatus('');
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
            await loadGameReportContext(currentGameId);
        } else {
            syncBackLink();
            await syncLiveBanner('');
            await loadPlayerReport();
            renderPanels();
        }
    } catch (err) {
        showStatus('Не удалось загрузить игры: ' + (err?.message || 'ошибка'), true);
    }
}

async function loadPlayerReport() {
    const reqId = ++playerRequestSeq;
    const periodSel = document.getElementById('reportPeriodSelect');
    const period = periodSel?.value || 'all';

    if (!currentTelegramUser?.id) {
        if (reqId === playerRequestSeq) {
            resolvedPlayerRecord = null;
            playerReportData = null;
        }
        return;
    }

    const foundPlayer = await lookupPlayerByTelegramId(currentTelegramUser.id);
    if (reqId !== playerRequestSeq) return;
    resolvedPlayerRecord = foundPlayer;

    const periodParams = new URLSearchParams({
        telegram_id: String(currentTelegramUser.id),
        period,
    });
    if (foundPlayer?.id) {
        periodParams.set('player_id', String(foundPlayer.id));
    }
    if (period === 'day' && currentGameId) {
        periodParams.set('game_id', currentGameId);
    }

    const periodRes = await apiFetch(`/api/reports/player?${periodParams.toString()}`).catch(() => null);
    if (reqId !== playerRequestSeq) return;
    playerReportData = periodRes;
}

async function loadGameReportContext(gameId) {
    const reqId = ++contextRequestSeq;
    const params = new URLSearchParams(window.location.search);
    const queryChatId = (params.get('chat_id') || params.get('chatId') || '').trim();

    showStatus('');
    await syncLiveBanner(gameId);

    if (!gameId) {
        currentGroupId = queryChatId || null;
        playersList = [];
        catalogList = [];
        allDayRecords = [];
        dayTeamsStandings = [];
        syncBackLink();
        await loadPlayerReport();
        if (reqId === contextRequestSeq) renderPanels();
        return;
    }

    try {
        const [signupRes, matchStateRes, dayRecordsRes, liveReportData] = await Promise.all([
            apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`).catch(() => null),
            apiFetch(`/api/match/${encodeURIComponent(gameId)}/state`).catch(async () =>
                apiFetch(`/api/gameplay/${encodeURIComponent(gameId)}/state`).catch(() => null)
            ),
            loadDayRecords(gameId, null).catch(() => null),
            apiFetch(`/api/games/${encodeURIComponent(gameId)}/live-report`).catch(() => null),
        ]);

        if (reqId !== contextRequestSeq) return;

        const standings = Array.isArray(liveReportData?.standings) ? liveReportData.standings : [];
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
                ...p,
                id: key,
                identity_key: key,
                name: p?.user_name || p?.name || fallbackName,
            });
        });
        playersList = dedupedPlayers;

        if (currentGroupId) {
            const catRes = await apiFetch(
                `/api/lineup-balance/groups/${encodeURIComponent(String(currentGroupId))}/activities`
            ).catch(() => null);
            if (reqId !== contextRequestSeq) return;
            const rawActs = Array.isArray(catRes?.activities) ? catRes.activities : [];
            catalogList = rawActs.filter((a) => !isSubstitutionAction(a?.title || a?.name || a?.action_type));
        } else {
            catalogList = [];
        }

        const rawRecordsSource = (dayRecordsRes && Array.isArray(dayRecordsRes.records))
            ? dayRecordsRes.records
            : (matchStateRes?.day_activities || matchStateRes?.activities_log || []);

        allDayRecords = (Array.isArray(rawRecordsSource) ? rawRecordsSource : [])
            .filter((rec) => !isSubstitutionAction(resolveRecordActionName(rec)))
            .map((rec) => ({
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

const lineupModal = document.createElement('div');
lineupModal.id = 'lineupModal';
lineupModal.className = 'modal-backdrop';
lineupModal.innerHTML = `
    <div class="modal-box">
        <h3 class="edit-modal-title" id="lineupModalTitle">Состав команды</h3>
        <div id="lineupModalContent" style="max-height: 300px; overflow-y: auto;"></div>
        <div class="modal-footer"><button type="button" id="closeLineupModal">Закрыть</button></div>
    </div>
`;
document.body.appendChild(lineupModal);

const closeLineupModalBtn = document.getElementById('closeLineupModal');
if (closeLineupModalBtn) {
    closeLineupModalBtn.onclick = () => {
        lineupModal.classList.remove('is-open');
    };
}

lineupModal.addEventListener('click', (e) => {
    if (e.target === lineupModal) {
        lineupModal.classList.remove('is-open');
    }
});

function openLineupModal(teamName, players) {
    const titleEl = document.getElementById('lineupModalTitle');
    const contentEl = document.getElementById('lineupModalContent');
    if (titleEl) titleEl.textContent = teamName || 'Состав команды';
    if (contentEl) {
        const list = Array.isArray(players) ? players : [];
        contentEl.innerHTML = list.length
            ? list.map((p) => `
                <div style="padding: 6px 0; border-bottom: 1px solid var(--settings-border);">
                    ${escapeHtml(p?.name || p?.user_name || 'Игрок')}
                </div>
            `).join('')
            : '<div class="reports-muted">Состав не указан</div>';
    }
    lineupModal.classList.add('is-open');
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

    const rowsHtml = dayTeamsStandings.map((team, idx) => {
        const diff = Number(team.goal_diff ?? 0);
        const diffLabel = diff > 0 ? `+${diff}` : String(diff);
        const wdl = `${Number(team.wins ?? 0)}/${Number(team.draws ?? 0)}/${Number(team.losses ?? 0)}`;
        const scoreDiff = `${escapeHtml(diffLabel)} (${Number(team.goals_for ?? 0)}:${Number(team.goals_against ?? 0)})`;
        const teamName = escapeHtml(team.name || 'Команда');

        return `
            <tr>
                <td>
                    <button
                        type="button"
                        class="team-lineup-trigger"
                        data-team-index="${idx}"
                        style="background:none; border:none; padding:0; color:var(--settings-accent); cursor:pointer; text-decoration:underline; font-weight:700; text-align:left;"
                    >
                        ${idx + 1}. ${teamName}
                    </button>
                </td>
                <td><strong>${Number(team.points ?? 0)}</strong></td>
                <td>${escapeHtml(wdl)}</td>
                <td>${scoreDiff}</td>
            </tr>
        `;
    }).join('');

    container.innerHTML = `
        <div class="reports-table-wrap">
            <table class="reports-summary-table">
                <thead>
                    <tr>
                        <th>Команда</th>
                        <th>Очки</th>
                        <th>В/Н/П</th>
                        <th>Разница</th>
                    </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
            </table>
        </div>
    `;

    container.querySelectorAll('.team-lineup-trigger').forEach((btn) => {
        btn.onclick = () => {
            const idx = Number(btn.dataset.teamIndex);
            const team = dayTeamsStandings[idx];
            if (!team) return;
            openLineupModal(team.name || 'Команда', team.players || []);
        };
    });
}

function renderPlayerMetricsPanel() {
    const badgeEl = document.getElementById('currentPlayerBadge');
    const periodContainer = document.getElementById('playerMetricsContainer');
    const tgDisplayName = formatTelegramDisplayName(currentTelegramUser);

    if (badgeEl) {
        badgeEl.innerHTML = `Telegram: <strong>${escapeHtml(tgDisplayName)}</strong>`;
    }

    if (!periodContainer) return;

    if (!currentTelegramUser?.id || !playerReportData) {
        periodContainer.innerHTML = `
            <div class="reports-muted">
                Нет данных по игроку. Имя в Telegram: <strong>${escapeHtml(tgDisplayName)}</strong>
            </div>
        `;
        return;
    }

    const gamesCount = Number(playerReportData.games_count ?? 0);
    const totalActivities = Number(playerReportData.total_activities ?? 0);
    const avgActivities = Number(playerReportData.avg_activities_per_game ?? 0).toFixed(2);
    const winrate = Number(playerReportData.winrate ?? 0).toFixed(1);
    const lastVisited = formatLastVisited(playerReportData.last_visited_at);

    periodContainer.innerHTML = `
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
        if (title && !isSubstitutionAction(title) && !seenActions.has(title)) {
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
        const actionName = resolveRecordActionName(rec);
        if (isSubstitutionAction(actionName)) return;

        const pid = String(rec.player_id || '');
        if (!pid) return;
        if (!playersMap.has(pid)) {
            playersMap.set(pid, {
                name: rec.player_name || rec.user_name || `Игрок (${pid.slice(0, 8)})`,
                counts: new Map(),
            });
        }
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
    renderDayTeamsPanel();
    renderPlayerMetricsPanel();
    renderActivitiesMatrixPanel();
}

async function init() {
    tg?.ready?.();
    tg?.expand?.();
    syncBackLink();
    currentTelegramUser = await resolveCurrentTelegramUser();
    renderPlayerMetricsPanel();
    await syncLiveBanner('');

    document.getElementById('reportGameSelect')?.addEventListener('change', async (e) => {
        currentGameId = e.target.value || null;
        syncBackLink();
        await loadGameReportContext(currentGameId);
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