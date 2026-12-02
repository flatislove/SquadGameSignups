import { apiFetch } from '../../core/api.js';
import { escapeHtml } from '../../core/ui.js';
import { CONFIG } from '../../core/config.js';
import {
    formatPlayerDisplayName,
    openPlayerInfoPopup,
    askRemovePlayerRefundChoice,
} from './signups-modals.js';

const DEFAULT_PLAYER_LIMIT = CONFIG.DEFAULT_PLAYER_LIMIT;

export function resolveSignupRowId(item) {
    if (!item || typeof item !== 'object') return '';
    for (const field of ['signup_id', 'id']) {
        const val = item[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

export function resolvePlayerKey(item) {
    if (!item || typeof item !== 'object') return '';
    for (const field of ['player_id', 'identity_key', 'telegram_id', 'user_id', 'id']) {
        const val = item[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

export function resolveIdentityKey(item) {
    if (!item || typeof item !== 'object') return '';
    for (const field of ['identity_key', 'id', 'player_id', 'telegram_id', 'user_id']) {
        const val = item[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

export function getItemSlotStatus(item) {
    const raw = String(item?.signup_status || item?.status || '').trim().toLowerCase();
    if (raw === 'confirmed' || raw === 'main') return 'main';
    if (raw === 'reserve') return 'reserve';
    return '';
}

export function isItemPaid(item) {
    const paymentStatus = String(item?.payment_status || '').trim().toLowerCase();
    if (paymentStatus) return paymentStatus === 'approved';
    return Boolean(item?.is_paid);
}

export function getEffectivePlayerLimit(data) {
    const rawLimit = Number(
        data?.player_limit ?? data?.max_players ?? data?.game?.player_limit ?? data?.game?.max_players ?? DEFAULT_PLAYER_LIMIT
    );
    return Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : DEFAULT_PLAYER_LIMIT;
}

export function normalizeRoster(signupsList, playerLimit) {
    const rawList = Array.isArray(signupsList)
        ? signupsList
            .filter((item) => String(item?.signup_status || item?.status || '').toLowerCase() !== 'cancelled')
            .map((item) => {
                const key = resolveIdentityKey(item);
                const signupId = resolveSignupRowId(item);
                return {
                    ...item,
                    id: signupId || item?.id || (key || undefined),
                    signup_id: signupId || item?.signup_id || null,
                    identity_key: key || item?.identity_key || '',
                };
            })
        : [];
    const limit = Number.isFinite(Number(playerLimit)) && Number(playerLimit) > 0
        ? Number(playerLimit)
        : rawList.length;

    const explicitlyMain = rawList.filter((item) => getItemSlotStatus(item) === 'main');
    const explicitlyReserve = rawList.filter((item) => getItemSlotStatus(item) === 'reserve');
    const otherItems = rawList.filter((item) => !getItemSlotStatus(item));

    const mainList = [...explicitlyMain];
    const reserveList = [...explicitlyReserve];

    for (const item of otherItems) {
        if (mainList.length < limit) {
            mainList.push({ ...item, status: 'main', signup_status: 'confirmed' });
        } else {
            reserveList.push({ ...item, status: 'reserve', signup_status: 'reserve' });
        }
    }

    while (mainList.length < limit && reserveList.length > 0) {
        const promoted = reserveList.shift();
        mainList.push({ ...promoted, status: 'main', signup_status: 'confirmed' });
    }

    return {
        main: mainList.map((p) => ({ ...p, status: 'main', signup_status: 'confirmed' })),
        reserve: reserveList.map((p) => ({ ...p, status: 'reserve', signup_status: 'reserve' })),
    };
}

function createPlayerRow(player, indexLabel, isAdmin, slotStatus, showPayButton = true) {
    const item = document.createElement('div');
    item.className = 'player-item';

    const isMain = slotStatus === 'main';
    const signupRowId = resolveSignupRowId(player) || resolveIdentityKey(player);
    const displayName = formatPlayerDisplayName(player.user_name || player.name);
    const paid = isMain && isItemPaid(player);
    const paidClass = isMain
        ? (paid ? 'player-name-paid' : 'player-name-unpaid')
        : '';

    const payBtnHtml = (isAdmin && isMain && showPayButton)
        ? `<button type="button" class="btn-secondary btn-sm toggle-pay" data-id="${escapeHtml(signupRowId)}" data-paid="${!paid}" title="Отметить / снять оплату как администратор">${paid ? '↩️' : '💳'}</button>`
        : '';

    const adminHtml = isAdmin
        ? `<div style="display: flex; gap: 4px; flex-shrink: 0;">
            ${payBtnHtml}
            <button type="button" class="btn-danger btn-sm remove-signup" data-id="${escapeHtml(signupRowId)}" title="Удалить из списка">🗑</button>
        </div>`
        : '';

    item.innerHTML = `
        <div class="player-info">
            <span style="min-width: 28px; color: gray;">${escapeHtml(indexLabel)}</span>
            <button type="button" class="player-name-trigger ${paidClass}" style="background: none; border: none; padding: 0; margin: 0; width: auto; text-align: left; font-size: 14px; cursor: pointer; text-decoration: none;">
                ${escapeHtml(displayName)}
            </button>
        </div>
        ${adminHtml}
    `;

    const nameBtn = item.querySelector('.player-name-trigger');
    if (nameBtn) {
        nameBtn.onclick = () => openPlayerInfoPopup(player);
    }

    return item;
}

function appendRosterGroup(container, titleText, playersList, prefix, isAdmin, slotStatus, withDivider = false, showPayButton = true) {
    if (!playersList.length) return;

    if (withDivider) {
        const divider = document.createElement('div');
        divider.style.cssText = 'display: flex; align-items: center; gap: 10px; margin: 14px 0 10px; color: gray; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px;';
        divider.innerHTML = `
            <span style="flex: 1; height: 1px; background: rgba(128, 128, 128, 0.35);"></span>
            <span>${escapeHtml(titleText)}</span>
            <span style="flex: 1; height: 1px; background: rgba(128, 128, 128, 0.35);"></span>
        `;
        container.appendChild(divider);
    } else {
        const heading = document.createElement('div');
        heading.style.cssText = 'font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; color: gray; margin: 6px 0 8px;';
        heading.textContent = titleText;
        container.appendChild(heading);
    }

    playersList.forEach((player, idx) => {
        container.appendChild(createPlayerRow(player, `${prefix}${idx + 1}`, isAdmin, slotStatus, showPayButton));
    });
}

export function renderRosterSection({
    container,
    data,
    getGameId,
    runSignupMutation,
}) {
    if (!container) return;
    container.innerHTML = '';

    const safeData = data && typeof data === 'object' ? data : {};
    const isAdmin = Boolean(safeData.is_admin);
    const playerLimit = getEffectivePlayerLimit(safeData);
    const roster = normalizeRoster(safeData.signups, playerLimit);
    const allSignups = [...roster.main, ...roster.reserve];

    if (roster.main.length === 0 && roster.reserve.length === 0) {
        container.innerHTML = '<div style="color: gray; font-size: 13px;">Пока никто не записался.</div>';
        return;
    }

    appendRosterGroup(container, 'Основной состав', roster.main, '#', isAdmin, 'main', false, true);
    appendRosterGroup(container, 'Резерв', roster.reserve, 'Р', isAdmin, 'reserve', true, false);

    container.querySelectorAll('.toggle-pay').forEach((btn) => {
        btn.onclick = async () => {
            if (btn.disabled) return;
            const rowId = String(btn.dataset.id || '').trim();
            if (!rowId) return;
            const playerObj = allSignups.find(
                (p) => resolveSignupRowId(p) === rowId || resolveIdentityKey(p) === rowId
            ) || null;
            const targetSignupId = resolveSignupRowId(playerObj) || rowId;
            const targetIsPaid = btn.dataset.paid === 'true';
            btn.disabled = true;
            try {
                await runSignupMutation(
                    () => apiFetch(`/api/signups/${encodeURIComponent(targetSignupId)}/pay`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                            is_paid: targetIsPaid,
                            payment_status: targetIsPaid ? 'approved' : 'unpaid',
                            paid_by_admin: true,
                        }),
                    }),
                    'Не удалось обновить статус оплаты'
                );
            } finally {
                btn.disabled = false;
            }
        };
    });

    container.querySelectorAll('.remove-signup').forEach((btn) => {
        btn.onclick = async () => {
            if (btn.disabled) return;
            const rowId = String(btn.dataset.id || '').trim();
            if (!rowId) return;
            const playerObj = allSignups.find(
                (p) => resolveSignupRowId(p) === rowId || resolveIdentityKey(p) === rowId
            ) || null;
            const choice = await askRemovePlayerRefundChoice(playerObj);
            if (!choice) return;

            const refundToDeposit = choice === 'refund';
            const activeGameId = typeof getGameId === 'function' ? getGameId() : null;
            const targetSignupId = resolveSignupRowId(playerObj) || rowId;
            const targetPlayerKey = resolvePlayerKey(playerObj) || '';

            const query = new URLSearchParams({
                refund_to_deposit: refundToDeposit ? 'true' : 'false',
            });
            if (activeGameId) query.set('game_id', String(activeGameId));
            if (targetPlayerKey) query.set('player_id', targetPlayerKey);

            btn.disabled = true;
            try {
                await runSignupMutation(
                    () => apiFetch(
                        `/api/signups/${encodeURIComponent(targetSignupId)}/admin-remove?${query.toString()}`,
                        {
                            method: 'DELETE',
                            body: JSON.stringify({
                                game_id: activeGameId || null,
                                player_id: targetPlayerKey || null,
                                refund_to_deposit: refundToDeposit,
                                return_to_deposit: refundToDeposit,
                            }),
                        }
                    ),
                    'Не удалось удалить участника',
                    refundToDeposit
                );
            } finally {
                btn.disabled = false;
            }
        };
    });
}