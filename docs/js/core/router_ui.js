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

function getStorageItem(key) {
    try {
        return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch (_) {
        return null;
    }
}

function setStorageItem(key, value) {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(key, value);
        }
    } catch (_) {
        // ignore storage quota / privacy errors
    }
}

function removeStorageItem(key) {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.removeItem(key);
        }
    } catch (_) {
        // ignore storage errors
    }
}

function getEffectiveStartParam(urlParams) {
    const rawTgParam = typeof getStartParam === 'function' ? getStartParam() : '';
    const webAppParam = window?.Telegram?.WebApp?.initDataUnsafe?.start_param || '';
    const queryParam = urlParams.get('startapp') || urlParams.get('tgWebAppStartParam') || '';
    return String(rawTgParam || webAppParam || queryParam || '').trim();
}

function resolveReceiptId(urlParams) {
    const fromQuery = (urlParams.get('receipt_id') || urlParams.get('receiptId') || '').trim();
    if (fromQuery) {
        const cleaned = fromQuery.startsWith(RECEIPT_PREFIX)
            ? fromQuery.slice(RECEIPT_PREFIX.length).trim()
            : fromQuery;
        return cleaned || null;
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

function extractChatList(payload) {
    if (Array.isArray(payload)) return payload;
    if (payload && typeof payload === 'object') {
        if (Array.isArray(payload.chats)) return payload.chats;
        if (Array.isArray(payload.groups)) return payload.groups;
        if (Array.isArray(payload.items)) return payload.items;
    }
    return [];
}

function normalizeAdminChats(adminChats) {
    const list = extractChatList(adminChats);
    return list
        .map((c) => {
            const rawId = c?.chat_id ?? c?.group_id ?? c?.id;
            if (rawId === undefined || rawId === null || typeof rawId === 'boolean') {
                return null;
            }
            const idStr = String(rawId).trim();
            if (!idStr) return null;
            return {
                id: idStr,
                title: String(c?.title ?? c?.name ?? `Группа ${idStr}`).trim() || `Группа ${idStr}`
            };
        })
        .filter(Boolean);
}

function bindChatSelectChange(select) {
    if (!select || select.dataset.boundChange === '1') return;
    select.dataset.boundChange = '1';
    select.addEventListener('change', () => {
        if (select.value) {
            setStorageItem(ACTIVE_CHAT_STORAGE_KEY, select.value);
        } else {
            removeStorageItem(ACTIVE_CHAT_STORAGE_KEY);
        }
        window.dispatchEvent(new CustomEvent('activeChatChanged', { detail: { chatId: select.value } }));
    });
}

export async function initRouter(options = {}) {
    if (tg?.ready) {
        tg.ready();
    }

    const urlParams = new URLSearchParams(window.location.search);
    const explicitReceipt = typeof options.receiptId === 'string' ? options.receiptId.trim() : '';
    const receiptId = explicitReceipt || resolveReceiptId(urlParams);

    if (receiptId) {
        const targetUrl = new URL('receipt.html', window.location.href);
        targetUrl.searchParams.set('receipt_id', receiptId);
        window.location.replace(targetUrl.toString());
        return { mode: 'receipt', receiptId };
    }

    const explicitGame = typeof options.gameId === 'string' ? options.gameId.trim() : '';
    const gameId = explicitGame || resolveGameId(urlParams);
    const viewParam = (options.view || urlParams.get('view') || '').trim();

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

                    const savedChatId = getStorageItem(ACTIVE_CHAT_STORAGE_KEY);
                    if (savedChatId && normalizedChats.some((c) => String(c.id) === String(savedChatId))) {
                        select.value = savedChatId;
                    } else if (select.value) {
                        setStorageItem(ACTIVE_CHAT_STORAGE_KEY, select.value);
                    }

                    bindChatSelectChange(select);
                } else {
                    select.innerHTML = '<option value="">Нет групп</option>';
                    removeStorageItem(ACTIVE_CHAT_STORAGE_KEY);
                }
            }
        } catch (e) {
            console.error('Failed to load admin chats:', e);
            if (select) select.innerHTML = '<option value="">Ошибка загрузки</option>';
        }
    }

    return { mode: targetMode, gameId: null };
}