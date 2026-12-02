import { tg } from '../core/telegram.js';
import { apiFetch } from '../core/api.js';
import { CONFIG } from '../core/config.js';
import { reloadAnnouncementsManage } from './announcements-manage.js';

const DEFAULT_PLAYER_LIMIT = CONFIG.DEFAULT_PLAYER_LIMIT;
const DEFAULT_BOT_USERNAME = CONFIG.BOT_USERNAME;

let loadSeq = 0;

function getFieldValue(...ids) {
    for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.value !== undefined) {
            return el.value;
        }
    }
    return '';
}

function getLocalTodayDateString() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function localDateTimeToUtcIso(dateStr, timeStr) {
    const cleanDate = (dateStr || '').trim();
    const cleanTime = (timeStr || '').trim();
    if (!cleanDate || !cleanTime) return '';

    const dateParts = cleanDate.split('-').map(Number);
    const timeParts = cleanTime.split(':').map(Number);
    if (dateParts.length < 3 || timeParts.length < 2) return '';

    const [year, month, day] = dateParts;
    const [hours, minutes] = timeParts;
    const seconds = timeParts.length >= 3 ? timeParts[2] : 0;

    if (
        !Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day) ||
        !Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)
    ) {
        return '';
    }

    const localDt = new Date(year, month - 1, day, hours, minutes, seconds, 0);
    if (Number.isNaN(localDt.getTime())) return '';
    return localDt.toISOString();
}

function hasValidOptions(selectEl) {
    if (!selectEl) return false;
    return Array.from(selectEl.options).some(
        (opt) => opt.value !== '' && !Number.isNaN(Number(opt.value))
    );
}

function getGroupTitle(group) {
    if (!group || typeof group !== 'object') return '';
    for (const field of ['title', 'name', 'chat_title', 'group_title']) {
        const val = group[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

function getGroupChatId(group) {
    if (!group || typeof group !== 'object') return null;
    for (const field of ['chat_id', 'group_id', 'id']) {
        const val = group[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return val;
        }
    }
    return null;
}

function populateChatSelect(selectEl, groups, { preserveExistingOnEmpty = true } = {}) {
    if (!selectEl) return;

    const prevSelected = String(selectEl.value || '').trim();
    const list = Array.isArray(groups) ? groups : [];
    if (list.length === 0 && preserveExistingOnEmpty && hasValidOptions(selectEl)) {
        return;
    }

    selectEl.innerHTML = '';

    if (list.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Нет доступных групп';
        selectEl.appendChild(opt);
        return;
    }

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Выберите группу...';
    selectEl.appendChild(placeholder);

    for (const g of list) {
        const chatId = getGroupChatId(g);
        if (chatId === null) continue;
        const title = getGroupTitle(g) || `Группа ${chatId}`;

        const opt = document.createElement('option');
        opt.value = String(chatId);
        opt.textContent = title;
        opt.dataset.groupTitle = title;
        selectEl.appendChild(opt);
    }

    if (prevSelected && Array.from(selectEl.options).some((opt) => opt.value === prevSelected)) {
        selectEl.value = prevSelected;
        selectEl.dispatchEvent(new Event('change'));
    }
}

export async function loadGroupsForForm() {
    const chatSelect = document.getElementById('chatSelect');
    if (!chatSelect) return;

    const seq = ++loadSeq;
    const alreadyHasGroups = hasValidOptions(chatSelect);

    if (!alreadyHasGroups) {
        chatSelect.innerHTML = '<option value="">Загрузка групп...</option>';
    }

    try {
        let data;
        try {
            data = await apiFetch('/api/groups/admin-chats');
        } catch (err) {
            console.warn('[announcements] /api/groups/admin-chats failed, fallback to /api/me/context:', err);
            data = await apiFetch('/api/me/context');
        }

        if (seq !== loadSeq) return;

        const groups = Array.isArray(data)
            ? data
            : (data?.groups ?? data?.admin_groups ?? data?.chats ?? []);

        if (!Array.isArray(groups) || groups.length === 0) {
            console.warn('[announcements] Groups list is empty. Raw response:', data);
        }

        populateChatSelect(chatSelect, groups, { preserveExistingOnEmpty: true });
    } catch (err) {
        if (seq !== loadSeq) return;
        console.error('[announcements] Failed to load groups:', err);
        if (!hasValidOptions(chatSelect)) {
            chatSelect.innerHTML = '<option value="">Ошибка загрузки групп</option>';
        }
    }
}

function resolvePublishTimeValue() {
    const modeRaw = (getFieldValue('publishMode') || 'now').trim().toLowerCase();
    if (modeRaw === 'now' || modeRaw === 'immediate') {
        return 'now';
    }

    const schedDate = (getFieldValue('publishDate') || '').trim();
    const schedTime = (getFieldValue('publishTimeInput') || '').trim();
    if (schedDate && schedTime) {
        const utcIso = localDateTimeToUtcIso(schedDate, schedTime);
        if (utcIso) {
            return utcIso;
        }
    }

    const explicitScheduled = (
        getFieldValue('publishAt', 'publishDatetime', 'scheduledAt', 'publishTime') || ''
    ).trim();
    if (explicitScheduled) {
        const parsed = new Date(explicitScheduled);
        if (!Number.isNaN(parsed.getTime())) {
            return parsed.toISOString();
        }
        return explicitScheduled;
    }

    return 'now';
}

function getDefaultReminderDate() {
    const gameDate = (getFieldValue('gameDate') || '').trim();
    if (gameDate) return gameDate;
    return getLocalTodayDateString();
}

function getPaymentRemindersList() {
    const container = document.getElementById('paymentRemindersList');
    if (!container) return [];

    const fallbackDate = getDefaultReminderDate();
    const rows = container.querySelectorAll('.reminder-row');
    const seen = new Set();
    const reminders = [];

    for (const row of rows) {
        const dateInput = row.querySelector('input[type="date"]');
        const timeInput = row.querySelector('input[type="time"]');
        const timeVal = (timeInput?.value || '').trim();
        if (!timeVal) continue;

        const dateVal = ((dateInput?.value || '').trim()) || fallbackDate;
        const utcIso = localDateTimeToUtcIso(dateVal, timeVal);
        if (!utcIso) continue;

        const utcDate = utcIso.slice(0, 10);
        const utcTime = utcIso.slice(11, 16);
        const key = `${utcDate}_${utcTime}`;
        if (seen.has(key)) continue;
        seen.add(key);

        reminders.push({ date: utcDate, time: utcTime });
    }

    return reminders.sort((a, b) =>
        `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)
    );
}

function addReminderInput(defaultDate = '', defaultTime = '') {
    const container = document.getElementById('paymentRemindersList');
    if (!container) return;

    const row = document.createElement('div');
    row.className = 'reminder-row';

    const dateInput = document.createElement('input');
    dateInput.type = 'date';
    dateInput.className = 'field-control reminder-date';
    dateInput.value = defaultDate || getDefaultReminderDate();

    const timeInput = document.createElement('input');
    timeInput.type = 'time';
    timeInput.className = 'field-control reminder-time';
    timeInput.value = defaultTime;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn-secondary btn-sm reminder-remove-btn';
    removeBtn.textContent = '❌';
    removeBtn.title = 'Удалить напоминание';
    removeBtn.addEventListener('click', () => {
        row.remove();
    });

    row.appendChild(dateInput);
    row.appendChild(timeInput);
    row.appendChild(removeBtn);
    container.appendChild(row);
}

function initPaymentRemindersUI() {
    const addBtn = document.getElementById('addReminderBtn');
    if (addBtn && !addBtn.dataset.initialized) {
        addBtn.dataset.initialized = 'true';
        addBtn.addEventListener('click', () => addReminderInput());
    }
}

function initPublishModeUI() {
    const modeSelect = document.getElementById('publishMode');
    const container = document.getElementById('scheduledPublishContainer');
    if (!modeSelect || !container) return;

    const toggle = () => {
        if (modeSelect.value === 'scheduled') {
            container.style.display = 'block';
            const dateInput = document.getElementById('publishDate');
            const timeInput = document.getElementById('publishTimeInput');
            if (dateInput && !dateInput.value) {
                const gameDate = document.getElementById('gameDate');
                dateInput.value = (gameDate && gameDate.value) ? gameDate.value : getLocalTodayDateString();
            }
            if (timeInput && !timeInput.value) {
                timeInput.value = '10:00';
            }
        } else {
            container.style.display = 'none';
        }
    };

    if (!modeSelect.dataset.initialized) {
        modeSelect.dataset.initialized = 'true';
        modeSelect.addEventListener('change', toggle);
    }
    toggle();
}

function resetCreateForm(form, preservedChatId = '') {
    form.reset();
    const chatSelect = document.getElementById('chatSelect');
    if (chatSelect && preservedChatId) {
        chatSelect.value = preservedChatId;
    }
    const remindersList = document.getElementById('paymentRemindersList');
    if (remindersList) {
        remindersList.innerHTML = '';
    }
    const modeSelect = document.getElementById('publishMode');
    if (modeSelect) {
        modeSelect.dispatchEvent(new Event('change'));
    }
}

function buildAnnounceReturnUrl(chatId, gameId) {
    const url = new URL('./announce.html', window.location.href);
    if (chatId) url.searchParams.set('chat_id', String(chatId));
    if (gameId) url.searchParams.set('game_id', String(gameId));
    return url.toString();
}

function buildGamePayload(chatId, groupTitle = '') {
    const venueId = getFieldValue('venueSelect');
    const scoreboardId = getFieldValue('scoreboardSelect', 'scoreboardId');
    const rawLimit = getFieldValue('playerLimit', 'maxPlayers') || String(DEFAULT_PLAYER_LIMIT);
    const parsedLimit = parseInt(rawLimit, 10);
    const reminderText = getFieldValue('reminderText', 'reminders', 'rulesText', 'notes').trim();

    return {
        chat_id: chatId,
        ...(groupTitle ? { chat_title: groupTitle, group_title: groupTitle } : {}),
        date: getFieldValue('gameDate'),
        start_time: getFieldValue('startTime'),
        end_time: getFieldValue('endTime'),
        publish_time: resolvePublishTimeValue(),
        venue_id: venueId ? venueId : null,
        ...(scoreboardId ? { scoreboard_id: scoreboardId } : {}),
        price: getFieldValue('price', 'cost') || '0',
        player_limit: Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : DEFAULT_PLAYER_LIMIT,
        organizer_name: getFieldValue('organizerName', 'orgName').trim(),
        payment_details: getFieldValue('paymentDetails', 'orgPayment').trim(),
        reminder_text: reminderText || null,
        payment_reminders: getPaymentRemindersList(),
    };
}

export function initAnnouncements(onGameCreated = null) {
    const form = document.getElementById('gameForm');
    if (!form) return;

    loadGroupsForForm();
    initPublishModeUI();
    initPaymentRemindersUI();

    const chatSelect = document.getElementById('chatSelect');
    if (chatSelect && !chatSelect.dataset.manageSyncBound) {
        chatSelect.dataset.manageSyncBound = 'true';
        chatSelect.addEventListener('change', () => {
            reloadAnnouncementsManage(chatSelect.value || null).catch(() => {});
        });
    }

    if (form.dataset.submitBound) return;
    form.dataset.submitBound = 'true';

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const activeChatSelect = document.getElementById('chatSelect');
        const rawChatVal = activeChatSelect ? String(activeChatSelect.value || '').trim() : '';
        const parsedChatNum = Number(rawChatVal);
        const chatId = rawChatVal && Number.isFinite(parsedChatNum) ? parsedChatNum : rawChatVal;
        if (!chatId) {
            tg?.showAlert?.('⚠️ Выберите группу для публикации анонса.');
            return;
        }

        const selectedOption = activeChatSelect?.selectedOptions?.[0] || null;
        const groupTitle = String(
            selectedOption?.dataset?.groupTitle || selectedOption?.textContent || ''
        ).trim();

        const payload = buildGamePayload(chatId, groupTitle);

        try {
            const res = await apiFetch('/api/games/create', {
                method: 'POST',
                body: JSON.stringify(payload),
            });

            if (res?.success) {
                const gameId = res.game_id;
                const botUsername = window.BOT_USERNAME || DEFAULT_BOT_USERNAME;
                const deepLink = `https://t.me/${botUsername}?startapp=game_${gameId}`;

                const statusText = res.announcement_sent
                    ? '✅ Анонс успешно создан и отправлен в группу!'
                    : '🕒 Игра запланирована! Анонс будет опубликован по расписанию.';
                const message = `${statusText}\n\nID игры: ${gameId}\nСсылка на карточку:\n${deepLink}`;

                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(deepLink).catch(() => {});
                }

                resetCreateForm(form, rawChatVal);

                const hasManageLists = Boolean(
                    document.getElementById('activeAnnouncementsList') ||
                    document.getElementById('scheduledAnnouncementsList')
                );

                let navigated = false;
                const finishNavigation = async () => {
                    if (navigated) return;
                    navigated = true;
                    if (typeof onGameCreated === 'function') {
                        await onGameCreated(res);
                    } else if (hasManageLists) {
                        await reloadAnnouncementsManage(rawChatVal || null);
                    } else {
                        window.location.assign(buildAnnounceReturnUrl(rawChatVal, gameId));
                    }
                };

                if (tg?.showAlert) {
                    tg.showAlert(message, () => {
                        finishNavigation().catch(() => {});
                    });
                    setTimeout(() => {
                        finishNavigation().catch(() => {});
                    }, 3000);
                } else {
                    window.alert(message);
                    await finishNavigation();
                }
            } else {
                console.error('[announcements] Unexpected create response:', res);
                tg?.showAlert?.('❌ Ошибка при создании анонса.');
            }
        } catch (err) {
            console.error('[announcements] Error creating game:', err);
            tg?.showAlert?.(`❌ Ошибка: ${err.message}`);
        }
    });
}