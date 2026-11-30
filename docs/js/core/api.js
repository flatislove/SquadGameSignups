import { tg } from './tg.js';
import { CONFIG } from './config.js';

export const API_BASE_URL = CONFIG.API_BASE_URL;

const DEFAULT_TIMEOUT_MS = CONFIG.TIMEOUT_MS;
const MAX_ERROR_TEXT_LENGTH = CONFIG.MAX_ERROR_TEXT_LENGTH;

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
    const timerId = options.signal ? null : setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(fullUrl, {
            ...options,
            headers,
            signal: options.signal || controller.signal
        });

        const rawText = await response.text().catch(() => '');
        let parsed = null;
        if (rawText) {
            try {
                parsed = JSON.parse(rawText);
            } catch (_) {
                parsed = null;
            }
        }

        if (!response.ok) {
            const detail = parsed?.detail || parsed?.message || extractPlainErrorText(rawText, response.status);
            const message = typeof detail === 'string' ? detail : JSON.stringify(detail);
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
        if (err?.name === 'AbortError') {
            const timeoutErr = new Error('Превышено время ожидания ответа от сервера (таймаут)');
            console.error(`[apiFetch] Timeout on ${method} ${fullUrl}`);
            throw timeoutErr;
        }
        if (err?.message === 'Failed to fetch') {
            const netErr = new Error('Failed to fetch (сеть, CORS или сервер недоступен)');
            console.error(`[apiFetch] Network error on ${method} ${fullUrl}:`, err);
            throw netErr;
        }
        throw err;
    } finally {
        if (timerId) clearTimeout(timerId);
    }
}