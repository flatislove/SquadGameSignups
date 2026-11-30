import { tg } from '../core/tg.js';
import { apiFetch } from '../core/api.js';
import { escapeHtml, openModal } from '../core/ui.js';
import { CONFIG } from '../core/config.js';
import {
    safeUrl,
    formatPlayerDisplayName,
    formatPriceLabel,
    formatDepositBalanceLabel,
    resolveAnnouncementGameId,
    setBusySpinner,
    showSignupsNotice,
    buildReceiptTargetUrl,
    openPlayerInfoPopup,
    askRemovePlayerRefundChoice,
    bindReceiptModalHandlers,
} from './signups-modals.js';

const DEFAULT_PLAYER_LIMIT = CONFIG.DEFAULT_PLAYER_LIMIT;

function getItemSlotStatus(item) {
    const raw = String(item?.signup_status || item?.status || '').trim().toLowerCase();
    if (raw === 'confirmed' || raw === 'main') return 'main';
    if (raw === 'reserve') return 'reserve';
    return '';
}

function isItemPaid(item) {
    const paymentStatus = String(item?.payment_status || '').trim().toLowerCase();
    if (paymentStatus) return paymentStatus === 'approved';
    return Boolean(item?.is_paid);
}

function getEffectivePlayerLimit(data) {
    const rawLimit = Number(
        data?.player_limit ?? data?.max_players ?? data?.game?.player_limit ?? data?.game?.max_players ?? DEFAULT_PLAYER_LIMIT
    );
    return Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : DEFAULT_PLAYER_LIMIT;
}

function extractDepositBalance(data) {
    const candidates = [
        data?.deposit_balance,
        data?.group_deposit_balance,
        data?.deposit?.balance,
        data?.game?.deposit_balance,
        data?.game?.group_deposit_balance,
    ];
    for (const val of candidates) {
        if (val !== undefined && val !== null && val !== '') {
            return val;
        }
    }
    return null;
}

function normalizeRoster(signupsList, playerLimit) {
    const rawList = Array.isArray(signupsList)
        ? signupsList.filter((item) => String(item?.signup_status || item?.status || '').toLowerCase() !== 'cancelled')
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

export async function initSignups() {
    const refs = {
        details: document.getElementById('game-details'),
        status: document.getElementById('status-container'),
        statusText: document.getElementById('status-text'),
        payment: document.getElementById('payment-text'),
        action: document.getElementById('action-btn'),
        cancel: document.getElementById('cancel-btn'),
        confirmPaymentBtn: document.getElementById('confirm-payment-btn'),
        totalCount: document.getElementById('total-count'),
        maxCount: document.getElementById('max-count'),
        players: document.getElementById('players-container'),
        adminPanel: document.getElementById('admin-panel-container'),
        receiptModal: document.getElementById('receiptModal'),
        receiptFileInput: document.getElementById('receiptFileInput'),
        submitReceiptBtn: document.getElementById('submit-receipt-btn'),
        closeReceiptModalBtn: document.getElementById('close-receipt-modal'),
    };

    if (refs.confirmPaymentBtn) {
        refs.confirmPaymentBtn.style.display = 'none';
    }
    if (refs.adminPanel) {
        refs.adminPanel.style.display = 'none';
    }

    let gameId = resolveAnnouncementGameId();
    let currentGameId = gameId;
    let currentGameData = null;
    let currentDepositBalance = null;
    let currentUserState = {
        status: 'not_registered',
        isPaid: false,
        signupId: null,
    };

    let depositBalanceBar = document.getElementById('game-deposit-balance-bar');
    if (!depositBalanceBar && refs.details?.parentElement) {
        depositBalanceBar = document.createElement('div');
        depositBalanceBar.id = 'game-deposit-balance-bar';
        depositBalanceBar.style.cssText = [
            'display: none',
            'margin-top: -8px',
            'margin-bottom: 14px',
            'padding: 10px 14px',
            'border-radius: 10px',
            'background: var(--tg-theme-secondary-bg-color, rgba(255, 255, 255, 0.06))',
            'font-size: 13px',
            'display: flex',
            'align-items: center',
            'justify-content: space-between',
            'gap: 8px',
        ].join(';');
        refs.details.insertAdjacentElement('afterend', depositBalanceBar);
    }

    let adminDepositPayBtn = document.getElementById('admin-pay-from-deposit-btn');
    if (!adminDepositPayBtn && refs.adminPanel) {
        adminDepositPayBtn = document.createElement('button');
        adminDepositPayBtn.type = 'button';
        adminDepositPayBtn.id = 'admin-pay-from-deposit-btn';
        adminDepositPayBtn.className = 'btn-primary';
        adminDepositPayBtn.style.cssText = 'width: 100%; padding: 8px; margin-top: 8px; display: none;';
        adminDepositPayBtn.textContent = '💰 Оплатить с депозита';
        refs.adminPanel.appendChild(adminDepositPayBtn);
    }

    let paymentIconBtn = document.getElementById('header-payment-icon-btn');
    if (!paymentIconBtn && refs.cancel?.parentElement) {
        paymentIconBtn = document.createElement('button');
        paymentIconBtn.type = 'button';
        paymentIconBtn.id = 'header-payment-icon-btn';
        paymentIconBtn.title = 'Статус оплаты';
        paymentIconBtn.style.cssText = [
            'flex: 0 0 46px',
            'width: 46px',
            'height: 42px',
            'padding: 0',
            'margin-top: 0',
            'display: inline-flex',
            'align-items: center',
            'justify-content: center',
            'font-size: 18px',
            'border-radius: 8px',
        ].join(';');
        refs.cancel.parentElement.appendChild(paymentIconBtn);
    }

    function renderDepositBalanceBar(balanceValue) {
        if (!depositBalanceBar) return;
        if (balanceValue === null || balanceValue === undefined) {
            depositBalanceBar.style.display = 'none';
            return;
        }
        depositBalanceBar.style.display = 'flex';
        depositBalanceBar.innerHTML = `
            <span>💰 Остаток на депозите</span>
            <b>${escapeHtml(formatDepositBalanceLabel(balanceValue))}</b>
        `;
    }

    function syncPaymentIcon() {
        if (!paymentIconBtn) return;

        const isRegistered = currentUserState.status !== 'not_registered';
        const isPaid = Boolean(currentUserState.isPaid);

        paymentIconBtn.style.display = 'inline-flex';
        paymentIconBtn.textContent = '💳';

        if (!isRegistered) {
            paymentIconBtn.disabled = true;
            paymentIconBtn.style.backgroundColor = '#555b64';
            paymentIconBtn.style.color = '#d0d5dd';
            paymentIconBtn.style.opacity = '0.55';
            paymentIconBtn.style.cursor = 'not-allowed';
            paymentIconBtn.title = 'Сначала запишитесь на матч';
            return;
        }

        if (isPaid) {
            paymentIconBtn.disabled = true;
            paymentIconBtn.style.backgroundColor = '#2e9e5b';
            paymentIconBtn.style.color = '#ffffff';
            paymentIconBtn.style.opacity = '1';
            paymentIconBtn.style.cursor = 'default';
            paymentIconBtn.title = 'Оплачено';
        } else {
            paymentIconBtn.disabled = false;
            paymentIconBtn.style.backgroundColor = '#e68a1e';
            paymentIconBtn.style.color = '#ffffff';
            paymentIconBtn.style.opacity = '1';
            paymentIconBtn.style.cursor = 'pointer';
            paymentIconBtn.title = 'Загрузить чек для подтверждения оплаты';
        }
    }

    function syncUserStatusAndActions(data) {
        const playerLimit = getEffectivePlayerLimit(data);
        const roster = normalizeRoster(data?.signups, playerLimit);
        const totalSigned = roster.main.length + roster.reserve.length;
        const freeSlots = Math.max(0, playerLimit - totalSigned);

        const rawStatus = String(data?.signup_status || data?.status || 'not_registered').toLowerCase();
        const isRegistered = rawStatus !== 'not_registered';

        const currentUserId = tg?.initDataUnsafe?.user?.id || window.Telegram?.WebApp?.initDataUnsafe?.user?.id;
        const currentUsername = String(
            tg?.initDataUnsafe?.user?.username || window.Telegram?.WebApp?.initDataUnsafe?.user?.username || ''
        ).replace(/^@+/, '').toLowerCase();

        const matchedPlayer = [...roster.main, ...roster.reserve].find((p) => {
            if (currentUserId && p.telegram_id && String(p.telegram_id) === String(currentUserId)) {
                return true;
            }
            const pUname = String(p.telegram_username || '').replace(/^@+/, '').toLowerCase();
            if (currentUsername && pUname && pUname === currentUsername) {
                return true;
            }
            return Boolean(p.is_current_user);
        });

        const matchedSlot = matchedPlayer ? getItemSlotStatus(matchedPlayer) : '';
        const resolvedStatus = matchedSlot
            || (rawStatus === 'reserve' ? 'reserve' : (isRegistered ? 'main' : 'not_registered'));
        const resolvedIsPaid = matchedPlayer ? isItemPaid(matchedPlayer) : isItemPaid(data);

        currentUserState = {
            status: isRegistered || Boolean(matchedPlayer) ? resolvedStatus : 'not_registered',
            isPaid: (isRegistered || Boolean(matchedPlayer)) ? resolvedIsPaid : false,
            signupId: matchedPlayer?.id || data?.signup_id || null,
        };

        const effectivelyRegistered = currentUserState.status !== 'not_registered';

        if (refs.status) refs.status.style.display = 'block';

        if (!effectivelyRegistered) {
            if (refs.statusText) {
                refs.statusText.textContent = `Количество свободных слотов: ${freeSlots}`;
            }
            if (refs.payment) {
                refs.payment.innerHTML = '';
                refs.payment.style.display = 'none';
            }
        } else {
            const listLabel = currentUserState.status === 'reserve' ? 'Резерв' : 'Основной список';
            const badgeText = currentUserState.isPaid ? 'Оплачено' : 'Не оплачено';
            const badgeBg = currentUserState.isPaid ? '#2e9e5b' : '#e68a1e';

            if (refs.statusText) {
                refs.statusText.textContent = `Вы записаны: ${listLabel}`;
            }
            if (refs.payment) {
                refs.payment.style.display = 'inline-block';
                refs.payment.innerHTML = `<span style="display:inline-block;padding:3px 9px;border-radius:999px;font-size:12px;font-weight:700;color:#fff;background:${badgeBg};">${escapeHtml(badgeText)}</span>`;
            }
        }

        if (refs.action) {
            refs.action.style.display = effectivelyRegistered ? 'none' : 'block';
            refs.action.textContent = 'Записаться';
        }
        if (refs.cancel) {
            refs.cancel.style.display = effectivelyRegistered ? 'block' : 'none';
            refs.cancel.textContent = 'Отменить запись';
        }

        if (refs.adminPanel) {
            refs.adminPanel.style.display = data.is_admin ? 'block' : 'none';
        }
        if (adminDepositPayBtn) {
            const hasUnpaidPlayer = [...roster.main, ...roster.reserve].some((p) => !isItemPaid(p));
            const fee = Number(currentGameData?.price ?? currentGameData?.cost ?? 0);
            const balance = Number(currentDepositBalance ?? 0);
            const canPay = Boolean(data.is_admin) && hasUnpaidPlayer && (!Number.isFinite(fee) || fee <= 0 || balance >= fee);
            adminDepositPayBtn.style.display = data.is_admin ? 'block' : 'none';
            adminDepositPayBtn.disabled = !canPay;
        }

        syncPaymentIcon();
    }

    async function runSignupMutation(requestFn, errorFallback) {
        setBusySpinner(true);
        try {
            await requestFn();
            await loadData();
        } catch (err) {
            console.error(errorFallback, err);
            showSignupsNotice(err?.message || errorFallback, true);
        } finally {
            setBusySpinner(false);
        }
    }

    if (adminDepositPayBtn) {
        adminDepositPayBtn.onclick = async () => {
            const activeId = resolveAnnouncementGameId() || currentGameId;
            if (!activeId || adminDepositPayBtn.disabled) return;
            adminDepositPayBtn.disabled = true;
            try {
                await runSignupMutation(
                    () => apiFetch('/api/signups/admin-pay-deposit', {
                        method: 'POST',
                        body: JSON.stringify({ game_id: activeId }),
                    }),
                    'Не удалось провести оплату с депозита'
                );
            } finally {
                adminDepositPayBtn.disabled = false;
            }
        };
    }

    if (paymentIconBtn) {
        paymentIconBtn.onclick = () => {
            if (paymentIconBtn.disabled || currentUserState.status === 'not_registered' || currentUserState.isPaid) {
                return;
            }
            openModal(refs.receiptModal);
        };
    }

    if (refs.action) {
        refs.action.onclick = async () => {
            const activeId = resolveAnnouncementGameId() || currentGameId;
            if (!activeId || refs.action.disabled) return;
            currentGameId = activeId;
            refs.action.disabled = true;
            try {
                await runSignupMutation(
                    () => apiFetch('/api/signups', {
                        method: 'POST',
                        body: JSON.stringify({ game_id: activeId }),
                    }),
                    'Не удалось записаться на матч'
                );
            } finally {
                refs.action.disabled = false;
            }
        };
    }

    if (refs.cancel) {
        refs.cancel.onclick = async () => {
            const activeId = resolveAnnouncementGameId() || currentGameId;
            if (!activeId || refs.cancel.disabled) return;
            currentGameId = activeId;
            refs.cancel.disabled = true;
            try {
                await runSignupMutation(
                    () => apiFetch(`/api/signups?game_id=${encodeURIComponent(activeId)}`, { method: 'DELETE' }),
                    'Не удалось отменить запись'
                );
            } finally {
                refs.cancel.disabled = false;
            }
        };
    }

    function createPlayerRow(player, indexLabel, isAdmin) {
        const item = document.createElement('div');
        item.className = 'player-item';

        const displayName = formatPlayerDisplayName(player.user_name || player.name);
        const paid = isItemPaid(player);
        const paidClass = paid ? 'player-name-paid' : 'player-name-unpaid';

        const adminHtml = isAdmin
            ? `<div style="display: flex; gap: 4px; flex-shrink: 0;">
                <button type="button" class="btn-secondary btn-sm toggle-pay" data-id="${escapeHtml(player.id)}" data-paid="${!paid}" title="Отметить / снять оплату как администратор">${paid ? '↩️' : '💳'}</button>
                <button type="button" class="btn-danger btn-sm remove-signup" data-id="${escapeHtml(player.id)}" title="Удалить из списка">🗑</button>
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

    function appendRosterGroup(container, titleText, playersList, prefix, isAdmin, withDivider = false) {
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
            container.appendChild(createPlayerRow(player, `${prefix}${idx + 1}`, isAdmin));
        });
    }

    function renderPlayers(data) {
        if (!refs.players) return;
        refs.players.innerHTML = '';

        const playerLimit = getEffectivePlayerLimit(data);
        const roster = normalizeRoster(data?.signups, playerLimit);
        const allSignups = [...roster.main, ...roster.reserve];

        if (roster.main.length === 0 && roster.reserve.length === 0) {
            refs.players.innerHTML = '<div style="color: gray; font-size: 13px;">Пока никто не записался.</div>';
            return;
        }

        appendRosterGroup(refs.players, 'Основной состав', roster.main, '#', Boolean(data.is_admin), false);
        appendRosterGroup(refs.players, 'Резерв', roster.reserve, 'Р', Boolean(data.is_admin), true);

        refs.players.querySelectorAll('.toggle-pay').forEach((btn) => {
            btn.onclick = async () => {
                if (btn.disabled) return;
                const signupId = String(btn.dataset.id || '').trim();
                if (!signupId) return;
                const targetIsPaid = btn.dataset.paid === 'true';
                btn.disabled = true;
                try {
                    await runSignupMutation(
                        () => apiFetch(`/api/signups/${encodeURIComponent(signupId)}/pay`, {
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

        refs.players.querySelectorAll('.remove-signup').forEach((btn) => {
            btn.onclick = async () => {
                if (btn.disabled) return;
                const signupId = String(btn.dataset.id || '').trim();
                if (!signupId) return;
                const playerObj = allSignups.find((p) => String(p.id) === signupId) || null;
                const choice = await askRemovePlayerRefundChoice(playerObj);
                if (!choice) return;

                const refundToDeposit = choice === 'refund';
                btn.disabled = true;
                try {
                    await runSignupMutation(
                        () => apiFetch(
                            `/api/signups/${encodeURIComponent(signupId)}/admin-remove?refund_to_deposit=${refundToDeposit ? 'true' : 'false'}`,
                            {
                                method: 'DELETE',
                                body: JSON.stringify({
                                    refund_to_deposit: refundToDeposit,
                                    return_to_deposit: refundToDeposit,
                                }),
                            }
                        ),
                        'Не удалось удалить участника'
                    );
                } finally {
                    btn.disabled = false;
                }
            };
        });
    }

    async function loadData() {
        gameId = resolveAnnouncementGameId();
        currentGameId = gameId;

        if (!gameId) {
            if (refs.details) {
                refs.details.textContent = 'ℹ️ Чтобы открыть матч, нажмите кнопку «Запись» под анонсом в группе.';
            }
            renderDepositBalanceBar(null);
            if (refs.status) refs.status.style.display = 'none';
            if (refs.action) refs.action.style.display = 'none';
            if (refs.cancel) refs.cancel.style.display = 'none';
            if (paymentIconBtn) paymentIconBtn.style.display = 'none';
            if (refs.players) refs.players.innerHTML = '';
            if (refs.totalCount) refs.totalCount.textContent = '0';
            if (refs.maxCount) refs.maxCount.textContent = '0';
            return;
        }

        try {
            const data = await apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`);
            const game = data.game || {};
            currentGameData = game;

            const rawMapLink = game.map_link ?? game.venue?.map_link ?? game.loc_link;
            const link = safeUrl(rawMapLink);
            const rawVenueName = game.venue_name ?? game.venue?.name ?? game.loc_name;
            const venueName = escapeHtml(rawVenueName || 'Место');
            const playerLimit = getEffectivePlayerLimit(data);
            const roster = normalizeRoster(data.signups, playerLimit);

            const startTime = game.start_time ?? game.time_start ?? '—';
            const endTime = game.end_time ?? game.time_end ?? '—';
            const priceLabel = formatPriceLabel(game.price ?? game.cost);
            const organizerName = game.organizer_name ?? game.org_name ?? '—';

            let depositBalance = extractDepositBalance(data);
            const chatId = game.chat_id ?? game.group_id ?? data?.chat_id ?? null;
            if (depositBalance === null && chatId) {
                try {
                    const depRes = await apiFetch(`/api/deposits?chat_id=${encodeURIComponent(chatId)}`);
                    depositBalance = depRes?.balance ?? depRes?.deposit_balance ?? null;
                } catch (_) {}
            }
            currentDepositBalance = depositBalance;

            if (refs.details) {
                const locationHtml = link
                    ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" style="color: inherit; text-decoration: none; border-bottom: 1px dotted currentColor; padding-bottom: 1px;">${venueName} ↗</a>`
                    : venueName;

                refs.details.innerHTML = `
                    <div style="margin-bottom: 4px;"><b>📅</b> ${escapeHtml(game.date || '—')} (${escapeHtml(startTime)}–${escapeHtml(endTime)})</div>
                    <div style="margin-bottom: 4px;"><b>📍 Место:</b> ${locationHtml}</div>
                    <div><b>💰</b> ${escapeHtml(priceLabel)} &nbsp;•&nbsp; <b>👤</b> ${escapeHtml(organizerName)}</div>
                `;
            }

            renderDepositBalanceBar(currentDepositBalance);

            if (refs.totalCount) {
                refs.totalCount.textContent = String(roster.main.length + roster.reserve.length);
            }
            if (refs.maxCount) {
                refs.maxCount.textContent = String(playerLimit);
            }

            syncUserStatusAndActions(data);
            renderPlayers(data);
        } catch (e) {
            console.error('Ошибка загрузки статуса записи:', e);
            if (refs.details) {
                refs.details.textContent = `❌ Ошибка загрузки состава: ${e?.message || 'неизвестная ошибка'}`;
            }
            renderDepositBalanceBar(null);
            if (refs.players) refs.players.innerHTML = '';
            syncPaymentIcon();
        }
    }

    bindReceiptModalHandlers(
        refs,
        () => resolveAnnouncementGameId() || currentGameId,
        (res) => {
            window.location.href = buildReceiptTargetUrl(res);
        }
    );

    setBusySpinner(true);
    try {
        await loadData();
    } finally {
        setBusySpinner(false);
    }
}