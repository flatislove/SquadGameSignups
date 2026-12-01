import { apiFetch } from '../core/api.js';
import { escapeHtml } from '../core/ui.js';

let dayGamesCache = [];
let listenersBound = false;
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
    const st = String(game?.status || 'open').toLowerCase();
    if (st === 'closed') return 'закрыт';
    if (st === 'cancelled') return 'отменён';
    return 'открыт';
}

function syncDayActionButtons() {
    const sel = document.getElementById('closedDaySelect');
    const gameId = String(sel?.value || '').trim();
    const game = dayGamesCache.find((g) => getGameKey(g) === gameId);
    const isClosed = String(game?.status || '').toLowerCase() === 'closed';

    const closeBtn = document.getElementById('btnCloseDay');
    const recalcBtn = document.getElementById('btnRecalculateTrueSkill');

    if (closeBtn) closeBtn.disabled = !gameId || isClosed;
    if (recalcBtn) recalcBtn.disabled = !gameId;
}

function ensureSimpleDayActionsDom() {
    const section = document.getElementById('closedDaysSection');
    if (!section) return;

    const oldLiveBox = document.getElementById('liveReportLinkBox');
    if (oldLiveBox) oldLiveBox.remove();

    const actionsBox = section.querySelector('.closed-day-actions');
    if (!actionsBox) return;

    const unlockBtn = document.getElementById('btnUnlockClosedDay');
    const openMatchBtn = document.getElementById('btnOpenClosedDayMatch');
    const finishBtn = document.getElementById('btnFinishClosedDay');
    unlockBtn?.remove();
    openMatchBtn?.remove();
    finishBtn?.remove();

    let closeBtn = document.getElementById('btnCloseDay');
    if (!closeBtn) {
        closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.id = 'btnCloseDay';
        actionsBox.appendChild(closeBtn);
    }
    closeBtn.className = 'btn-primary settings-submit-btn';
    closeBtn.textContent = '🔒 Закрыть день';

    let recalcBtn = document.getElementById('btnRecalculateTrueSkill');
    if (!recalcBtn) {
        recalcBtn = document.createElement('button');
        recalcBtn.type = 'button';
        recalcBtn.id = 'btnRecalculateTrueSkill';
        recalcBtn.className = 'btn-secondary settings-submit-btn';
        recalcBtn.textContent = '🔄 Пересчитать TrueSkill';
        actionsBox.appendChild(recalcBtn);
    }
}

export function renderClosedDayMeta() {
    const sel = document.getElementById('closedDaySelect');
    const metaEl = document.getElementById('closedDayMeta');
    if (!sel || !metaEl) return;

    const selectedKey = String(sel.value || '').trim();
    const game = dayGamesCache.find((g) => getGameKey(g) === selectedKey);
    if (!game) {
        metaEl.textContent = '';
        syncDayActionButtons();
        return;
    }

    const statusLabel = getGameStatusLabel(game);
    const closedDate = game.closed_at ? ` · Закрыт: ${new Date(game.closed_at).toLocaleString('ru-RU')}` : '';
    metaEl.textContent = `Статус: ${statusLabel}${closedDate}`;
    syncDayActionButtons();
}

export async function loadClosedDays(chatId) {
    ensureSimpleDayActionsDom();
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
        dayGamesCache = dayGamesCache.map((g) =>
            getGameKey(g) === gameId
                ? { ...g, status: 'closed', closed_at: g.closed_at || new Date().toISOString() }
                : g
        );
        renderClosedDayMeta();
        setCloseDayFeedback('Игровой день закрыт', 'success');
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
        syncDayActionButtons();
    }
}

async function handleRecalculateTrueSkill() {
    const gameId = String(document.getElementById('closedDaySelect')?.value || '').trim();
    if (!gameId) {
        setCloseDayFeedback('Выберите игровой день для пересчёта TrueSkill', 'error');
        return;
    }

    const btn = document.getElementById('btnRecalculateTrueSkill');
    if (btn) btn.disabled = true;
    setCloseDayFeedback('', null);

    try {
        await apiFetch(`/api/games/${encodeURIComponent(gameId)}/recalculate-trueskill`, {
            method: 'POST',
        });
        setCloseDayFeedback('Рейтинги TrueSkill пересчитаны', 'success');
        hooks.showStatus('✅ TrueSkill пересчитан', false);
    } catch (err) {
        const msg = hooks.formatError(err);
        setCloseDayFeedback('Ошибка пересчёта TrueSkill: ' + msg, 'error');
    } finally {
        syncDayActionButtons();
    }
}

export function openMatchEditorForGame(gameId) {
    const cleanId = String(gameId || '').trim();
    if (!cleanId) {
        hooks.showStatus('Выберите игру', true);
        return;
    }
    window.location.href = `match.html?game_id=${encodeURIComponent(cleanId)}`;
}

export function initClosedDaysModule(customHooks) {
    hooks = { ...hooks, ...customHooks };
    ensureSimpleDayActionsDom();

    if (!listenersBound) {
        document.getElementById('closedDaySelect')?.addEventListener('change', () => {
            setCloseDayFeedback('', null);
            renderClosedDayMeta();
        });
        document.getElementById('btnCloseDay')?.addEventListener('click', handleCloseDay);
        document.getElementById('btnRecalculateTrueSkill')?.addEventListener('click', handleRecalculateTrueSkill);
        listenersBound = true;
    }

    syncDayActionButtons();
}