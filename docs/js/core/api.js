import { tg } from './telegram.js';
import { CONFIG } from './config.js';

export const API_BASE_URL = CONFIG.API_BASE_URL;

const DEFAULT_TIMEOUT_MS = CONFIG.TIMEOUT_MS;
const MAX_ERROR_TEXT_LENGTH = CONFIG.MAX_ERROR_TEXT_LENGTH;

let _userContextCache = null;
let _userContextPromise = null;

function formatErrorDetail(detail, rawText, status) {
    if (typeof detail === 'string' && detail.trim()) {
        return detail.trim().slice(0, MAX_ERROR_TEXT_LENGTH);
    }
    if (Array.isArray(detail) && detail.length > 0) {
        const messages = detail
            .map((item) => {
                if (typeof item === 'string') return item.trim();
                if (item && typeof item === 'object') {
                    return String(item.msg || item.message || '').trim();
                }
                return '';
            })
            .filter(Boolean);
        if (messages.length > 0) {
            return messages.join('; ').slice(0, MAX_ERROR_TEXT_LENGTH);
        }
    }
    if (detail && typeof detail === 'object') {
        try {
            return JSON.stringify(detail).slice(0, MAX_ERROR_TEXT_LENGTH);
        } catch (_) {
            // fallback below
        }
    }
    return extractPlainErrorText(rawText, status);
}

function extractPlainErrorText(rawText, status) {
    const trimmed = String(rawText || '').trim();
    if (!trimmed) {
        return `HTTP error! status: ${status}`;
    }
    if (/^\s*<!doctype html|^\s*<html/i.test(trimmed)) {
        return `Ошибка сервера (HTTP ${status})`;
    }
    return trimmed.slice(0, MAX_ERROR_TEXT_LENGTH);
}

export async function apiFetch(url, options = {}) {
    const initData = tg?.initData || window.Telegram?.WebApp?.initData || '';
    const method = options.method || 'GET';
    const fullUrl = url.startsWith('http') ? url : `${API_BASE_URL}${url}`;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

    const headers = {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        'X-Telegram-Init-Data': initData,
        ...(options.headers || {})
    };

    const controller = new AbortController();
    let timedOut = false;
    const timerId = options.signal
        ? null
        : setTimeout(() => {
              timedOut = true;
              controller.abort();
          }, timeoutMs);

    try {
        const response = await fetch(fullUrl, {
            ...options,
            headers,
            signal: options.signal || controller.signal
        });

        let rawText = '';
        try {
            rawText = await response.text();
        } catch (_) {
            rawText = '';
        }

        let parsed = null;
        if (rawText) {
            try {
                parsed = JSON.parse(rawText);
            } catch (_) {
                parsed = null;
            }
        }

        if (!response.ok) {
            const rawDetail = parsed?.detail ?? parsed?.message;
            const message = formatErrorDetail(rawDetail, rawText, response.status);
            console.error(`[apiFetch] ${method} ${fullUrl} failed:`, {
                status: response.status,
                hasInitData: Boolean(initData),
                detail: message
            });
            const error = new Error(message);
            error.status = response.status;
            error.data = parsed;
            error.detail = parsed?.detail;
            throw error;
        }

        return parsed ?? {};
    } catch (err) {
        if (err?.name === 'AbortError' || timedOut) {
            const timeoutErr = new Error('Превышено время ожидания ответа от сервера (таймаут)');
            timeoutErr.code = 'TIMEOUT';
            console.error(`[apiFetch] Timeout on ${method} ${fullUrl}`);
            throw timeoutErr;
        }
        if (err instanceof TypeError || err?.message === 'Failed to fetch') {
            const netErr = new Error('Failed to fetch (сеть, CORS или сервер недоступен)');
            netErr.code = 'NETWORK_ERROR';
            console.error(`[apiFetch] Network error on ${method} ${fullUrl}:`, err);
            throw netErr;
        }
        throw err;
    } finally {
        if (timerId) clearTimeout(timerId);
    }
}

export function clearUserContextCache() {
    _userContextCache = null;
    _userContextPromise = null;
}

export async function fetchUserContext(forceRefresh = false) {
    if (!forceRefresh && _userContextCache) {
        return _userContextCache;
    }
    if (!forceRefresh && _userContextPromise) {
        return _userContextPromise;
    }

    _userContextPromise = apiFetch('/api/me/context', { method: 'GET' })
        .then((data) => {
            _userContextCache = data || {};
            return _userContextCache;
        })
        .finally(() => {
            _userContextPromise = null;
        });

    return _userContextPromise;
}

export function getChatAccess(context, chatId) {
    const fallback = {
        isSuperuser: false,
        isOwner: false,
        isAdmin: false,
        isStats: false,
        roles: ['player'],
    };
    if (!context || typeof context !== 'object') {
        return fallback;
    }

    if (context.is_superuser) {
        return {
            isSuperuser: true,
            isOwner: true,
            isAdmin: true,
            isStats: true,
            roles: ['superuser', 'owner', 'admin', 'stats', 'player'],
        };
    }

    const chats = Array.isArray(context.chats) ? context.chats : [];
    const targetKey = chatId !== null && chatId !== undefined ? String(chatId) : null;
    const entry = targetKey ? chats.find((c) => String(c?.chat_id) === targetKey) : null;

    if (!entry) {
        return fallback;
    }

    const roles = Array.isArray(entry.roles) && entry.roles.length > 0
        ? entry.roles.map((r) => String(r).toLowerCase())
        : ['player'];

    const isOwner = Boolean(entry.is_owner) || roles.includes('owner');
    const isAdmin = Boolean(entry.is_admin) || isOwner || roles.includes('admin');
    const isStats = Boolean(entry.is_stats) || isAdmin || roles.includes('stats');

    return {
        isSuperuser: Boolean(context.is_superuser),
        isOwner,
        isAdmin,
        isStats,
        roles,
    };
}