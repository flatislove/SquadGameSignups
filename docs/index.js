import { apiFetch } from './js/core/api.js';
import { escapeHtml } from './js/core/ui.js';
import { CONFIG } from './js/core/config.js';

const RECEIPT_PREFIX = CONFIG.PREFIXES.RECEIPT;
const DEFAULT_PLAYER_LIMIT = CONFIG.DEFAULT_PLAYER_LIMIT;

const tg = window.Telegram?.WebApp;
if (tg) {
    tg.ready?.();
    tg.expand?.();
}

const user = tg?.initDataUnsafe?.user;
const userId = user ? user.id : null;

function notifyUser(message) {
    if (tg?.showAlert) {
        tg.showAlert(message);
    } else {
        alert(message);
    }
}

function extractPrefixedReceiptId(rawValue) {
    if (!rawValue || typeof rawValue !== 'string') return '';
    const trimmed = rawValue.trim();
    if (!trimmed.startsWith(RECEIPT_PREFIX)) return '';
    return trimmed.slice(RECEIPT_PREFIX.length).trim();
}

function extractReceiptId() {
    const queryParams = new URLSearchParams(window.location.search);
    const hashParams = window.location.hash.startsWith('#')
        ? new URLSearchParams(window.location.hash.slice(1))
        : new URLSearchParams();

    const direct = (
        queryParams.get('receipt_id') ||
        hashParams.get('receipt_id') ||
        queryParams.get('receiptId') ||
        hashParams.get('receiptId') ||
        ''
    ).trim();
    if (direct) {
        return extractPrefixedReceiptId(direct) || direct;
    }

    const startParam = (
        queryParams.get('startapp') ||
        hashParams.get('tgWebAppStartParam') ||
        tg?.initDataUnsafe?.start_param ||
        ''
    ).trim();

    return extractPrefixedReceiptId(startParam);
}

function getOrCreateReceiptContainer() {
    let box = document.getElementById('receipt-container');
    if (!box) {
        box = document.createElement('div');
        box.id = 'receipt-container';
        box.style.marginTop = '16px';
        box.style.padding = '12px';
        box.style.borderRadius = '10px';
        box.style.background = 'rgba(255, 255, 255, 0.06)';
        const anchor = document.getElementById('status-container') || document.body;
        if (anchor === document.body) {
            document.body.appendChild(box);
        } else {
            anchor.insertAdjacentElement('afterend', box);
        }
    }
    return box;
}

function readFieldValue(...ids) {
    for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.value !== undefined) {
            return String(el.value).trim();
        }
    }
    return '';
}

function readSelectedVenueMeta() {
    const venueSelect = document.getElementById('venueSelect');
    if (!venueSelect || !venueSelect.value) {
        return { venueName: '', venueMapLink: '' };
    }
    const selectedOpt = venueSelect.selectedOptions?.[0] || null;
    return {
        venueName: selectedOpt ? String(selectedOpt.textContent || '').trim() : '',
        venueMapLink: selectedOpt?.dataset?.mapLink ? String(selectedOpt.dataset.mapLink).trim() : '',
    };
}

function renderEligibleGames(games, fallbackReceiptId) {
    if (!Array.isArray(games)) return '';
    return games
        .map((game) => {
            const players = Array.isArray(game.unpaid_players) ? game.unpaid_players : [];
            const buttons = players.length
                ? players
                    .map((p) => `
                        <button
                            type="button"
                            class="mark-paid-btn"
                            data-receipt-id="${escapeHtml(game.receipt_id || fallbackReceiptId)}"
                            data-game-id="${escapeHtml(game.game_id)}"
                            data-signup-id="${escapeHtml(p.signup_id)}"
                            style="display:block;width:100%;margin-top:6px;padding:8px 10px;cursor:pointer;"
                        >
                            Отметить оплату: ${escapeHtml(p.display_name)}
                        </button>`)
                    .join('')
                : '<div>Нет неоплаченных участников</div>';

            return `
                <div style="margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.12);">
                    <div><strong>🏐 ${escapeHtml(game.title)}</strong> (${escapeHtml(game.price)} ₸)</div>
                    ${buttons}
                </div>`;
        })
        .join('');
}

async function handleMarkPaidClick(btn, receiptId) {
    btn.disabled = true;
    const targetReceiptId = btn.getAttribute('data-receipt-id') || receiptId;
    const payload = {
        receipt_id: targetReceiptId,
        game_id: btn.getAttribute('data-game-id'),
        signup_id: btn.getAttribute('data-signup-id'),
    };
    try {
        const payData = await apiFetch('/api/receipts/mark-paid', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
        notifyUser(`✅ Оплата отмечена: ${payData.player_name} (${payData.paid_amount} ₸)`);
        await loadReceiptView(targetReceiptId);
        if (userId) await fetchStatus(userId);
    } catch (err) {
        console.error('Ошибка отметки оплаты:', err);
        notifyUser(err?.message || 'Ошибка соединения при отметке оплаты');
        btn.disabled = false;
    }
}

async function loadReceiptView(receiptId) {
    const box = getOrCreateReceiptContainer();
    box.style.display = 'block';
    box.innerHTML = '<p>Загрузка чека...</p>';

    try {
        const data = await apiFetch(`/api/receipts/${encodeURIComponent(receiptId)}`);
        const rec = data.receipt || {};
        const headerHtml = `
            <div><strong>${data.is_valid ? '✅ Чек валиден' : '❌ Чек не прошёл проверку'}</strong></div>
            <div>💰 Сумма: <strong>${escapeHtml(rec.amount ?? '—')} ₸</strong></div>
            <div>👤 Получатель: <strong>${escapeHtml(rec.recipient || '—')}</strong></div>
            <div>🧾 № чека: <strong>${escapeHtml(rec.receipt_number || '—')}</strong></div>
            <div>🕒 Дата: <strong>${escapeHtml(rec.paid_at || '—')}</strong></div>
        `;

        let errorsHtml = '';
        if (Array.isArray(data.errors) && data.errors.length > 0) {
            const items = data.errors.map((e) => `<li>${escapeHtml(e.message)}</li>`).join('');
            errorsHtml = `<div style="margin-top:8px;"><strong>Причины:</strong><ul>${items}</ul></div>`;
        }

        const gamesHtml = data.is_valid
            ? renderEligibleGames(data.eligible_games, rec.receipt_id || receiptId)
            : '';

        box.innerHTML = headerHtml + errorsHtml + gamesHtml;

        box.querySelectorAll('.mark-paid-btn').forEach((btn) => {
            btn.addEventListener('click', () => handleMarkPaidClick(btn, rec.receipt_id || receiptId));
        });
    } catch (e) {
        console.error('Ошибка загрузки чека:', e);
        const msg = e?.message || 'Не удалось загрузить данные чека';
        box.innerHTML = `<p>❌ ${escapeHtml(msg)}</p>`;
    }
}

export function switchTab(tab, triggerBtn = null) {
    document.querySelectorAll('.section').forEach((s) => s.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));

    const isSignup = tab === 'signup';
    const targetSectionId = isSignup ? 'signupSection' : 'createSection';
    document.getElementById(targetSectionId)?.classList.add('active');

    const activeBtn = triggerBtn || document.querySelector(`.tab-btn[data-tab="${tab}"]`);
    activeBtn?.classList.add('active');

    if (!isSignup) {
        loadAdminChats();
    }
}

window.switchTab = switchTab;

async function fetchStatus(targetUserId) {
    try {
        const data = await apiFetch(`/api/user-status?user_id=${encodeURIComponent(targetUserId)}`);

        const statusContainer = document.getElementById('status-container');
        const statusText = document.getElementById('status-text');
        const paymentText = document.getElementById('payment-text');
        const actionBtn = document.getElementById('action-btn');

        if (!statusContainer) return;

        statusContainer.style.display = 'block';
        statusText.innerText = data.message;
        paymentText.innerText = data.payment_text || '';

        if (data.status === 'not_registered') {
            actionBtn.style.display = 'block';
            actionBtn.innerText = 'Записаться';
            actionBtn.onclick = () => registerUser(targetUserId);
        } else {
            actionBtn.style.display = 'none';
        }
    } catch (e) {
        console.error('Ошибка загрузки статуса:', e);
        const userInfo = document.getElementById('user-info');
        if (userInfo) userInfo.innerText = 'Не удалось связаться с сервером.';
    }
}

async function registerUser(targetUserId) {
    try {
        const result = await apiFetch('/api/signup', {
            method: 'POST',
            body: JSON.stringify({ user_id: targetUserId }),
        });
        if (result.success) {
            notifyUser('Вы успешно добавлены в список!');
            await fetchStatus(targetUserId);
        } else {
            notifyUser('Не удалось записаться.');
        }
    } catch (e) {
        console.error('Ошибка записи:', e);
        notifyUser('Ошибка соединения с сервером.');
    }
}

async function loadAdminChats() {
    if (!userId) return;
    try {
        const chats = await apiFetch(`/api/admin-chats?user_id=${encodeURIComponent(userId)}`);
        const select = document.getElementById('chatSelect');

        if (!select) return;
        select.innerHTML = '';

        if (!Array.isArray(chats) || chats.length === 0) {
            select.innerHTML = '<option value="">Нет доступных групп (нужны права админа)</option>';
            return;
        }

        chats.forEach((chat) => {
            const opt = document.createElement('option');
            opt.value = chat.chat_id ?? chat.group_id ?? chat.id;
            opt.textContent = chat.title;
            select.appendChild(opt);
        });

        const tabSwitcher = document.getElementById('tabSwitcher');
        if (tabSwitcher) tabSwitcher.style.display = 'flex';

        if (select.value) {
            select.dispatchEvent(new Event('change', { bubbles: true }));
            window.dispatchEvent(new CustomEvent('activeChatChanged', { detail: { chatId: select.value } }));
        }
    } catch (e) {
        console.error('Не удалось загрузить админ-чаты:', e);
    }
}

function initGameFormSubmit() {
    const gameForm = document.getElementById('gameForm');
    if (!gameForm) return;

    const submitBtn = gameForm.querySelector('button[type="submit"]');

    gameForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (submitBtn?.disabled) return;

        const rawPrice = readFieldValue('price', 'cost').replace(/\s+/g, '').replace(',', '.');
        const numericMatch = rawPrice.match(/-?\d+(?:\.\d+)?/);
        const parsedPrice = numericMatch ? Number(numericMatch[0]) : 0;
        const parsedLimit = parseInt(readFieldValue('playerLimit', 'maxPlayers'), 10) || DEFAULT_PLAYER_LIMIT;
        const selectedVenue = readSelectedVenueMeta();

        const payload = {
            chat_id: readFieldValue('chatSelect'),
            date: readFieldValue('gameDate'),
            start_time: readFieldValue('startTime'),
            end_time: readFieldValue('endTime'),
            publish_time: readFieldValue('publishTime') || 'now',
            venue_id: readFieldValue('venueSelect') || null,
            venue_name: readFieldValue('venueName', 'locName') || selectedVenue.venueName,
            venue_map_link: readFieldValue('venueMapLink', 'locLink') || selectedVenue.venueMapLink,
            price: parsedPrice,
            player_limit: parsedLimit,
            organizer_name: readFieldValue('organizerName', 'orgName'),
            payment_details: readFieldValue('paymentDetails', 'orgPhone'),
        };

        if (submitBtn) submitBtn.disabled = true;
        try {
            const result = await apiFetch('/api/create-game', {
                method: 'POST',
                body: JSON.stringify(payload),
            });

            if (result.success) {
                notifyUser('✅ Анонс успешно отправлен на сервер!');
            } else {
                notifyUser('❌ Ошибка при создании анонса.');
            }
        } catch (err) {
            console.error('Ошибка создания игры:', err);
            notifyUser('❌ Ошибка соединения с сервером.');
        } finally {
            if (submitBtn) submitBtn.disabled = false;
        }
    });
}

document.addEventListener('DOMContentLoaded', () => {
    initGameFormSubmit();

    const receiptId = extractReceiptId();
    if (receiptId) {
        const userInfoEl = document.getElementById('user-info');
        if (userInfoEl) {
            userInfoEl.innerText = user?.first_name
                ? `Привет, ${user.first_name}! Проверка чека`
                : 'Проверка чека';
        }
        loadReceiptView(receiptId);
        if (userId) {
            fetchStatus(userId);
            loadAdminChats();
        }
        return;
    }

    if (!userId) {
        const userInfoEl = document.getElementById('user-info');
        if (userInfoEl) userInfoEl.innerText = 'Ошибка: не удалось определить пользователя.';
        return;
    }

    const userInfoEl = document.getElementById('user-info');
    if (userInfoEl) userInfoEl.innerText = `Привет, ${user.first_name || 'Игрок'}!`;

    fetchStatus(userId);
    loadAdminChats();
});