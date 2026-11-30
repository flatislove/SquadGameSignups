import { apiFetch } from '../core/api.js';
import { getStartParam, tg } from '../core/tg.js';
import { escapeHtml } from '../core/ui.js';
import { initGroupActivityCatalog } from '../roster/day_activities.js';
import { CONFIG } from '../core/config.js';

const STATUS_TIMEOUT_MS = 3000;
const GROUP_STORAGE_KEY = CONFIG.STORAGE_KEYS.GROUP_ID;

let currentChatId = null;
let venuesCache = [];
let playersCache = [];
let closedDaysCache = [];
let editContext = null;
let isInitialized = false;

function formatError(err) {
    if (!err) return 'Неизвестная ошибка';
    if (typeof err === 'string') return err;
    if (err.message) return err.message;
    try {
        return JSON.stringify(err);
    } catch (_) {
        return 'Ошибка запроса';
    }
}

function showStatus(msg, isError) {
    const el = document.getElementById('statusMessage');
    if (!el) return;
    el.classList.remove('is-error', 'is-success');
    el.classList.add(isError ? 'is-error' : 'is-success');
    el.textContent = msg;
    setTimeout(() => {
        if (el.textContent === msg) {
            el.textContent = '';
            el.classList.remove('is-error', 'is-success');
        }
    }, STATUS_TIMEOUT_MS);
}

function setDepositReceiptStatus(text, isError = false) {
    const statusEl = document.getElementById('groupDepositReceiptStatus');
    if (!statusEl) return;
    statusEl.classList.remove('is-error', 'is-success');
    if (text) {
        statusEl.classList.add(isError ? 'is-error' : 'is-success');
    }
    statusEl.textContent = text || '';
}

function ensureDepositSectionContainer() {
    let container = document.getElementById('groupDepositSection');
    if (container) return container;

    const anchor =
        document.getElementById('groupActivityCatalogContainer')?.closest('.settings-card, .card, section') ||
        document.getElementById('groupActivityCatalogContainer')?.parentElement;

    container = document.createElement('section');
    container.id = 'groupDepositSection';
    container.className = 'settings-card card';

    if (anchor && anchor.parentElement) {
        anchor.parentElement.insertBefore(container, anchor);
    } else {
        document.body.appendChild(container);
    }
    return container;
}

async function fetchGroupDepositBalance(chatId) {
    try {
        const res = await apiFetch(`/api/payments/deposit?chat_id=${encodeURIComponent(chatId)}`);
        if (typeof res?.balance === 'number') return res.balance;
        if (typeof res?.deposit_balance === 'number') return res.deposit_balance;
        if (res?.balance != null) return Number(res.balance) || 0;
        if (res?.deposit_balance != null) return Number(res.deposit_balance) || 0;
    } catch (_) {
        // Fallback if dedicated endpoint path differs
    }
    return 0;
}

function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = String(reader.result || '');
            const idx = result.indexOf(',');
            resolve(idx >= 0 ? result.slice(idx + 1) : result);
        };
        reader.onerror = () => reject(reader.error || new Error('Ошибка чтения файла'));
        reader.readAsDataURL(file);
    });
}

async function handleDepositReceiptSubmit(e) {
    e.preventDefault();
    if (!currentChatId) {
        setDepositReceiptStatus('Чек отклонён', true);
        return;
    }

    const textEl = document.getElementById('groupDepositReceiptText');
    const fileEl = document.getElementById('groupDepositReceiptFile');
    const submitBtn = document.getElementById('groupDepositReceiptSubmit');

    const rawText = (textEl?.value || '').trim();
    const file = fileEl?.files?.[0] || null;

    if (!rawText && !file) {
        setDepositReceiptStatus('Чек отклонён', true);
        return;
    }

    if (submitBtn) submitBtn.disabled = true;
    setDepositReceiptStatus('', false);

    try {
        let pdfBase64 = null;
        let imageBase64 = null;

        if (file) {
            const b64 = await readFileAsBase64(file);
            if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
                pdfBase64 = b64;
            } else {
                imageBase64 = b64;
            }
        }

        const uploadRes = await apiFetch('/api/receipts/upload', {
            method: 'POST',
            body: JSON.stringify({
                raw_text: rawText || null,
                pdf_base64: pdfBase64,
                image_base64: imageBase64,
            }),
        });

        const receiptId = uploadRes?.receipt_id || null;
        if (!receiptId && !rawText) {
            setDepositReceiptStatus('Чек отклонён', true);
            return;
        }

        const topupRes = await apiFetch('/api/receipts/deposit-topup', {
            method: 'POST',
            body: JSON.stringify({
                chat_id: Number.isNaN(Number(currentChatId)) ? currentChatId : Number(currentChatId),
                receipt_id: receiptId,
            }),
        });

        const accepted = Boolean(topupRes?.ok && topupRes?.is_valid);
        setDepositReceiptStatus(accepted ? 'Чек принят' : 'Чек отклонён', !accepted);

        if (accepted) {
            if (textEl) textEl.value = '';
            if (fileEl) fileEl.value = '';
            await loadGroupDepositSection(currentChatId);
            await loadPlayers(currentChatId);
        }
    } catch (_) {
        setDepositReceiptStatus('Чек отклонён', true);
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
}

async function loadGroupDepositSection(chatId) {
    const container = ensureDepositSectionContainer();
    if (!chatId) {
        container.innerHTML = `
            <h3 class="settings-title">Депозит группы</h3>
            <div class="settings-placeholder">Выберите группу, чтобы посмотреть баланс депозита и отправить чек</div>
        `;
        return;
    }

    container.innerHTML = `
        <h3 class="settings-title">Депозит группы</h3>
        <div class="empty-placeholder">Загрузка баланса депозита...</div>
    `;

    const balance = await fetchGroupDepositBalance(chatId);
    const formattedBalance = Number(balance || 0).toLocaleString('ru-RU');

    container.innerHTML = `
        <div class="deposit-summary-row">
            <h3 class="settings-title">Депозит группы</h3>
            <div class="deposit-balance-badge" id="groupDepositBalanceValue">${escapeHtml(formattedBalance)}</div>
        </div>
        <form id="groupDepositReceiptForm" class="deposit-receipt-form">
            <div class="modal-field">
                <label for="groupDepositReceiptText">Текст чека</label>
                <textarea id="groupDepositReceiptText" class="field-input" rows="2" placeholder="Вставьте текст чека"></textarea>
            </div>
            <div class="modal-field">
                <label for="groupDepositReceiptFile">Файл чека (PDF или изображение)</label>
                <input id="groupDepositReceiptFile" class="field-input" type="file" accept="application/pdf,image/*">
            </div>
            <button type="submit" id="groupDepositReceiptSubmit" class="btn-mini">Отправить чек</button>
            <div id="groupDepositReceiptStatus" class="deposit-receipt-status" role="status"></div>
        </form>
    `;

    document.getElementById('groupDepositReceiptForm')?.addEventListener('submit', handleDepositReceiptSubmit);
}

function renderClosedDayMeta() {
    const sel = document.getElementById('closedDaySelect');
    const metaEl = document.getElementById('closedDayMeta');
    if (!sel || !metaEl) return;

    const game = closedDaysCache.find((g) => String(g.id || g.game_id) === String(sel.value));
    if (!game) {
        metaEl.textContent = '';
        return;
    }

    const modeText = game.is_editing_closed ? 'Режим правки активен' : 'Закрыт';
    const closedDate = game.closed_at ? ` · Закрыт: ${new Date(game.closed_at).toLocaleString('ru-RU')}` : '';
    metaEl.textContent = `Статус: ${modeText}${closedDate}`;
}

async function loadClosedDays(chatId) {
    const sel = document.getElementById('closedDaySelect');
    if (!sel) return;

    if (!chatId) {
        closedDaysCache = [];
        sel.innerHTML = '<option value="">Выберите группу</option>';
        renderClosedDayMeta();
        return;
    }

    try {
        const res = await apiFetch('/api/signups/my-games');
        const rawList = Array.isArray(res) ? res : (Array.isArray(res?.games) ? res.games : []);
        const games = rawList
            .map((item) => item.game || item)
            .filter((g) => {
                const sameChat = g.chat_id == null || String(g.chat_id) === String(chatId);
                const st = String(g.status || '').toLowerCase();
                return sameChat && (st === 'closed' || Boolean(g.is_editing_closed));
            });

        closedDaysCache = games;
        if (!games.length) {
            sel.innerHTML = '<option value="">Нет закрытых дней</option>';
            renderClosedDayMeta();
            return;
        }

        const prevId = sel.value;
        sel.innerHTML = games.map((g) => {
            const id = String(g.id || g.game_id || '');
            const dateStr = g.date || 'Без даты';
            const title = g.venue_name || g.venue?.name || g.title || `Игра #${id}`;
            const selected = id === String(prevId) ? 'selected' : '';
            return `<option value="${escapeHtml(id)}" ${selected}>${escapeHtml(`${dateStr} — ${title}`)}</option>`;
        }).join('');
        renderClosedDayMeta();
    } catch (_) {
        sel.innerHTML = '<option value="">Не удалось загрузить закрытые дни</option>';
        renderClosedDayMeta();
    }
}

async function handleUnlockClosedDay() {
    const gameId = document.getElementById('closedDaySelect')?.value;
    if (!gameId) {
        showStatus('Выберите закрытый день', true);
        return;
    }

    const btn = document.getElementById('btnUnlockClosedDay');
    if (btn) btn.disabled = true;
    try {
        await apiFetch(`/api/games/${encodeURIComponent(gameId)}/unlock-closed-edit`, {
            method: 'POST',
        });
        showStatus('✅ День разблокирован для правки', false);
        await loadClosedDays(currentChatId);
    } catch (err) {
        showStatus('Ошибка разблокировки дня: ' + formatError(err), true);
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function handleOpenClosedDayMatch() {
    const gameId = document.getElementById('closedDaySelect')?.value;
    if (!gameId) {
        showStatus('Выберите закрытый день', true);
        return;
    }

    const game = closedDaysCache.find((g) => String(g.id || g.game_id) === String(gameId));
    if (game && !game.is_editing_closed) {
        try {
            await apiFetch(`/api/games/${encodeURIComponent(gameId)}/unlock-closed-edit`, {
                method: 'POST',
            });
        } catch (err) {
            showStatus('Ошибка разблокировки дня: ' + formatError(err), true);
            return;
        }
    }

    window.location.href = `match.html?game_id=${encodeURIComponent(gameId)}&allow_closed_edit=1`;
}

async function handleFinishClosedDay() {
    const gameId = document.getElementById('closedDaySelect')?.value;
    if (!gameId) {
        showStatus('Выберите закрытый день', true);
        return;
    }

    const btn = document.getElementById('btnFinishClosedDay');
    if (btn) btn.disabled = true;
    try {
        const res = await apiFetch(`/api/games/${encodeURIComponent(gameId)}/finish-closed-edit`, {
            method: 'POST',
            body: JSON.stringify({ recalculate_subsequent_days: true }),
        });
        const laterCount = Array.isArray(res?.recalculated_subsequent_days)
            ? res.recalculated_subsequent_days.length
            : 0;
        const suffix = laterCount > 0 ? ` (пересчитано последующих дней: ${laterCount})` : '';
        showStatus(`✅ Правка завершена, снапшот и TrueSkill пересчитаны${suffix}`, false);
        await loadClosedDays(currentChatId);
    } catch (err) {
        showStatus('Ошибка завершения правки: ' + formatError(err), true);
    } finally {
        if (btn) btn.disabled = false;
    }
}

function openEditModal(ctx) {
    editContext = ctx;
    const modal = document.getElementById('editModal');
    const titleEl = document.getElementById('editModalTitle');
    const fieldsEl = document.getElementById('editModalFields');
    if (!modal || !titleEl || !fieldsEl) return;

    titleEl.textContent = ctx.title;

    if (ctx.type === 'venue') {
        fieldsEl.innerHTML = `
            <div class="modal-field">
                <label for="editVenueName">Название площадки</label>
                <input id="editVenueName" class="field-input" type="text" value="${escapeHtml(ctx.item.name || ctx.item.title || '')}" required>
            </div>
            <div class="modal-field">
                <label for="editVenueAddress">Адрес / описание</label>
                <input id="editVenueAddress" class="field-input" type="text" value="${escapeHtml(ctx.item.address || ctx.item.description || '')}">
            </div>
        `;
    } else if (ctx.type === 'player') {
        const g = (ctx.item.gender || 'male').toLowerCase() === 'female' ? 'female' : 'male';
        fieldsEl.innerHTML = `
            <div class="modal-field">
                <label for="editPlayerName">Имя</label>
                <input id="editPlayerName" class="field-input" type="text" value="${escapeHtml(ctx.item.name || '')}" required>
            </div>
            <div class="modal-field">
                <label for="editPlayerGender">Пол</label>
                <select id="editPlayerGender" class="field-select">
                    <option value="male" ${g === 'male' ? 'selected' : ''}>Мужской</option>
                    <option value="female" ${g === 'female' ? 'selected' : ''}>Женский</option>
                </select>
            </div>
            <div class="modal-field">
                <label for="editPlayerUsername">Telegram username</label>
                <input id="editPlayerUsername" class="field-input" type="text" value="${escapeHtml(ctx.item.telegram_username || '')}">
            </div>
        `;
    }

    modal.classList.add('is-open');
}

function closeEditModal() {
    editContext = null;
    document.getElementById('editModal')?.classList.remove('is-open');
}

async function fetchAdminGroups() {
    try {
        const adminChats = await apiFetch('/api/groups/admin-chats');
        return Array.isArray(adminChats) ? adminChats : [];
    } catch (_) {
        try {
            const ctx = await apiFetch('/api/me/context');
            return ctx?.admin_groups || ctx?.groups || [];
        } catch (__) {
            try {
                const res = await apiFetch('/api/groups');
                return Array.isArray(res) ? res : (res?.groups || []);
            } catch (___) {
                return [];
            }
        }
    }
}

async function loadGroupActivityCatalogSection(chatId) {
    const container = document.getElementById('groupActivityCatalogContainer');
    if (!container) return;

    if (!chatId) {
        container.innerHTML = '<div class="settings-placeholder">Выберите группу, чтобы просмотреть или настроить справочник активностей</div>';
        return;
    }

    try {
        await initGroupActivityCatalog(container, String(chatId));
    } catch (err) {
        container.innerHTML = `<div class="empty-placeholder is-error">Не удалось загрузить справочник активностей: ${escapeHtml(formatError(err))}</div>`;
    }
}

async function loadVenues() {
    const listEl = document.getElementById('venuesList');
    if (!listEl) return;
    listEl.innerHTML = '<div class="empty-placeholder">Загрузка площадок...</div>';

    try {
        const query = currentChatId ? `?chat_id=${encodeURIComponent(currentChatId)}` : '';
        const res = await apiFetch(`/api/venues${query}`);
        const venues = Array.isArray(res?.venues) ? res.venues : (Array.isArray(res) ? res : []);
        venuesCache = venues;

        if (venues.length === 0) {
            listEl.innerHTML = '<div class="empty-placeholder">Площадок пока нет</div>';
            return;
        }

        listEl.innerHTML = '';
        venues.forEach((v) => {
            const id = v.id;
            const name = v.name || v.title || 'Площадка';
            const address = v.address || v.description || '';

            const row = document.createElement('div');
            row.className = 'entity-row';
            row.innerHTML = `
                <div class="entity-main">
                    <span class="entity-title">${escapeHtml(name)}</span>
                    ${address ? `<span class="entity-sub">${escapeHtml(address)}</span>` : ''}
                </div>
                <div class="entity-actions">
                    <button type="button" class="btn-mini" data-action="edit">Изменить</button>
                    <button type="button" class="btn-mini btn-mini-danger" data-action="delete">Удалить</button>
                </div>
            `;

            row.querySelector('[data-action="edit"]')?.addEventListener('click', () => {
                openEditModal({ type: 'venue', title: 'Редактировать площадку', item: v });
            });

            row.querySelector('[data-action="delete"]')?.addEventListener('click', async () => {
                if (!confirm(`Удалить площадку «${name}»?`)) return;
                try {
                    await apiFetch(`/api/venues/${encodeURIComponent(id)}`, { method: 'DELETE' });
                    showStatus('✅ Площадка удалена', false);
                    await loadVenues();
                } catch (err) {
                    showStatus('Ошибка удаления площадки: ' + formatError(err), true);
                }
            });

            listEl.appendChild(row);
        });
    } catch (err) {
        listEl.innerHTML = `<div class="empty-placeholder is-error">Не удалось загрузить площадки: ${escapeHtml(formatError(err))}</div>`;
    }
}

async function handleAddVenue() {
    const nameEl = document.getElementById('venueNameInput');
    const addrEl = document.getElementById('venueAddressInput');
    const btnEl = document.getElementById('btnAddVenue');

    const name = (nameEl?.value || '').trim();
    if (!name) {
        showStatus('Введите название площадки', true);
        nameEl?.focus();
        return;
    }

    const address = (addrEl?.value || '').trim() || null;
    if (btnEl) btnEl.disabled = true;
    try {
        await apiFetch('/api/venues', {
            method: 'POST',
            body: JSON.stringify({
                name,
                address,
                chat_id: currentChatId ? Number(currentChatId) : null,
            }),
        });
        if (nameEl) nameEl.value = '';
        if (addrEl) addrEl.value = '';
        showStatus('✅ Площадка добавлена', false);
        await loadVenues();
    } catch (err) {
        showStatus('Ошибка добавления площадки: ' + formatError(err), true);
    } finally {
        if (btnEl) btnEl.disabled = false;
    }
}

async function loadPlayers(chatId) {
    const listEl = document.getElementById('playersList');
    if (!listEl) return;

    if (!chatId) {
        playersCache = [];
        listEl.innerHTML = '<div class="empty-placeholder">Выберите группу для просмотра игроков</div>';
        return;
    }

    listEl.innerHTML = '<div class="empty-placeholder">Загрузка игроков...</div>';

    try {
        const res = await apiFetch(`/api/signups/players?chat_id=${encodeURIComponent(chatId)}`);
        const players = Array.isArray(res?.players) ? res.players : (Array.isArray(res) ? res : []);
        playersCache = players;

        if (players.length === 0) {
            listEl.innerHTML = '<div class="empty-placeholder">Игроков в базе пока нет</div>';
            return;
        }

        listEl.innerHTML = '';
        players.forEach((p) => {
            const id = p.id;
            const name = p.name || 'Игрок';
            const genderLabel = (p.gender || 'male').toLowerCase() === 'female' ? 'Ж' : 'М';
            const uname = p.telegram_username ? `@${String(p.telegram_username).replace(/^@/, '')}` : '';

            const row = document.createElement('div');
            row.className = 'entity-row';
            row.innerHTML = `
                <div class="entity-main">
                    <span class="entity-title">${escapeHtml(name)}</span>
                    <span class="entity-sub">Пол: ${genderLabel}${uname ? ` · ${escapeHtml(uname)}` : ''}</span>
                </div>
                <div class="entity-actions">
                    <button type="button" class="btn-mini" data-action="edit">Изменить</button>
                    <button type="button" class="btn-mini btn-mini-danger" data-action="delete">Удалить</button>
                </div>
            `;

            row.querySelector('[data-action="edit"]')?.addEventListener('click', () => {
                openEditModal({ type: 'player', title: 'Редактировать игрока', item: p });
            });

            row.querySelector('[data-action="delete"]')?.addEventListener('click', async () => {
                if (!confirm(`Удалить игрока «${name}»?`)) return;
                try {
                    await apiFetch(`/api/signups/players/${encodeURIComponent(id)}`, { method: 'DELETE' });
                    showStatus('✅ Игрок удалён', false);
                    await loadPlayers(currentChatId);
                } catch (err) {
                    showStatus('Ошибка удаления игрока: ' + formatError(err), true);
                }
            });

            listEl.appendChild(row);
        });
    } catch (err) {
        listEl.innerHTML = `<div class="empty-placeholder is-error">Не удалось загрузить игроков: ${escapeHtml(formatError(err))}</div>`;
    }
}

async function handleAddPlayer() {
    const nameEl = document.getElementById('playerNameInput');
    const genderEl = document.getElementById('playerGenderInput');
    const unameEl = document.getElementById('playerUsernameInput');
    const btnEl = document.getElementById('btnAddPlayer');

    const name = (nameEl?.value || '').trim();
    if (!name) {
        showStatus('Введите имя игрока', true);
        nameEl?.focus();
        return;
    }

    const gender = genderEl?.value || 'male';
    const telegram_username = (unameEl?.value || '').trim().replace(/^@/, '') || null;

    if (btnEl) btnEl.disabled = true;
    try {
        await apiFetch('/api/signups/players', {
            method: 'POST',
            body: JSON.stringify({
                name,
                gender,
                telegram_username,
                chat_id: currentChatId ? Number(currentChatId) : null,
            }),
        });
        if (nameEl) nameEl.value = '';
        if (unameEl) unameEl.value = '';
        showStatus('✅ Игрок добавлен', false);
        await loadPlayers(currentChatId);
    } catch (err) {
        showStatus('Ошибка добавления игрока: ' + formatError(err), true);
    } finally {
        if (btnEl) btnEl.disabled = false;
    }
}

async function handleEditModalSubmit(e) {
    e.preventDefault();
    if (!editContext) return;
    const saveBtn = document.getElementById('editModalSaveBtn');
    if (saveBtn) saveBtn.disabled = true;

    try {
        if (editContext.type === 'venue') {
            const name = (document.getElementById('editVenueName')?.value || '').trim();
            const address = (document.getElementById('editVenueAddress')?.value || '').trim() || null;
            if (!name) {
                showStatus('Название площадки обязательно', true);
                return;
            }
            await apiFetch(`/api/venues/${encodeURIComponent(editContext.item.id)}`, {
                method: 'PATCH',
                body: JSON.stringify({ name, address }),
            });
            closeEditModal();
            showStatus('✅ Площадка обновлена', false);
            await loadVenues();
        } else if (editContext.type === 'player') {
            const name = (document.getElementById('editPlayerName')?.value || '').trim();
            const gender = document.getElementById('editPlayerGender')?.value || 'male';
            const rawUname = (document.getElementById('editPlayerUsername')?.value || '').trim().replace(/^@/, '');
            const telegram_username = rawUname || null;
            if (!name) {
                showStatus('Имя игрока обязательно', true);
                return;
            }
            await apiFetch(`/api/signups/players/${encodeURIComponent(editContext.item.id)}`, {
                method: 'PATCH',
                body: JSON.stringify({
                    name,
                    gender,
                    telegram_username,
                    chat_id: editContext.item.chat_id ?? (currentChatId ? Number(currentChatId) : null),
                    telegram_id: editContext.item.telegram_id ?? null,
                }),
            });
            closeEditModal();
            showStatus('✅ Игрок обновлён', false);
            await loadPlayers(currentChatId);
        }
    } catch (err) {
        showStatus('Ошибка сохранения: ' + formatError(err), true);
    } finally {
        if (saveBtn) saveBtn.disabled = false;
    }
}

async function refreshGroupDependentLists() {
    await Promise.all([
        loadGroupDepositSection(currentChatId),
        loadClosedDays(currentChatId),
        loadGroupActivityCatalogSection(currentChatId),
        loadPlayers(currentChatId),
        loadVenues(),
    ]);
}

export async function initSettings() {
    if (isInitialized) return;
    isInitialized = true;

    try {
        tg?.ready?.();
        tg?.expand?.();

        const params = new URLSearchParams(window.location.search);
        const startParam = typeof getStartParam === 'function' ? getStartParam() : '';
        const hasStartapp = Boolean(
            (startParam && startParam.startsWith('game_')) ||
            params.has('startapp') ||
            params.has('tgWebAppStartParam')
        );

        const backBtn = document.getElementById('settingsBackBtn');
        if (backBtn) {
            if (!hasStartapp) {
                backBtn.style.display = 'inline-block';
                const gameIdForMenu = params.get('game_id') || params.get('gameId');
                backBtn.href = gameIdForMenu
                    ? `menu.html?game_id=${encodeURIComponent(gameIdForMenu)}`
                    : 'menu.html';
            } else {
                backBtn.style.display = 'none';
            }
        }

        document.getElementById('btnAddVenue')?.addEventListener('click', handleAddVenue);
        document.getElementById('btnAddPlayer')?.addEventListener('click', handleAddPlayer);
        document.getElementById('closedDaySelect')?.addEventListener('change', renderClosedDayMeta);
        document.getElementById('btnUnlockClosedDay')?.addEventListener('click', handleUnlockClosedDay);
        document.getElementById('btnOpenClosedDayMatch')?.addEventListener('click', handleOpenClosedDayMatch);
        document.getElementById('btnFinishClosedDay')?.addEventListener('click', handleFinishClosedDay);
        document.getElementById('editModalCancelBtn')?.addEventListener('click', closeEditModal);
        document.getElementById('editModalForm')?.addEventListener('submit', handleEditModalSubmit);

        const sel = document.getElementById('groupSelect');
        const groups = await fetchAdminGroups();
        const savedGroupId = localStorage.getItem(GROUP_STORAGE_KEY) || sessionStorage.getItem(GROUP_STORAGE_KEY) || '';

        if (!Array.isArray(groups) || groups.length === 0) {
            if (sel) sel.innerHTML = '<option value="">Нет доступных групп</option>';
            await loadVenues();
            return;
        }

        if (sel) {
            sel.innerHTML = '<option value="">-- Выберите группу --</option>' + groups.map((g) => {
                const id = g.chat_id ?? g.group_id ?? g.id;
                const title = g.title || g.group_title || g.name || `Группа #${id}`;
                const selected = String(id) === String(savedGroupId) ? 'selected' : '';
                return `<option value="${escapeHtml(id)}" ${selected}>${escapeHtml(title)}</option>`;
            }).join('');
        }

        if (savedGroupId) {
            currentChatId = savedGroupId;
        }

        await refreshGroupDependentLists();

        sel?.addEventListener('change', async (e) => {
            const val = e.target.value;
            currentChatId = val || null;
            if (val) {
                localStorage.setItem(GROUP_STORAGE_KEY, val);
                sessionStorage.setItem(GROUP_STORAGE_KEY, val);
                showStatus('✅ Группа сохранена', false);
            } else {
                localStorage.removeItem(GROUP_STORAGE_KEY);
                sessionStorage.removeItem(GROUP_STORAGE_KEY);
            }
            await refreshGroupDependentLists();
        });
    } catch (err) {
        console.error(err);
        showStatus('Ошибка загрузки настроек: ' + formatError(err), true);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSettings);
} else {
    initSettings();
}