import { initGameSection } from './game-settings.js';
import { apiFetch } from '../core/api.js';
import { escapeHtml } from '../core/ui.js';

export { escapeHtml };

function formatTimeHm(rawTime) {
    const val = String(rawTime ?? '').trim();
    if (!val) return '';
    const match = val.match(/^(\d{1,2}):(\d{2})(?::\d{2})?/);
    if (match) {
        return `${match[1].padStart(2, '0')}:${match[2]}`;
    }
    return val;
}

function toggleSections(activeSectionId = null) {
    document.querySelectorAll('.section-view').forEach((el) => {
        el.classList.toggle('is-open', Boolean(activeSectionId && el.id === activeSectionId));
    });
}

export function openSection(sectionId) {
    toggleSections(sectionId || null);
}

export function closeAllSections() {
    toggleSections(null);
}

export function initNavigation() {
    window.Telegram?.WebApp?.ready?.();
    window.Telegram?.WebApp?.expand?.();

    document.querySelectorAll('[data-open-section]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const sectionId = btn.getAttribute('data-open-section');
            if (sectionId) openSection(sectionId);
        });
    });

    document.querySelectorAll('[data-back-to-menu]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            closeAllSections();
        });
    });

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const tag = e.target?.tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        if (document.querySelector('.section-view.is-open')) {
            closeAllSections();
        }
    });

    initGameSection();
    initMySignups();
}

function buildSignupHref(rawGameId, itemGame = {}) {
    const params = new URLSearchParams();
    params.set('game_id', String(rawGameId));

    const pageParams = new URLSearchParams(window.location.search);
    const chatId = String(
        itemGame?.chat_id ??
        itemGame?.group_id ??
        pageParams.get('chat_id') ??
        pageParams.get('chatId') ??
        ''
    ).trim();
    if (chatId) {
        params.set('chat_id', chatId);
    }

    return `signup.html?${params.toString()}`;
}

function renderSignupCard(item) {
    const g = item?.game || {};
    const rawGameId = String(g.id ?? item?.game_id ?? '').trim();
    const isReserve = (item?.signup_status || item?.status) === 'reserve';
    const statusText = isReserve ? '⚠️ В резерве' : '✅ В основном составе';
    const statusClass = isReserve ? 'signup-status--reserve' : 'signup-status--main';

    const isPaid = item?.payment_status
        ? String(item.payment_status).toLowerCase() === 'approved'
        : Boolean(item?.is_paid);
    const paidText = isPaid ? '💳 Оплачено' : '⏳ Не оплачено';
    const paidClass = isPaid ? 'signup-pay--paid' : 'signup-pay--unpaid';
    const paidBadgeHtml = isReserve ? '' : `<span class="${paidClass}">${paidText}</span>`;

    const rawGroupName = String(
        g.chat_title ??
        g.group_title ??
        g.group_name ??
        item?.chat_title ??
        item?.group_title ??
        ''
    ).trim();
    const groupHtml = rawGroupName
        ? `<div class="signup-card-group">👥 ${escapeHtml(rawGroupName)}</div>`
        : '';

    const dateStr = escapeHtml(g.date || 'Уточняется');
    const formattedStartTime = formatTimeHm(g.start_time ?? g.time_start);
    const timeStr = formattedStartTime ? ` ${escapeHtml(formattedStartTime)}` : '';
    const rawVenueName = g.venue_name ?? g.venue?.name ?? g.loc_name ?? 'Площадка';
    const locStr = escapeHtml(rawVenueName);

    const cardInner = `
        <div class="signup-card-date">📅 ${dateStr}${timeStr}</div>
        ${groupHtml}
        <div class="signup-card-venue">📍 ${locStr}</div>
        <div class="signup-card-meta">
            <span class="${statusClass}">${statusText}</span>
            ${paidBadgeHtml}
        </div>
    `;

    if (!rawGameId) {
        return `<div class="game-card">${cardInner}</div>`;
    }

    return `<a href="${escapeHtml(buildSignupHref(rawGameId, g))}" class="game-card">${cardInner}</a>`;
}

function initMySignups() {
    const myList = document.getElementById('mySignupsList');
    const menuBtn = document.getElementById('menu-my-signups');
    if (!menuBtn) return;

    let isLoading = false;

    menuBtn.addEventListener('click', async () => {
        if (isLoading) return;
        isLoading = true;

        if (myList) {
            myList.className = 'empty-placeholder';
            myList.textContent = 'Загрузка ваших записей...';
        }

        try {
            const res = await apiFetch('/api/signups/my-games');
            const games = Array.isArray(res?.games) ? res.games : [];

            if (games.length === 0) {
                if (myList) {
                    myList.className = 'empty-placeholder';
                    myList.textContent = 'Вы пока не записаны ни на один матч.';
                }
                return;
            }

            if (myList) {
                myList.className = 'signups-list';
                myList.innerHTML = games.map(renderSignupCard).join('');
            }
        } catch (err) {
            console.error('Failed to load my signups:', err);
            if (myList) {
                myList.className = 'empty-placeholder';
                const detailHtml = err?.message
                    ? `<p class="signup-error-detail">${escapeHtml(err.message)}</p>`
                    : '';
                myList.innerHTML = `
                    <p class="signup-error-title">Не удалось загрузить ваши записи.</p>
                    ${detailHtml}
                `;
            }
        } finally {
            isLoading = false;
        }
    });
}