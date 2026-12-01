import { tg } from '../core/tg.js';
import { apiFetch } from '../core/api.js';
import { CONFIG } from '../core/config.js';

const DEFAULT_PLAYER_LIMIT = CONFIG.DEFAULT_PLAYER_LIMIT;

let allGames = [];
let groupsMap = new Map();
let editingGame = null;
let editingMode = null; // 'active_reminders' | 'scheduled_full'
let activeChatFilter = null;

function localDateTimeToUtcIso(dateStr, timeStr) {
    const cleanDate = (dateStr || '').trim();
    const cleanTime = (timeStr || '').trim();
    if (!cleanDate || !cleanTime) return '';

    const [y, m, d] = cleanDate.split('-').map(Number);
    const [hh, mm, ss = 0] = cleanTime.split(':').map(Number);
    if (![y, m, d, hh, mm, ss].every(Number.isFinite)) return '';

    const dt = new Date(y, m - 1, d, hh, mm, ss, 0);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toISOString();
}

function utcDateTimeToLocal(utcDateStr, utcTimeStr) {
    const cleanDate = (utcDateStr || '').trim().slice(0, 10);
    const cleanTime = (utcTimeStr || '').trim().slice(0, 5);
    if (!cleanDate || !cleanTime) return { date: '', time: '' };

    const [y, m, d] = cleanDate.split('-').map(Number);
    const [hh, mm] = cleanTime.split(':').map(Number);
    if (![y, m, d, hh, mm].every(Number.isFinite)) {
        return { date: cleanDate, time: cleanTime };
    }

    const dt = new Date(Date.UTC(y, m - 1, d, hh, mm, 0));
    if (Number.isNaN(dt.getTime())) return { date: cleanDate, time: cleanTime };

    const localY = dt.getFullYear();
    const localM = String(dt.getMonth() + 1).padStart(2, '0');
    const localD = String(dt.getDate()).padStart(2, '0');
    const localH = String(dt.getHours()).padStart(2, '0');
    const localMin = String(dt.getMinutes()).padStart(2, '0');

    return {
        date: `${localY}-${localM}-${localD}`,
        time: `${localH}:${localMin}`,
    };
}

function parseGameStartDateTime(game) {
    const dateStr = String(game.date || '').trim().slice(0, 10);
    const timeStr = String(game.start_time || game.time || '00:00').trim().slice(0, 5);
    if (!dateStr) return null;

    const [y, m, d] = dateStr.split('-').map(Number);
    const [hh, mm] = timeStr.split(':').map(Number);
    if (![y, m, d, hh, mm].every(Number.isFinite)) return null;

    return new Date(y, m - 1, d, hh, mm, 0, 0);
}

function isGameStarted(game, now = new Date()) {
    const startDt = parseGameStartDateTime(game);
    if (!startDt) return false;
    return startDt.getTime() <= now.getTime();
}

function isReminderAlreadySent(game, utcDateStr, utcTimeStr) {
    const sentList = Array.isArray(game.published_messages) ? game.published_messages : [];
    const key = `reminder_${utcDateStr}_${utcTimeStr}`;
    if (sentList.includes(key)) return true;

    const local = utcDateTimeToLocal(utcDateStr, utcTimeStr);
    const utcIso = localDateTimeToUtcIso(local.date, local.time);
    if (!utcIso) return false;
    return new Date(utcIso).getTime() <= Date.now();
}

async function loadGroupsMap() {
    try {
        let data;
        try {
            data = await apiFetch('/api/groups/admin-chats');
        } catch {
            data = await apiFetch('/api/me/context');
        }

        const groups = Array.isArray(data)
            ? data
            : (data?.groups ?? data?.admin_groups ?? data?.chats ?? []);

        groupsMap.clear();
        for (const g of groups) {
            const cid = g?.chat_id ?? g?.group_id ?? g?.id;
            if (cid !== undefined && cid !== null) {
                groupsMap.set(String(cid), String(g?.title || g?.name || `Группа ${cid}`));
            }
        }
    } catch (err) {
        console.warn('[announcements-manage] Failed to load groups:', err);
    }
}

function renderReminderRow(container, dateVal = '', timeVal = '', disabled = false) {
    const row = document.createElement('div');
    row.className = 'reminder-row';

    const dateInput = document.createElement('input');
    dateInput.type = 'date';
    dateInput.className = 'field-control reminder-date';
    dateInput.value = dateVal;
    dateInput.disabled = disabled;

    const timeInput = document.createElement('input');
    timeInput.type = 'time';
    timeInput.className = 'field-control reminder-time';
    timeInput.value = timeVal;
    timeInput.disabled = disabled;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn-secondary btn-sm reminder-remove-btn';
    removeBtn.textContent = '❌';
    removeBtn.disabled = disabled;
    removeBtn.addEventListener('click', () => row.remove());

    row.appendChild(dateInput);
    row.appendChild(timeInput);
    row.appendChild(removeBtn);
    container.appendChild(row);
}

function openEditModal(game, mode) {
    editingGame = game;
    editingMode = mode;

    const modal = document.getElementById('editAnnouncementModal');
    const titleEl = document.getElementById('editModalTitle');
    const fullFieldsEl = document.getElementById('fullGameFieldsGroup');
    const sentInfoEl = document.getElementById('sentRemindersInfo');
    const remindersListEl = document.getElementById('editRemindersList');
    if (!modal || !titleEl || !fullFieldsEl || !sentInfoEl || !remindersListEl) return;

    const isScheduledFull = mode === 'scheduled_full';
    titleEl.textContent = isScheduledFull
        ? 'Редактирование запланированного анонса'
        : 'Напоминания актуального анонса';
    fullFieldsEl.style.display = isScheduledFull ? 'block' : 'none';

    if (isScheduledFull) {
        document.getElementById('editGameDate').value = String(game.date || '').slice(0, 10);
        document.getElementById('editStartTime').value = String(game.start_time || game.time || '').slice(0, 5);
        document.getElementById('editEndTime').value = String(game.end_time || '').slice(0, 5);

        const pubRaw = String(game.publish_at || game.scheduled_at || game.publish_time || '').trim();
        if (pubRaw && pubRaw !== 'now') {
            const dt = new Date(pubRaw);
            if (!Number.isNaN(dt.getTime())) {
                const py = dt.getFullYear();
                const pm = String(dt.getMonth() + 1).padStart(2, '0');
                const pd = String(dt.getDate()).padStart(2, '0');
                const ph = String(dt.getHours()).padStart(2, '0');
                const pmin = String(dt.getMinutes()).padStart(2, '0');
                document.getElementById('editPublishDate').value = `${py}-${pm}-${pd}`;
                document.getElementById('editPublishTime').value = `${ph}:${pmin}`;
            }
        } else {
            document.getElementById('editPublishDate').value = '';
            document.getElementById('editPublishTime').value = '';
        }

        document.getElementById('editPrice').value = game.price ?? game.cost ?? 0;
        document.getElementById('editPlayerLimit').value = game.player_limit ?? game.max_players ?? DEFAULT_PLAYER_LIMIT;
        document.getElementById('editOrganizerName').value = game.organizer_name || game.name || '';
        document.getElementById('editPaymentDetails').value = game.payment_details || game.org_payment || '';
    }

    remindersListEl.innerHTML = '';
    const rawReminders = Array.isArray(game.payment_reminders) ? game.payment_reminders : [];
    const sentTexts = [];

    for (const r of rawReminders) {
        const utcDate = typeof r === 'object' ? String(r?.date || '').slice(0, 10) : String(game.date || '').slice(0, 10);
        const utcTime = typeof r === 'object' ? String(r?.time || '').slice(0, 5) : String(r || '').slice(0, 5);
        if (!utcTime) continue;

        const local = utcDateTimeToLocal(utcDate, utcTime);
        if (!isScheduledFull && isReminderAlreadySent(game, utcDate, utcTime)) {
            sentTexts.push(`${local.date} ${local.time}`);
            continue;
        }
        renderReminderRow(remindersListEl, local.date, local.time, false);
    }

    sentInfoEl.textContent = sentTexts.length > 0
        ? `Уже отправлено (не редактируется): ${sentTexts.join(', ')}`
        : '';

    modal.classList.add('is-open');
}

function closeEditModal() {
    const modal = document.getElementById('editAnnouncementModal');
    if (modal) modal.classList.remove('is-open');
    editingGame = null;
    editingMode = null;
}

function collectRemindersFromModal() {
    const container = document.getElementById('editRemindersList');
    if (!container) return [];

    const fallbackDate = String(editingGame?.date || '').slice(0, 10);
    const seen = new Set();
    const result = [];

    for (const row of container.querySelectorAll('.reminder-row')) {
        const dVal = (row.querySelector('.reminder-date')?.value || '').trim() || fallbackDate;
        const tVal = (row.querySelector('.reminder-time')?.value || '').trim();
        if (!tVal) continue;

        const utcIso = localDateTimeToUtcIso(dVal, tVal);
        if (!utcIso) continue;

        const utcDate = utcIso.slice(0, 10);
        const utcTime = utcIso.slice(11, 16);
        const key = `${utcDate}_${utcTime}`;
        if (seen.has(key)) continue;
        seen.add(key);

        result.push({ date: utcDate, time: utcTime });
    }

    return result.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}

async function handleSaveEdit(e) {
    e.preventDefault();
    if (!editingGame || !editingMode) return;

    const gameId = editingGame.id;
    const editableReminders = collectRemindersFromModal();

    try {
        if (editingMode === 'active_reminders') {
            const existingRaw = Array.isArray(editingGame.payment_reminders)
                ? editingGame.payment_reminders
                : [];
            const preservedSent = [];

            for (const r of existingRaw) {
                const utcDate = typeof r === 'object' ? String(r?.date || '').slice(0, 10) : String(editingGame.date || '').slice(0, 10);
                const utcTime = typeof r === 'object' ? String(r?.time || '').slice(0, 5) : String(r || '').slice(0, 5);
                if (utcTime && isReminderAlreadySent(editingGame, utcDate, utcTime)) {
                    preservedSent.push({ date: utcDate, time: utcTime });
                }
            }

            const mergedMap = new Map();
            for (const item of [...preservedSent, ...editableReminders]) {
                mergedMap.set(`${item.date}_${item.time}`, item);
            }

            await apiFetch(`/api/games/${encodeURIComponent(gameId)}/reminders`, {
                method: 'PATCH',
                body: JSON.stringify({
                    payment_reminders: Array.from(mergedMap.values()),
                }),
            });
        } else {
            const pubDate = (document.getElementById('editPublishDate')?.value || '').trim();
            const pubTime = (document.getElementById('editPublishTime')?.value || '').trim();
            const publishUtcIso = pubDate && pubTime ? localDateTimeToUtcIso(pubDate, pubTime) : '';

            const payload = {
                date: document.getElementById('editGameDate')?.value || editingGame.date,
                start_time: document.getElementById('editStartTime')?.value || editingGame.start_time,
                end_time: document.getElementById('editEndTime')?.value || editingGame.end_time,
                ...(publishUtcIso ? { publish_time: publishUtcIso } : {}),
                price: Number(document.getElementById('editPrice')?.value ?? editingGame.price ?? 0),
                player_limit: Number(document.getElementById('editPlayerLimit')?.value ?? editingGame.player_limit ?? DEFAULT_PLAYER_LIMIT),
                organizer_name: (document.getElementById('editOrganizerName')?.value || '').trim(),
                payment_details: (document.getElementById('editPaymentDetails')?.value || '').trim(),
                payment_reminders: editableReminders,
            };

            await apiFetch(`/api/games/${encodeURIComponent(gameId)}`, {
                method: 'PATCH',
                body: JSON.stringify(payload),
            });
        }

        closeEditModal();
        await reloadAnnouncementsManage(activeChatFilter);
    } catch (err) {
        console.error('[announcements-manage] Save error:', err);
        tg?.showAlert?.(`❌ Ошибка сохранения: ${err.message}`);
    }
}

async function handleDeleteScheduled(game) {
    const confirmDelete = () =>
        new Promise((resolve) => {
            if (tg?.showConfirm) {
                tg.showConfirm('Удалить запланированный анонс?', (ok) => resolve(Boolean(ok)));
            } else {
                resolve(window.confirm('Удалить запланированный анонс?'));
            }
        });

    const ok = await confirmDelete();
    if (!ok) return;

    try {
        await apiFetch(`/api/games/${encodeURIComponent(game.id)}`, {
            method: 'DELETE',
        });
        await reloadAnnouncementsManage(activeChatFilter);
    } catch (err) {
        console.error('[announcements-manage] Delete error:', err);
        tg?.showAlert?.(`❌ Ошибка удаления: ${err.message}`);
    }
}

function createAnnouncementCard(game, type) {
    const card = document.createElement('div');
    card.className = 'announcement-card';

    const groupName = groupsMap.get(String(game.chat_id)) || `Группа ${game.chat_id}`;
    const dateStr = String(game.date || '').slice(0, 10);
    const startStr = String(game.start_time || game.time || '').slice(0, 5);
    const endStr = String(game.end_time || '').slice(0, 5);

    const title = document.createElement('div');
    title.className = 'announcement-card-title';
    title.textContent = `${dateStr} • ${startStr}${endStr ? `–${endStr}` : ''}`;

    const meta = document.createElement('div');
    meta.className = 'announcement-card-meta';
    meta.textContent = `${groupName} · Лимит: ${game.player_limit ?? game.max_players ?? DEFAULT_PLAYER_LIMIT}`;

    const remindersBox = document.createElement('div');
    remindersBox.className = 'announcement-card-reminders';
    const rawRem = Array.isArray(game.payment_reminders) ? game.payment_reminders : [];
    if (rawRem.length === 0) {
        remindersBox.textContent = 'Напоминания: нет';
    } else {
        const formatted = rawRem.map((r) => {
            const uDate = typeof r === 'object' ? String(r?.date || '').slice(0, 10) : dateStr;
            const uTime = typeof r === 'object' ? String(r?.time || '').slice(0, 5) : String(r || '').slice(0, 5);
            const loc = utcDateTimeToLocal(uDate, uTime);
            const sentMark = isReminderAlreadySent(game, uDate, uTime) ? ' (отправлено)' : '';
            return `${loc.date} ${loc.time}${sentMark}`;
        });
        remindersBox.textContent = `Напоминания: ${formatted.join(', ')}`;
    }

    const actions = document.createElement('div');
    actions.className = 'announcement-card-actions';

    if (type === 'active') {
        const editRemBtn = document.createElement('button');
        editRemBtn.type = 'button';
        editRemBtn.className = 'btn-secondary btn-sm';
        editRemBtn.textContent = '⏰ Напоминания';
        editRemBtn.addEventListener('click', () => openEditModal(game, 'active_reminders'));
        actions.appendChild(editRemBtn);
    } else {
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn-secondary btn-sm';
        editBtn.textContent = '✏️ Изменить';
        editBtn.addEventListener('click', () => openEditModal(game, 'scheduled_full'));

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-secondary btn-sm';
        delBtn.textContent = '🗑 Удалить';
        delBtn.addEventListener('click', () => handleDeleteScheduled(game));

        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
    }

    card.appendChild(title);
    card.appendChild(meta);
    card.appendChild(remindersBox);
    card.appendChild(actions);
    return card;
}

function renderLists() {
    const activeContainer = document.getElementById('activeAnnouncementsList');
    const scheduledContainer = document.getElementById('scheduledAnnouncementsList');
    if (!activeContainer || !scheduledContainer) return;

    const now = new Date();
    const activeGames = allGames.filter((g) => {
        const st = String(g.status || '').toLowerCase();
        return (st === 'open' || st === 'live') && !isGameStarted(g, now);
    });
    const scheduledGames = allGames.filter((g) => {
        const st = String(g.status || '').toLowerCase();
        return st === 'scheduled';
    });

    activeContainer.innerHTML = '';
    if (activeGames.length === 0) {
        activeContainer.innerHTML = '<div class="manage-empty">Нет актуальных анонсов</div>';
    } else {
        for (const g of activeGames) {
            activeContainer.appendChild(createAnnouncementCard(g, 'active'));
        }
    }

    scheduledContainer.innerHTML = '';
    if (scheduledGames.length === 0) {
        scheduledContainer.innerHTML = '<div class="manage-empty">Нет запланированных анонсов</div>';
    } else {
        for (const g of scheduledGames) {
            scheduledContainer.appendChild(createAnnouncementCard(g, 'scheduled'));
        }
    }
}

export async function reloadAnnouncementsManage(chatId = null) {
    activeChatFilter = chatId ? String(chatId).trim() : null;
    const query = activeChatFilter
        ? `/api/games/manage?chat_id=${encodeURIComponent(activeChatFilter)}`
        : '/api/games/manage';

    try {
        const res = await apiFetch(query);
        allGames = Array.isArray(res?.games) ? res.games : [];
        renderLists();
    } catch (err) {
        console.warn('[announcements-manage] Failed to load games:', err);
    }
}

export async function initAnnouncementsManage() {
    const activeContainer = document.getElementById('activeAnnouncementsList');
    const scheduledContainer = document.getElementById('scheduledAnnouncementsList');
    if (!activeContainer && !scheduledContainer) return;

    const formEl = document.getElementById('editAnnouncementForm');
    const closeBtn = document.getElementById('closeEditModalBtn');
    const addRemBtn = document.getElementById('editAddReminderBtn');

    if (formEl && !formEl.dataset.initialized) {
        formEl.dataset.initialized = 'true';
        formEl.addEventListener('submit', handleSaveEdit);
    }
    if (closeBtn && !closeBtn.dataset.initialized) {
        closeBtn.dataset.initialized = 'true';
        closeBtn.addEventListener('click', closeEditModal);
    }
    if (addRemBtn && !addRemBtn.dataset.initialized) {
        addRemBtn.dataset.initialized = 'true';
        addRemBtn.addEventListener('click', () => {
            const listEl = document.getElementById('editRemindersList');
            const defaultDate = String(editingGame?.date || '').slice(0, 10);
            if (listEl) renderReminderRow(listEl, defaultDate, '', false);
        });
    }

    await loadGroupsMap();
    await reloadAnnouncementsManage(activeChatFilter);

    if (!window.__announcementsManageTickStarted) {
        window.__announcementsManageTickStarted = true;
        setInterval(renderLists, 30000);
    }
}