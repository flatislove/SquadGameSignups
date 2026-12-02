import { apiFetch } from '../core/api.js';
import { getStartParam, tg } from '../core/telegram.js';
import { escapeHtml } from '../core/ui.js';
import { initGroupActivityCatalog } from '../features/lineup-balance/day-activities.js';
import { CONFIG } from '../core/config.js';
import {
    bindMenuNavigation,
    ensureDepositMenuButton,
    ensureScoreboardMenuButton,
} from './settings-nav.js';
import {
    clearCloseDayFeedback,
    initClosedDaysModule,
    loadClosedDays,
} from './settings-closed-days.js';
import {
    initDepositModule,
    loadGroupDepositSection,
} from './settings-deposit.js';

const STATUS_TIMEOUT_MS = 3000;
const GROUP_STORAGE_KEY = CONFIG.STORAGE_KEYS.GROUP_ID;

let currentChatId = null;
let venuesCache = [];
let playersCache = [];
let scoreboardsCache = [];
let editContext = null;
let isInitialized = false;

function resolvePlayerKey(player) {
    if (!player || typeof player !== 'object') return '';
    for (const field of ['identity_key', 'id', 'player_id', 'telegram_id', 'user_id']) {
        const val = player[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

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

function applyScoreboardUiState(enabled) {
    const toggleEl = document.getElementById('useScoreboardToggle');
    const bodyEl = document.getElementById('scoreboardControlsBody');
    if (toggleEl) toggleEl.checked = Boolean(enabled);
    if (bodyEl) {
        bodyEl.style.opacity = enabled ? '1' : '0.55';
        bodyEl.querySelectorAll('select, input, button').forEach((ctrl) => {
            ctrl.disabled = !enabled;
        });
    }
}

async function loadGroupGamesForScoreboard(chatId) {
    const gameSelect = document.getElementById('scoreboardGameSelect');
    if (!gameSelect) return;

    if (!chatId) {
        gameSelect.innerHTML = '<option value="">Выберите группу</option>';
        return;
    }

    try {
        const res = await apiFetch('/api/signups/my-games');
        const rawGames = Array.isArray(res) ? res : (Array.isArray(res?.games) ? res.games : []);
        const filtered = rawGames
            .map((item) => item?.game || item)
            .filter((g) => {
                if (!g) return false;
                const gChat = g.chat_id ?? g.group_id;
                if (gChat != null && String(gChat) !== String(chatId)) return false;
                const st = String(g.status || '').toLowerCase();
                return st !== 'closed' && st !== 'cancelled';
            });

        if (filtered.length === 0) {
            gameSelect.innerHTML = '<option value="">Нет активных игр для привязки</option>';
            return;
        }

        gameSelect.innerHTML = filtered.map((g) => {
            const id = g.id || g.game_id;
            const dateStr = g.date || '';
            const timeStr = g.start_time || g.time_start || '';
            const groupLabel = g.chat_title || g.group_title || '';
            const venue = g.venue_name || g.venue?.name || g.title || `Игра #${id}`;
            const scoreLabel = g.current_score ? `счёт ${g.current_score}` : '';
            const label = [dateStr, timeStr, groupLabel, venue, scoreLabel].filter(Boolean).join(' · ');
            return `<option value="${escapeHtml(id)}">${escapeHtml(label)}</option>`;
        }).join('');
    } catch (_) {
        gameSelect.innerHTML = '<option value="">Не удалось загрузить игры</option>';
    }
}

async function loadScoreboardSection(chatId) {
    const toggleEl = document.getElementById('useScoreboardToggle');
    const listEl = document.getElementById('scoreboardDevicesList');
    const deviceSelect = document.getElementById('scoreboardDeviceSelect');

    if (!chatId) {
        applyScoreboardUiState(false);
        if (toggleEl) toggleEl.disabled = true;
        if (deviceSelect) deviceSelect.innerHTML = '<option value="">Выберите группу</option>';
        if (listEl) listEl.innerHTML = '<div class="settings-placeholder">Выберите группу для настройки табло</div>';
        return;
    }

    if (toggleEl) toggleEl.disabled = false;

    let enabled = false;
    try {
        const groupSettings = await apiFetch(`/api/groups/${encodeURIComponent(chatId)}/settings`);
        enabled = Boolean(groupSettings?.use_scoreboard ?? groupSettings?.settings?.use_scoreboard);
    } catch (_) {
        enabled = false;
    }

    applyScoreboardUiState(enabled);
    await loadGroupGamesForScoreboard(chatId);

    if (listEl) listEl.innerHTML = '<div class="empty-placeholder">Загрузка списка табло...</div>';
    try {
        const res = await apiFetch('/api/scoreboard/devices');
        const devices = Array.isArray(res?.scoreboards) ? res.scoreboards : (Array.isArray(res) ? res : []);
        scoreboardsCache = devices;

        if (deviceSelect) {
            if (devices.length === 0) {
                deviceSelect.innerHTML = '<option value="">Зарегистрированных табло нет</option>';
            } else {
                const prevVal = deviceSelect.value;
                deviceSelect.innerHTML = devices.map((d) => {
                    const statusBadge = d.online ? 'онлайн' : 'офлайн';
                    const boundLabel = d.active_game_id ? `игра ${d.active_game_id}` : 'свободно';
                    return `<option value="${escapeHtml(d.id)}" ${String(d.id) === String(prevVal) ? 'selected' : ''}>${escapeHtml(d.name || d.id)} (${statusBadge}, ${escapeHtml(boundLabel)})</option>`;
                }).join('');
            }
        }

        if (!listEl) return;
        if (devices.length === 0) {
            listEl.innerHTML = '<div class="empty-placeholder">Устройства табло ещё не зарегистрированы</div>';
        } else {
            listEl.innerHTML = '';
            devices.forEach((d) => {
                const row = document.createElement('div');
                row.className = 'entity-row';
                const statusText = d.online ? '🟢 Онлайн' : '⚪ Офлайн';
                const boundText = d.active_game_id
                    ? `Привязано к игре: ${d.active_game_id}`
                    : 'Не привязано к игре';
                row.innerHTML = `
                    <div class="entity-main">
                        <span class="entity-title">${escapeHtml(d.name || d.id)}</span>
                        <span class="entity-sub">${escapeHtml(statusText)} · ${escapeHtml(boundText)}</span>
                    </div>
                `;
                listEl.appendChild(row);
            });
        }
    } catch (err) {
        if (listEl) {
            listEl.innerHTML = `<div class="empty-placeholder is-error">Не удалось загрузить табло: ${escapeHtml(formatError(err))}</div>`;
        }
    }

    applyScoreboardUiState(enabled);
}

async function handleToggleUseScoreboard(e) {
    if (!currentChatId) return;
    const nextValue = Boolean(e.target.checked);
    try {
        await apiFetch(`/api/groups/${encodeURIComponent(currentChatId)}/settings`, {
            method: 'PATCH',
            body: JSON.stringify({ use_scoreboard: nextValue }),
        });
        applyScoreboardUiState(nextValue);
        showStatus(nextValue ? '✅ Использование табло включено' : '✅ Использование табло отключено', false);
    } catch (err) {
        e.target.checked = !nextValue;
        applyScoreboardUiState(!nextValue);
        showStatus('Ошибка сохранения настройки табло: ' + formatError(err), true);
    }
}

async function handleBindScoreboard() {
    const sbId = document.getElementById('scoreboardDeviceSelect')?.value;
    const gameId = document.getElementById('scoreboardGameSelect')?.value;
    const passInput = document.getElementById('scoreboardPasswordInput');
    const password = (passInput?.value || '').trim();
    const btn = document.getElementById('btnBindScoreboard');

    if (!sbId) {
        showStatus('Выберите табло', true);
        return;
    }
    if (!gameId) {
        showStatus('Выберите игру для привязки', true);
        return;
    }
    if (!password) {
        showStatus('Введите пароль табло', true);
        passInput?.focus();
        return;
    }

    if (btn) btn.disabled = true;
    try {
        await apiFetch('/api/scoreboard/bind', {
            method: 'POST',
            body: JSON.stringify({
                scoreboard_id: sbId,
                game_id: gameId,
                password,
            }),
        });
        if (passInput) passInput.value = '';
        showStatus('✅ Табло привязано к игре', false);
        await loadScoreboardSection(currentChatId);
    } catch (err) {
        showStatus('Ошибка привязки табло: ' + formatError(err), true);
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function handleUnbindScoreboard() {
    const sbId = document.getElementById('scoreboardDeviceSelect')?.value;
    const gameId = document.getElementById('scoreboardGameSelect')?.value || null;
    const btn = document.getElementById('btnUnbindScoreboard');

    if (!sbId) {
        showStatus('Выберите табло', true);
        return;
    }

    if (btn) btn.disabled = true;
    try {
        await apiFetch('/api/scoreboard/unbind', {
            method: 'POST',
            body: JSON.stringify({
                scoreboard_id: sbId,
                game_id: gameId,
            }),
        });
        showStatus('✅ Табло отвязано от игры', false);
        await loadScoreboardSection(currentChatId);
    } catch (err) {
        showStatus('Ошибка отвязки табло: ' + formatError(err), true);
    } finally {
        if (btn) btn.disabled = false;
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
            const id = resolvePlayerKey(p);
            const name = p.name || (p.telegram_id ? `Игрок #${p.telegram_id}` : 'Игрок');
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
                openEditModal({ type: 'player', title: 'Редактировать игрока', item: { ...p, id } });
            });

            row.querySelector('[data-action="delete"]')?.addEventListener('click', async () => {
                if (!id) {
                    showStatus('Не удалось определить ключ игрока', true);
                    return;
                }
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
            const resolvedChatId = editContext.item.chat_id ?? (currentChatId ? Number(currentChatId) : null);
            await apiFetch(`/api/venues/${encodeURIComponent(editContext.item.id)}`, {
                method: 'PATCH',
                body: JSON.stringify({
                    name,
                    address,
                    ...(resolvedChatId != null ? { chat_id: resolvedChatId } : {}),
                }),
            });
            closeEditModal();
            showStatus('✅ Площадка обновлена', false);
            await loadVenues();
        } else if (editContext.type === 'player') {
            const name = (document.getElementById('editPlayerName')?.value || '').trim();
            const gender = document.getElementById('editPlayerGender')?.value || 'male';
            const rawUname = (document.getElementById('editPlayerUsername')?.value || '').trim().replace(/^@/, '');
            const telegram_username = rawUname || null;
            const playerKey = resolvePlayerKey(editContext.item);
            if (!name) {
                showStatus('Имя игрока обязательно', true);
                return;
            }
            if (!playerKey) {
                showStatus('Не удалось определить ключ игрока', true);
                return;
            }
            await apiFetch(`/api/signups/players/${encodeURIComponent(playerKey)}`, {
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
    clearCloseDayFeedback();
    await Promise.all([
        loadGroupDepositSection(currentChatId),
        loadClosedDays(currentChatId),
        loadGroupActivityCatalogSection(currentChatId),
        loadScoreboardSection(currentChatId),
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

        ensureDepositMenuButton();
        ensureScoreboardMenuButton();
        bindMenuNavigation(async (sectionName) => {
            if (sectionName === 'scoreboard') {
                await loadScoreboardSection(currentChatId);
            }
        });
        initClosedDaysModule({
            getChatId: () => currentChatId,
            showStatus,
            formatError,
        });
        initDepositModule({
            getChatId: () => currentChatId,
            onTopupSuccess: async (chatId) => {
                await Promise.all([
                    loadPlayers(chatId),
                    loadGroupDepositSection(chatId),
                ]);
            },
        });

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

        document.getElementById('useScoreboardToggle')?.addEventListener('change', handleToggleUseScoreboard);
        document.getElementById('btnBindScoreboard')?.addEventListener('click', handleBindScoreboard);
        document.getElementById('btnUnbindScoreboard')?.addEventListener('click', handleUnbindScoreboard);
        document.getElementById('btnAddVenue')?.addEventListener('click', handleAddVenue);
        document.getElementById('btnAddPlayer')?.addEventListener('click', handleAddPlayer);
        document.getElementById('editModalCancelBtn')?.addEventListener('click', closeEditModal);
        document.getElementById('editModalForm')?.addEventListener('submit', handleEditModalSubmit);

        const sel = document.getElementById('groupSelect');
        const groups = await fetchAdminGroups();
        const savedGroupId = localStorage.getItem(GROUP_STORAGE_KEY) || sessionStorage.getItem(GROUP_STORAGE_KEY) || '';

        if (!Array.isArray(groups) || groups.length === 0) {
            if (sel) sel.innerHTML = '<option value="">Нет доступных групп</option>';
            await loadGroupDepositSection(null);
            await loadScoreboardSection(null);
            await loadVenues();
            return;
        }

        let matchedSaved = false;
        if (sel) {
            sel.innerHTML = '<option value="">-- Выберите группу --</option>' + groups.map((g) => {
                const id = g.chat_id ?? g.group_id ?? g.id;
                const title = g.title || g.group_title || g.name || `Группа #${id}`;
                const selected = savedGroupId && String(id) === String(savedGroupId);
                if (selected) matchedSaved = true;
                return `<option value="${escapeHtml(id)}" ${selected ? 'selected' : ''}>${escapeHtml(title)}</option>`;
            }).join('');
        }

        if (savedGroupId && matchedSaved) {
            currentChatId = savedGroupId;
        } else if (sel && sel.value) {
            currentChatId = sel.value;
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