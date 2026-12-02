import { CONFIG } from '../../core/config.js';
import { apiFetch } from '../../core/api.js';
import { tg } from '../../core/telegram.js';

let lastRenderedGameId = null;
let bannerRequestSeq = 0;

function getBackendOrigin() {
    const base = String(CONFIG?.API_BASE_URL || '').trim().replace(/\/+$/, '');
    return base.replace(/\/api$/i, '') || window.location.origin;
}

function buildLivePageUrl(gameId) {
    return `${getBackendOrigin()}/live/${encodeURIComponent(String(gameId).trim())}`;
}

function buildPngReportUrl(gameId) {
    return `${getBackendOrigin()}/api/games/${encodeURIComponent(String(gameId).trim())}/report.png`;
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

function setBannerButtonsDisabled(disabled) {
    ['btnReportOpenLive', 'btnReportCopyLive', 'btnReportOpenPng'].forEach((id) => {
        const btn = document.getElementById(id);
        if (btn) btn.disabled = Boolean(disabled);
    });
}

function bindBannerActions(gameId, isLive = false) {
    const cleanId = String(gameId || '').trim();
    const openBtn = document.getElementById('btnReportOpenLive');
    const copyBtn = document.getElementById('btnReportCopyLive');
    const pngBtn = document.getElementById('btnReportOpenPng');

    setBannerButtonsDisabled(!cleanId || !isLive);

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
    if (!banner) return;

    const reqId = ++bannerRequestSeq;
    const cleanId = String(gameId || '').trim();

    if (!cleanId) {
        bindBannerActions('', false);
        banner.classList.remove('is-active');
        return;
    }

    try {
        const res = await apiFetch(`/api/match/${encodeURIComponent(cleanId)}/matches`);
        if (reqId !== bannerRequestSeq) return;

        const matches = Array.isArray(res?.matches) ? res.matches : [];
        const liveMatch = matches.find((m) => String(m?.match_status || m?.status || '').toLowerCase() === 'live');
        const hasLive = Boolean(liveMatch);
        bindBannerActions(cleanId, hasLive);
        banner.classList.toggle('is-active', hasLive);
    } catch (_) {
        if (reqId !== bannerRequestSeq) return;
        bindBannerActions(cleanId, false);
        banner.classList.remove('is-active');
    }
}

async function syncGameUiIfChanged() {
    const selectEl = document.getElementById('reportGameSelect');
    const currentVal = String(selectEl?.value || '').trim();
    if (currentVal === lastRenderedGameId) return;
    lastRenderedGameId = currentVal;
    setReportStatus('');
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