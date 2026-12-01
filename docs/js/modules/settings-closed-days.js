import { apiFetch } from '../core/api.js';
import { CONFIG } from '../core/config.js';
import { tg } from '../core/tg.js';
import { escapeHtml } from '../core/ui.js';

let dayGamesCache = [];
let hooks = {
    getChatId: () => null,
    showStatus: () => {},
    formatError: (err) => String(err?.message || err || 'Ошибка'),
};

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

function getGameLabel(game) {
    if (!game || typeof game !== 'object') return 'Игра';
    const id = getGameKey(game);
    const dateStr = game.date || 'Без даты';
    const groupTitle = game.chat_title || game.group_title || '';
    const venue = game.venue_name || game.venue?.name || game.title || (id ? `Игра #${id}` : 'Игра');
    const score = game.current_score ? `счёт ${game.current_score}` : '';
    return [dateStr, groupTitle, venue, score].filter(Boolean).join(' — ');
}

function setCloseDayFeedback(text, mode = null) {
    const box = document.getElementById('closeDayFeedback');
    if (!box) return;
    box.classList.remove('is-error', 'is-success', 'is-visible');
    if (!text) {
        box.textContent = '';
        return;
    }
    box.classList.add('is-visible', mode === 'success' ? 'is-success' : 'is-error');
    box.textContent = text;
}

export function clearCloseDayFeedback() {
    setCloseDayFeedback('', null);
}

function getGameStatusLabel(game) {
    if (game?.is_editing_closed) return 'идёт правка';
    const st = String(game?.status || 'open').toLowerCase();
    if (st === 'closed') return 'закрыт';
    if (st === 'cancelled') return 'отменён';
    return 'открыт';
}

function getBackendOrigin() {
    const base = String(CONFIG?.API_BASE_URL || '').trim().replace(/\/+$/, '');
    return base.replace(/\/api$/i, '');
}

function buildLiveReportUrl(gameId) {
    return `${getBackendOrigin()}/live/${encodeURIComponent(gameId)}`;
}

function buildPngReportUrl(gameId) {
    return `${getBackendOrigin()}/api/reports/day/${encodeURIComponent(gameId)}/image.png`;
}

function openInNewWindow(url) {
    if (!url) return;
    if (typeof tg?.openLink === 'function') {
        tg.openLink(url);
        return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
}

function ensureLiveLinkBox() {
    let box = document.getElementById('liveReportLinkBox');
    if (box) return box;

    const section = document.getElementById('closedDaysSection');
    if (!section) return null;

    box = document.createElement('div');
    box.id = 'liveReportLinkBox';
    box.className = 'items-list';

    const actions = section.querySelector('.closed-day-actions');
    if (actions) {
        actions.insertAdjacentElement('beforebegin', box);
    } else {
        section.appendChild(box);
    }
    return box;
}

async function copyTextToClipboard(text) {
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

function renderLiveReportLinks() {
    const box = ensureLiveLinkBox();
    if (!box) return;

    const gameId = String(document.getElementById('closedDaySelect')?.value || '').trim();
    if (!gameId) {
        box.innerHTML = '';
        return;
    }

    const liveUrl = buildLiveReportUrl(gameId);
    const pngUrl = buildPngReportUrl(gameId);

    box.innerHTML = `
        <div class="entity-row">
            <div class="entity-main">
                <span class="entity-title">Ссылка на лайв-таблицу</span>
                <span class="entity-sub" id="liveReportUrlText">${escapeHtml(liveUrl)}</span>
            </div>
            <div class="entity-actions">
                <button type="button" class="btn-mini" id="btnOpenLiveReportUrl">Открыть</button>
                <button type="button" class="btn-mini" id="btnCopyLiveReportUrl">Копировать</button>
                <button type="button" class="btn-mini" id="btnOpenPngReportUrl">PNG</button>
            </div>
        </div>
    `;

    document.getElementById('btnOpenLiveReportUrl')?.addEventListener('click', () => {
        openInNewWindow(liveUrl);
    });

    document.getElementById('btnOpenPngReportUrl')?.addEventListener('click', () => {
        openInNewWindow(pngUrl);
    });

    document.getElementById('btnCopyLiveReportUrl')?.addEventListener('click', async () => {
        try {
            await copyTextToClipboard(liveUrl);
            setCloseDayFeedback('Ссылка на лайв-таблицу скопирована', 'success');
            hooks.showStatus('✅ Ссылка скопирована', false);
        } catch (err) {
            setCloseDayFeedback('Не удалось скопировать ссылку: ' + hooks.formatError(err), 'error');
        }
    });
}

export function renderClosedDayMeta() {
    const sel = document.getElementById('closedDaySelect');
    const metaEl = document.getElementById('closedDayMeta');
    if (!sel || !metaEl) return;

    const selectedKey = String(sel.value || '').trim();
    const game = dayGamesCache.find((g) => getGameKey(g) === selectedKey);
    if (!game) {
        metaEl.textContent = '';
        renderLiveReportLinks();
        return;
    }

    const statusLabel = getGameStatusLabel(game);
    const closedDate = game.closed_at ? ` · Закрыт: ${new Date(game.closed_at).toLocaleString('ru-RU')}` : '';
    const scoreboardInfo = game.scoreboard?.name || game.scoreboard?.code || game.scoreboard_code || '';
    const sbPart = scoreboardInfo ? ` · Табло: ${scoreboardInfo}` : '';
    metaEl.textContent = `Статус: ${statusLabel}${sbPart}${closedDate}`;
    renderLiveReportLinks();
}

export async function loadClosedDays(chatId) {
    const sel = document.getElementById('closedDaySelect');
    if (!sel) return;

    if (!chatId) {
        dayGamesCache = [];
        sel.innerHTML = '<option value="">Выберите группу</option>';
        renderClosedDayMeta();
        return;
    }

    try {
        const res = await apiFetch('/api/signups/my-games');
        const rawList = Array.isArray(res) ? res : (Array.isArray(res?.games) ? res.games : []);
        const allGames = rawList.map((item) => item?.game || item).filter(Boolean);
        const matched = allGames.filter((g) => {
            const gChat = g.chat_id ?? g.group_id;
            return gChat != null && String(gChat) === String(chatId);
        });
        const games = matched.length > 0 ? matched : allGames.filter((g) => (g.chat_id ?? g.group_id) == null);

        dayGamesCache = games;
        if (!games.length) {
            sel.innerHTML = '<option value="">Нет игровых дней для группы</option>';
            renderClosedDayMeta();
            return;
        }

        const prevId = String(sel.value || '').trim();
        sel.innerHTML = games.map((g) => {
            const id = getGameKey(g);
            const label = getGameLabel(g);
            const statusLabel = getGameStatusLabel(g);
            const selected = id && id === prevId ? 'selected' : '';
            return `<option value="${escapeHtml(id)}" ${selected}>${escapeHtml(`${label} [${statusLabel}]`)}</option>`;
        }).join('');
        renderClosedDayMeta();
    } catch (_) {
        sel.innerHTML = '<option value="">Не удалось загрузить игровые дни</option>';
        renderClosedDayMeta();
    }
}

async function handleCloseDay() {
    const chatId = hooks.getChatId?.();
    const gameId = String(document.getElementById('closedDaySelect')?.value || '').trim();
    if (!gameId) {
        setCloseDayFeedback('Выберите игровой день для закрытия', 'error');
        return;
    }

    const btn = document.getElementById('btnCloseDay');
    if (btn) btn.disabled = true;
    setCloseDayFeedback('', null);

    try {
        await apiFetch(`/api/games/${encodeURIComponent(gameId)}/close`, {
            method: 'POST',
        });
        setCloseDayFeedback('Игровой день закрыт, рейтинги TrueSkill пересчитаны', 'success');
        hooks.showStatus('✅ Игровой день закрыт', false);
        await loadClosedDays(chatId);
    } catch (err) {
        const detail = err?.data?.detail || err?.detail;
        if (detail && typeof detail === 'object' && Array.isArray(detail.unfinished_matches)) {
            const listText = detail.unfinished_matches
                .map((m) => `матч #${m.match_order ?? m.id} (${m.match_status})`)
                .join(', ');
            setCloseDayFeedback(`${detail.message || 'Есть незавершённые матчи'}: ${listText}`, 'error');
        } else {
            const msg = typeof detail === 'string' ? detail : hooks.formatError(err);
            setCloseDayFeedback(msg, 'error');
        }
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function handleUnlockClosedDay() {
    const chatId = hooks.getChatId?.();
    const gameId = String(document.getElementById('closedDaySelect')?.value || '').trim();
    if (!gameId) {
        hooks.showStatus('Выберите закрытый день', true);
        return;
    }

    const btn = document.getElementById('btnUnlockClosedDay');
    if (btn) btn.disabled = true;
    setCloseDayFeedback('', null);
    try {
        await apiFetch(`/api/games/${encodeURIComponent(gameId)}/unlock-closed-edit`, {
            method: 'POST',
        });
        hooks.showStatus('✅ День разблокирован для правки', false);
        await loadClosedDays(chatId);
    } catch (err) {
        hooks.showStatus('Ошибка разблокировки дня: ' + hooks.formatError(err), true);
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function handleOpenClosedDayMatch() {
    const gameId = String(document.getElementById('closedDaySelect')?.value || '').trim();
    if (!gameId) {
        hooks.showStatus('Выберите закрытый день', true);
        return;
    }

    const btn = document.getElementById('btnOpenClosedDayMatch');
    if (btn) btn.disabled = true;

    try {
        const game = dayGamesCache.find((g) => getGameKey(g) === gameId);
        if (game && String(game.status || '').toLowerCase() === 'closed' && !game.is_editing_closed) {
            await apiFetch(`/api/games/${encodeURIComponent(gameId)}/unlock-closed-edit`, {
                method: 'POST',
            });
        }
        window.location.href = `match.html?game_id=${encodeURIComponent(gameId)}&allow_closed_edit=1`;
    } catch (err) {
        hooks.showStatus('Ошибка разблокировки дня: ' + hooks.formatError(err), true);
        if (btn) btn.disabled = false;
    }
}

async function handleFinishClosedDay() {
    const chatId = hooks.getChatId?.();
    const gameId = String(document.getElementById('closedDaySelect')?.value || '').trim();
    if (!gameId) {
        hooks.showStatus('Выберите закрытый день', true);
        return;
    }

    const btn = document.getElementById('btnFinishClosedDay');
    if (btn) btn.disabled = true;
    setCloseDayFeedback('', null);
    try {
        const res = await apiFetch(`/api/games/${encodeURIComponent(gameId)}/finish-closed-edit`, {
            method: 'POST',
            body: JSON.stringify({ recalculate_subsequent_days: true }),
        });
        const laterCount = Array.isArray(res?.recalculated_subsequent_days)
            ? res.recalculated_subsequent_days.length
            : 0;
        const suffix = laterCount > 0 ? ` (пересчитано последующих дней: ${laterCount})` : '';
        hooks.showStatus(`✅ Правка завершена, снапшот и TrueSkill пересчитаны${suffix}`, false);
        await loadClosedDays(chatId);
    } catch (err) {
        hooks.showStatus('Ошибка завершения правки: ' + hooks.formatError(err), true);
    } finally {
        if (btn) btn.disabled = false;
    }
}

export function initClosedDaysModule(customHooks) {
    hooks = { ...hooks, ...customHooks };
    document.getElementById('closedDaySelect')?.addEventListener('change', () => {
        setCloseDayFeedback('', null);
        renderClosedDayMeta();
    });
    document.getElementById('btnCloseDay')?.addEventListener('click', handleCloseDay);
    document.getElementById('btnUnlockClosedDay')?.addEventListener('click', handleUnlockClosedDay);
    document.getElementById('btnOpenClosedDayMatch')?.addEventListener('click', handleOpenClosedDayMatch);
    document.getElementById('btnFinishClosedDay')?.addEventListener('click', handleFinishClosedDay);
}