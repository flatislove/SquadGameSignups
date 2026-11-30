import { tg, getStartParam } from './tg.js';
import { apiFetch } from './api.js';
import { CONFIG } from './config.js';

const RECEIPT_PREFIX = CONFIG.PREFIXES.RECEIPT;
const GAME_PREFIX = CONFIG.PREFIXES.GAME;
const ACTIVE_CHAT_STORAGE_KEY = CONFIG.STORAGE_KEYS.ACTIVE_CHAT_ID;

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function getEffectiveStartParam(urlParams) {
    return (getStartParam() || urlParams.get('startapp') || '').trim();
}

function resolveReceiptId(urlParams) {
    const fromQuery = (urlParams.get('receipt_id') || urlParams.get('receiptId') || '').trim();
    if (fromQuery) {
        return fromQuery.startsWith(RECEIPT_PREFIX)
            ? fromQuery.slice(RECEIPT_PREFIX.length).trim()
            : fromQuery;
    }

    const startParam = getEffectiveStartParam(urlParams);
    if (startParam.startsWith(RECEIPT_PREFIX)) {
        const receiptId = startParam.slice(RECEIPT_PREFIX.length).trim();
        if (receiptId) return receiptId;
    }

    return null;
}

function resolveGameId(urlParams) {
    const fromQuery = (urlParams.get('game_id') || '').trim();
    if (fromQuery) return fromQuery;

    const startParam = getEffectiveStartParam(urlParams);
    if (startParam.startsWith(GAME_PREFIX)) {
        const gameId = startParam.slice(GAME_PREFIX.length).trim();
        if (gameId) return gameId;
    }

    if (typeof window.CURRENT_GAME_ID === 'string' && window.CURRENT_GAME_ID.trim()) {
        return window.CURRENT_GAME_ID.trim();
    }

    return null;
}

function normalizeAdminChats(adminChats) {
    if (!Array.isArray(adminChats)) return [];
    return adminChats
        .map((c) => {
            const id = c?.chat_id ?? c?.group_id ?? c?.id;
            return {
                id,
                title: c?.title ?? c?.name ?? `Группа ${id}`
            };
        })
        .filter((c) => c.id !== undefined && c.id !== null);
}

export async function initRouter(options = {}) {
    if (tg?.ready) {
        tg.ready();
    }

    const urlParams = new URLSearchParams(window.location.search);
    const receiptId = options.receiptId || resolveReceiptId(urlParams);

    if (receiptId) {
        const targetUrl = new URL('receipt.html', window.location.href);
        targetUrl.searchParams.set('receipt_id', receiptId);
        window.location.replace(targetUrl.toString());
        return { mode: 'receipt', receiptId };
    }

    const gameId = options.gameId || resolveGameId(urlParams);
    const viewParam = options.view || (urlParams.get('view') || '').trim();

    const tabSwitcher = document.getElementById('tabSwitcher');
    if (tabSwitcher) {
        tabSwitcher.style.display = 'none';
    }

    const signupSection = document.getElementById('signupSection');
    const createSection = document.getElementById('createSection');

    if (gameId) {
        window.CURRENT_GAME_ID = gameId;
        signupSection?.classList.add('active');
        createSection?.classList.remove('active');
        return { mode: 'signup', gameId };
    }

    delete window.CURRENT_GAME_ID;

    const targetMode = viewParam === 'signup' ? 'signup' : 'create';
    signupSection?.classList.toggle('active', targetMode === 'signup');
    createSection?.classList.toggle('active', targetMode === 'create');

    if (targetMode === 'create') {
        const select = document.getElementById('chatSelect');
        try {
            const adminChats = await apiFetch('/api/groups/admin-chats');
            if (select) {
                const normalizedChats = normalizeAdminChats(adminChats);
                if (normalizedChats.length > 0) {
                    select.innerHTML = normalizedChats
                        .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.title)}</option>`)
                        .join('');

                    const savedChatId = localStorage.getItem(ACTIVE_CHAT_STORAGE_KEY);
                    if (savedChatId && normalizedChats.some((c) => String(c.id) === String(savedChatId))) {
                        select.value = savedChatId;
                    } else if (select.value) {
                        localStorage.setItem(ACTIVE_CHAT_STORAGE_KEY, select.value);
                    }

                    select.onchange = () => {
                        if (select.value) {
                            localStorage.setItem(ACTIVE_CHAT_STORAGE_KEY, select.value);
                        } else {
                            localStorage.removeItem(ACTIVE_CHAT_STORAGE_KEY);
                        }
                        window.dispatchEvent(new CustomEvent('activeChatChanged', { detail: { chatId: select.value } }));
                    };
                } else {
                    select.innerHTML = '<option value="">Нет групп</option>';
                    localStorage.removeItem(ACTIVE_CHAT_STORAGE_KEY);
                }
            }
        } catch (e) {
            console.error('Failed to load admin chats:', e);
            if (select) select.innerHTML = '<option value="">Ошибка загрузки</option>';
        }
    }

    return { mode: targetMode, gameId: null };
}