import { tg } from '../core/tg.js';
import { apiFetch } from '../core/api.js';
import { CONFIG } from '../core/config.js';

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
    const modeRaw = (getFieldValue('publishMode') || '').trim().toLowerCase();
    const explicitScheduled = (
        getFieldValue('publishAt', 'publishDatetime', 'scheduledAt', 'publishTime') || ''
    ).trim();

    if (modeRaw === 'now' || modeRaw === 'immediate') {
        return 'now';
    }

    if (explicitScheduled) {
        if (explicitScheduled.toLowerCase() === 'now') {
            return 'now';
        }
        const parsed = new Date(explicitScheduled);
        if (!Number.isNaN(parsed.getTime())) {
            return parsed.toISOString();
        }
        return explicitScheduled;
    }

    const schedDate = (getFieldValue('publishDate', 'scheduleDate') || '').trim();
    const schedTime = (getFieldValue('publishClock', 'scheduleTime') || '').trim();
    if (schedDate && schedTime) {
        const parsed = new Date(`${schedDate}T${schedTime}`);
        if (!Number.isNaN(parsed.getTime())) {
            return parsed.toISOString();
        }
        return `${schedDate}T${schedTime}`;
    }

    return 'now';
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
    };
}

export function initAnnouncements() {
    const form = document.getElementById('gameForm');
    if (!form) return;

    loadGroupsForForm();

    document.querySelectorAll('.tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (btn.textContent && btn.textContent.includes('Создать анонс')) {
                loadGroupsForForm();
            }
        });
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const chatSelect = document.getElementById('chatSelect');
        const rawChatVal = chatSelect ? String(chatSelect.value || '').trim() : '';
        const parsedChatNum = Number(rawChatVal);
        const chatId = rawChatVal && Number.isFinite(parsedChatNum) ? parsedChatNum : rawChatVal;
        if (!chatId) {
            tg?.showAlert?.('⚠️ Выберите группу для публикации анонса.');
            return;
        }

        const selectedOption = chatSelect?.selectedOptions?.[0] || null;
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

                tg?.showAlert?.(message, () => {});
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