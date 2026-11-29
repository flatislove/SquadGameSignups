import { apiFetch } from '../core/api.js';
import { getStartParam, tg } from '../core/tg.js';
import { escapeHtml } from '../core/ui.js';

const STATUS_TIMEOUT_MS = 3000;
const GROUP_STORAGE_KEY = 'squad_selected_group_id';

let currentChatId = null;
let actionsCache = [];
let venuesCache = [];
let playersCache = [];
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

function openEditModal(ctx) {
    editContext = ctx;
    const modal = document.getElementById('editModal');
    const titleEl = document.getElementById('editModalTitle');
    const fieldsEl = document.getElementById('editModalFields');
    if (!modal || !titleEl || !fieldsEl) return;

    titleEl.textContent = ctx.title;

    if (ctx.type === 'action') {
        const currentPoints = ctx.item.points ?? ctx.item.weight ?? 1;
        fieldsEl.innerHTML = `
            <div class="modal-field">
                <label for="editActionTitle">Название</label>
                <input id="editActionTitle" class="field-input" type="text" value="${escapeHtml(ctx.item.title || ctx.item.name || '')}" required>
            </div>
            <div class="modal-field">
                <label for="editActionWeight">Вес</label>
                <input id="editActionWeight" class="field-input" type="number" step="0.5" value="${escapeHtml(currentPoints)}">
            </div>
        `;
    } else if (ctx.type === 'venue') {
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

async function requestActionEndpoint(id, options) {
    const encodedId = encodeURIComponent(id);
    try {
        return await apiFetch(`/api/match/community-actions/${encodedId}`, options);
    } catch (_) {
        return await apiFetch(`/api/match/actions/${encodedId}`, options);
    }
}

async function patchAction(id, payload) {
    return requestActionEndpoint(id, {
        method: 'PATCH',
        body: JSON.stringify(payload),
    });
}

async function deleteAction(id) {
    return requestActionEndpoint(id, { method: 'DELETE' });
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

async function loadGroupActions(chatId) {
    const listEl = document.getElementById('communityActionsList');
    if (!listEl) return;

    if (!chatId) {
        actionsCache = [];
        listEl.innerHTML = '<div class="empty-placeholder">Выберите группу, чтобы просмотреть или добавить активности</div>';
        return;
    }

    listEl.innerHTML = '<div class="empty-placeholder">Загрузка активностей...</div>';

    try {
        const res = await apiFetch(`/api/match/actions?chat_id=${encodeURIComponent(chatId)}`);
        const actions = Array.isArray(res?.actions) ? res.actions : (Array.isArray(res) ? res : []);
        actionsCache = actions;

        if (actions.length === 0) {
            listEl.innerHTML = '<div class="empty-placeholder">Активностей пока нет</div>';
            return;
        }

        listEl.innerHTML = '';
        actions.forEach((act) => {
            const id = act.id;
            const title = act.title || act.name || act.action_type || 'Действие';
            const weight = act.points ?? act.weight ?? 1;

            const row = document.createElement('div');
            row.className = 'entity-row';
            row.innerHTML = `
                <div class="entity-main">
                    <span class="entity-title">${escapeHtml(title)}</span>
                    <span class="entity-sub">Вес: ${escapeHtml(weight)}</span>
                </div>
                <div class="entity-actions">
                    <button type="button" class="btn-mini" data-action="edit">Изменить</button>
                    <button type="button" class="btn-mini btn-mini-danger" data-action="delete">Удалить</button>
                </div>
            `;

            row.querySelector('[data-action="edit"]')?.addEventListener('click', () => {
                openEditModal({ type: 'action', title: 'Редактировать активность', item: act });
            });

            row.querySelector('[data-action="delete"]')?.addEventListener('click', async () => {
                if (!confirm(`Удалить активность «${title}»?`)) return;
                try {
                    await deleteAction(id);
                    showStatus('✅ Активность удалена', false);
                    await loadGroupActions(currentChatId);
                } catch (err) {
                    showStatus('Ошибка удаления активности: ' + formatError(err), true);
                }
            });

            listEl.appendChild(row);
        });
    } catch (err) {
        listEl.innerHTML = `<div class="empty-placeholder is-error">Не удалось загрузить активности: ${escapeHtml(formatError(err))}</div>`;
    }
}

async function handleAddAction() {
    const titleEl = document.getElementById('actionTitleInput');
    const weightEl = document.getElementById('actionWeightInput');
    const btnEl = document.getElementById('btnAddAction');

    if (!currentChatId) {
        showStatus('Сначала выберите группу', true);
        return;
    }

    const title = (titleEl?.value || '').trim();
    if (!title) {
        showStatus('Введите название активности', true);
        titleEl?.focus();
        return;
    }

    const parsedWeight = parseFloat(weightEl?.value ?? '1');
    const points = Number.isNaN(parsedWeight) ? 1 : parsedWeight;

    if (btnEl) btnEl.disabled = true;
    try {
        await apiFetch('/api/match/community-actions', {
            method: 'POST',
            body: JSON.stringify({
                chat_id: Number(currentChatId),
                title,
                points,
            }),
        });

        if (titleEl) titleEl.value = '';
        if (weightEl) weightEl.value = '1';
        showStatus('✅ Активность добавлена', false);
        await loadGroupActions(currentChatId);
    } catch (err) {
        showStatus('Ошибка добавления активности: ' + formatError(err), true);
    } finally {
        if (btnEl) btnEl.disabled = false;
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
        if (editContext.type === 'action') {
            const title = (document.getElementById('editActionTitle')?.value || '').trim();
            const parsedW = parseFloat(document.getElementById('editActionWeight')?.value ?? '1');
            const points = Number.isNaN(parsedW) ? 1 : parsedW;
            if (!title) {
                showStatus('Название не может быть пустым', true);
                return;
            }
            await patchAction(editContext.item.id, { title, points });
            closeEditModal();
            showStatus('✅ Активность обновлена', false);
            await loadGroupActions(currentChatId);
        } else if (editContext.type === 'venue') {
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
        loadGroupActions(currentChatId),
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

        document.getElementById('btnAddAction')?.addEventListener('click', handleAddAction);
        document.getElementById('btnAddVenue')?.addEventListener('click', handleAddVenue);
        document.getElementById('btnAddPlayer')?.addEventListener('click', handleAddPlayer);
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