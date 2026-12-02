import { CONFIG } from '../core/config.js';
import { apiFetch } from '../core/api.js';
import { tg } from '../core/tg.js';

let lastRenderedGameId = null;

function getBackendOrigin() {
    const base = String(CONFIG?.API_BASE_URL || '').trim().replace(/\/+$/, '');
    return base.replace(/\/api$/i, '') || window.location.origin;
}

function buildLivePageUrl(gameId) {
    return `${getBackendOrigin()}/live/${encodeURIComponent(String(gameId).trim())}`;
}

function buildPngReportUrl(gameId) {
    return `${getBackendOrigin()}/api/reports/day/${encodeURIComponent(String(gameId).trim())}/image.png`;
}

function openExternalLink(url) {
    if (!url) return;
    if (typeof tg?.openLink === 'function') {
        tg.openLink(url);
        return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
}

async function copyLink(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
}

function setReportStatus(message, isError = false) {
    const el = document.getElementById('statusMessage');
    if (!el) return;
    el.classList.remove('is-error', 'is-success');
    if (!message) {
        el.textContent = '';
        return;
    }
    el.classList.add(isError ? 'is-error' : 'is-success');
    el.textContent = message;
}

function syncReportsBackLink() {
    const backBtn = document.getElementById('reportsBackBtn');
    if (!backBtn) return;
    const params = new URLSearchParams(window.location.search);
    const gameId = (params.get('game_id') || params.get('gameId') || '').trim();
    const chatId = (params.get('chat_id') || params.get('chatId') || '').trim();
    const url = new URL(backBtn.getAttribute('href') || 'menu.html', window.location.href);
    if (gameId) url.searchParams.set('game_id', gameId);
    if (chatId) url.searchParams.set('chat_id', chatId);
    backBtn.href = url.toString();
}

function bindBannerActions(gameId) {
    const cleanId = String(gameId || '').trim();
    const openBtn = document.getElementById('btnReportOpenLive');
    const copyBtn = document.getElementById('btnReportCopyLive');
    const pngBtn = document.getElementById('btnReportOpenPng');

    if (!cleanId) {
        if (openBtn) openBtn.onclick = null;
        if (copyBtn) copyBtn.onclick = null;
        if (pngBtn) pngBtn.onclick = null;
        return;
    }

    const liveUrl = buildLivePageUrl(cleanId);
    const pngUrl = buildPngReportUrl(cleanId);

    if (openBtn) {
        openBtn.onclick = () => openExternalLink(liveUrl);
    }
    if (pngBtn) {
        pngBtn.onclick = () => openExternalLink(pngUrl);
    }
    if (copyBtn) {
        copyBtn.onclick = async () => {
            try {
                await copyLink(liveUrl);
                setReportStatus('Ссылка на лайв-таблицу скопирована', false);
            } catch (err) {
                setReportStatus(err?.message || 'Не удалось скопировать ссылку', true);
            }
        };
    }
}

async function updateLiveBannerForGame(gameId) {
    const banner = document.getElementById('liveBannerCard');
    const linkBtn = document.getElementById('liveBannerLinkBtn');
    if (!banner || !linkBtn) return;

    const cleanId = String(gameId || '').trim();
    bindBannerActions(cleanId);

    if (!cleanId) {
        banner.classList.remove('is-active');
        linkBtn.onclick = null;
        return;
    }

    try {
        const res = await apiFetch(`/api/match/${encodeURIComponent(cleanId)}/matches`);
        const matches = Array.isArray(res?.matches) ? res.matches : [];
        const liveMatch = matches.find((m) => String(m?.match_status || m?.status || '').toLowerCase() === 'live');
        if (!liveMatch) {
            banner.classList.remove('is-active');
            linkBtn.onclick = null;
            return;
        }
        const liveUrl = buildLivePageUrl(cleanId);
        linkBtn.textContent = `/live/${cleanId}`;
        linkBtn.onclick = () => openExternalLink(liveUrl);
        banner.classList.add('is-active');
    } catch (_) {
        banner.classList.remove('is-active');
    }
}

async function syncGameUiIfChanged() {
    const selectEl = document.getElementById('reportGameSelect');
    const currentVal = String(selectEl?.value || '').trim();
    if (currentVal === lastRenderedGameId) return;
    lastRenderedGameId = currentVal;
    await updateLiveBannerForGame(currentVal);
}

function initReportsPage() {
    syncReportsBackLink();

    const gameSelect = document.getElementById('reportGameSelect');
    gameSelect?.addEventListener('change', syncGameUiIfChanged);

    updateLiveBannerForGame('');

    const pollTimer = setInterval(syncGameUiIfChanged, 400);
    setTimeout(() => clearInterval(pollTimer), 6000);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initReportsPage);
} else {
    initReportsPage();
}