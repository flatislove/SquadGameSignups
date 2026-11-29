import { initGameSection } from './game-settings.js';
import { apiFetch } from '../core/api.js';

export function openSection(sectionId) {
    document.querySelectorAll('.section-view').forEach(el => el.classList.remove('is-open'));
    const target = document.getElementById(sectionId);
    if (target) target.classList.add('is-open');
}

export function closeAllSections() {
    document.querySelectorAll('.section-view').forEach(el => el.classList.remove('is-open'));
}

export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function initNavigation() {
    window.Telegram?.WebApp?.ready?.();
    window.Telegram?.WebApp?.expand?.();

    document.querySelectorAll('[data-open-section]').forEach(btn => {
        btn.addEventListener('click', () => {
            const sectionId = btn.getAttribute('data-open-section');
            if (sectionId) openSection(sectionId);
        });
    });

    document.querySelectorAll('[data-back-to-menu]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            closeAllSections();
        });
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeAllSections();
        }
    });

    initGameSection();
    initMySignups();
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
            myList.innerHTML = 'Загрузка ваших записей...';
        }

        try {
            const res = await apiFetch('/api/signups/my-games');
            const games = Array.isArray(res?.games) ? res.games : [];

            if (games.length === 0) {
                if (myList) {
                    myList.className = 'empty-placeholder';
                    myList.innerHTML = 'Вы пока не записаны ни на один матч.';
                }
                return;
            }

            if (myList) {
                myList.className = '';
                myList.innerHTML = games.map(item => {
                    const g = item.game || {};
                    const rawGameId = g.id ?? item.game_id ?? '';
                    const gameId = encodeURIComponent(String(rawGameId));
                    const isReserve = (item.signup_status || item.status) === 'reserve';
                    const statusText = isReserve ? '⚠️ В резерве' : '✅ В основном составе';
                    const isPaid = item.payment_status
                        ? String(item.payment_status).toLowerCase() === 'approved'
                        : Boolean(item.is_paid);
                    const paidText = isPaid ? '💳 Оплачено' : '⏳ Не оплачено';
                    const dateStr = escapeHtml(g.date || 'Уточняется');
                    const rawStartTime = g.start_time ?? g.time_start ?? '';
                    const timeStr = rawStartTime ? escapeHtml(rawStartTime) : '';
                    const rawVenueName = g.venue_name ?? g.venue?.name ?? g.loc_name ?? 'Площадка';
                    const locStr = escapeHtml(rawVenueName);

                    const statusColor = isReserve ? '#e68a1e' : '#2e9e5b';
                    const paidColor = isPaid ? '#2e9e5b' : '#e68a1e';

                    const cardInner = `
                        <div style="font-weight: bold; margin-bottom: 4px; color: inherit;">📅 ${dateStr} ${timeStr}</div>
                        <div style="color: gray; margin-bottom: 6px;">📍 ${locStr}</div>
                        <div style="display: flex; justify-content: space-between; font-size: 12px; font-weight: bold;">
                            <span style="color: ${statusColor}">${statusText}</span>
                            <span style="color: ${paidColor}">${paidText}</span>
                        </div>
                    `;

                    if (!String(rawGameId).trim()) {
                        return `<div class="game-card">${cardInner}</div>`;
                    }

                    return `<a href="index.html?game_id=${gameId}" class="game-card">${cardInner}</a>`;
                }).join('');
            }
        } catch (err) {
            console.error('Failed to load my signups:', err);
            if (myList) {
                myList.className = 'empty-placeholder';
                myList.innerHTML = `
                    <p style="color: #d9534f; font-size: 14px; margin: 0 0 8px;">Не удалось загрузить ваши записи.</p>
                    <p style="color: gray; font-size: 12px; margin: 0;">${escapeHtml(err?.message || '')}</p>
                `;
            }
        } finally {
            isLoading = false;
        }
    });
}