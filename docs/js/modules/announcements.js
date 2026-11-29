import { tg } from '../core/tg.js';
import { apiFetch } from '../core/api.js';

let loadSeq = 0;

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
        const venueSelect = document.getElementById('venueSelect');

        const chatId = parseInt(chatSelect ? chatSelect.value : '', 10);
        if (!Number.isFinite(chatId)) {
            tg.showAlert('⚠️ Выберите группу для публикации анонса.');
            return;
        }

        const rawStartTime = document.getElementById('startTime')?.value ?? '';
        const rawEndTime = document.getElementById('endTime')?.value ?? '';
        const rawPrice = (document.getElementById('price') || document.getElementById('cost'))?.value ?? '0';
        const rawLimit = (document.getElementById('playerLimit') || document.getElementById('maxPlayers'))?.value ?? '18';
        const rawOrganizer = (document.getElementById('organizerName') || document.getElementById('orgName'))?.value ?? '';
        const rawPaymentDetails = (document.getElementById('paymentDetails') || document.getElementById('orgPayment'))?.value ?? '';

        const parsedLimit = parseInt(rawLimit, 10);

        const payload = {
            chat_id: chatId,
            date: document.getElementById('gameDate')?.value,
            start_time: rawStartTime,
            end_time: rawEndTime,
            publish_time: document.getElementById('publishTime')?.value || 'now',
            venue_id: venueSelect && venueSelect.value ? venueSelect.value : null,
            price: rawPrice,
            player_limit: Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 18,
            organizer_name: rawOrganizer.trim(),
            payment_details: rawPaymentDetails.trim()
        };

        try {
            const res = await apiFetch('/api/games/create', {
                method: 'POST',
                body: JSON.stringify(payload)
            });

            if (res?.success) {
                const gameId = res.game_id;
                const botUsername = window.BOT_USERNAME || 'squad_game_signups_bot';
                const deepLink = `https://t.me/${botUsername}?startapp=game_${gameId}`;

                const message = `✅ Анонс успешно создан и отправлен в группу!\n\nID игры: ${gameId}\nСсылка на карточку:\n${deepLink}`;

                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(deepLink).catch(() => {});
                }

                tg.showAlert(message, () => {});
            } else {
                console.error('[announcements] Unexpected create response:', res);
                tg.showAlert('❌ Ошибка при создании анонса.');
            }
        } catch (err) {
            console.error('[announcements] Error creating game:', err);
            tg.showAlert(`❌ Ошибка: ${err.message}`);
        }
    });
}