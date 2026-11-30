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
        const chatId = g.chat_id ?? g.group_id ?? g.id;
        const title = g.title ?? g.name ?? `Группа ${chatId}`;
        if (chatId === undefined || chatId === null) continue;

        const opt = document.createElement('option');
        opt.value = String(chatId);
        opt.textContent = title;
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

function buildGamePayload(chatId) {
    const venueId = getFieldValue('venueSelect');
    const rawLimit = getFieldValue('playerLimit', 'maxPlayers') || String(DEFAULT_PLAYER_LIMIT);
    const parsedLimit = parseInt(rawLimit, 10);

    return {
        chat_id: chatId,
        date: getFieldValue('gameDate'),
        start_time: getFieldValue('startTime'),
        end_time: getFieldValue('endTime'),
        publish_time: getFieldValue('publishTime') || 'now',
        venue_id: venueId ? venueId : null,
        price: getFieldValue('price', 'cost') || '0',
        player_limit: Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : DEFAULT_PLAYER_LIMIT,
        organizer_name: getFieldValue('organizerName', 'orgName').trim(),
        payment_details: getFieldValue('paymentDetails', 'orgPayment').trim(),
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
        const chatId = parseInt(chatSelect ? chatSelect.value : '', 10);
        if (!Number.isFinite(chatId)) {
            tg?.showAlert?.('⚠️ Выберите группу для публикации анонса.');
            return;
        }

        const payload = buildGamePayload(chatId);

        try {
            const res = await apiFetch('/api/games/create', {
                method: 'POST',
                body: JSON.stringify(payload),
            });

            if (res?.success) {
                const gameId = res.game_id;
                const botUsername = window.BOT_USERNAME || DEFAULT_BOT_USERNAME;
                const deepLink = `https://t.me/${botUsername}?startapp=game_${gameId}`;

                const message = `✅ Анонс успешно создан и отправлен в группу!\n\nID игры: ${gameId}\nСсылка на карточку:\n${deepLink}`;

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