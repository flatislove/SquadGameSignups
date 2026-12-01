import { tg } from '../core/tg.js';
import { apiFetch } from '../core/api.js';
import { escapeHtml } from '../core/ui.js';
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

function formatTimeHm(rawTime) {
    const val = String(rawTime ?? '').trim();
    if (!val || val === '—') return '—';
    const match = val.match(/^(\d{1,2}):(\d{2})(?::\d{2})?/);
    if (match) {
        return `${match[1].padStart(2, '0')}:${match[2]}`;
    }
    return val;
}

function parseNumericAmount(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
    const cleaned = String(raw).replace(/\s+/g, '').replace(',', '.');
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
}

function resolveIdentityKey(item) {
    if (!item || typeof item !== 'object') return '';
    for (const field of ['identity_key', 'id', 'player_id', 'telegram_id', 'user_id']) {
        const val = item[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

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
        data?.balance,
        data?.deposit?.balance,
        data?.deposit?.deposit_balance,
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

function extractVenueName(game, data) {
    const candidates = [
        game?.venue_name,
        game?.venue_title,
        game?.venue?.name,
        game?.venue?.title,
        game?.location_name,
        game?.location_title,
        game?.location?.name,
        game?.location?.title,
        game?.place_name,
        game?.place_title,
        game?.place?.name,
        game?.place?.title,
        game?.loc_name,
        data?.venue_name,
        data?.location_name,
    ];
    for (const val of candidates) {
        const cleaned = String(val ?? '').trim();
        if (cleaned && cleaned.toLowerCase() !== 'место' && cleaned.toLowerCase() !== 'площадка') {
            return cleaned;
        }
    }
    for (const val of candidates) {
        const cleaned = String(val ?? '').trim();
        if (cleaned) return cleaned;
    }
    return 'Место';
}

function extractGroupTitle(game, data) {
    const candidates = [
        data?.chat_title,
        game?.chat_title,
        game?.group_title,
        game?.group?.title,
        game?.group?.name,
        game?.chat?.title,
        game?.chat?.name,
    ];
    for (const val of candidates) {
        const cleaned = String(val ?? '').trim();
        if (cleaned) return cleaned;
    }
    return '';
}

function extractScoreboardLabel(game, data) {
    const sb = data?.scoreboard ?? game?.scoreboard;
    if (sb && typeof sb === 'object') {
        const label = sb.title || sb.name || sb.code || sb.pin || sb.slug || sb.id;
        if (label !== undefined && label !== null && String(label).trim() !== '') {
            return String(label).trim();
        }
    }
    const direct = data?.scoreboard_code ?? game?.scoreboard_code ?? game?.scoreboard_id;
    if (direct !== undefined && direct !== null && String(direct).trim() !== '') {
        return String(direct).trim();
    }
    return '';
}

function extractCurrentScore(game, data) {
    const candidates = [
        data?.current_score,
        game?.current_score,
        game?.score,
        data?.scoreboard?.current_score,
        data?.scoreboard?.score,
        data?.scoreboard?.sets_score,
    ];
    for (const val of candidates) {
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

function normalizeRoster(signupsList, playerLimit) {
    const rawList = Array.isArray(signupsList)
        ? signupsList
            .filter((item) => String(item?.signup_status || item?.status || '').toLowerCase() !== 'cancelled')
            .map((item) => {
                const key = resolveIdentityKey(item);
                return {
                    ...item,
                    id: item?.id ?? (key || undefined),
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
        identityKey: '',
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
            'align-items: center',
            'justify-content: space-between',
            'gap: 8px',
        ].join(';');
        refs.details.insertAdjacentElement('afterend', depositBalanceBar);
    }

    let payFromDepositBtn = document.getElementById('pay-from-deposit-btn');
    if (!payFromDepositBtn && refs.cancel?.parentElement) {
        payFromDepositBtn = document.createElement('button');
        payFromDepositBtn.type = 'button';
        payFromDepositBtn.id = 'pay-from-deposit-btn';
        payFromDepositBtn.className = 'btn-primary action-flex-btn';
        payFromDepositBtn.style.display = 'none';
        payFromDepositBtn.textContent = '💰 Оплатить с депозита';
        refs.cancel.insertAdjacentElement('afterend', payFromDepositBtn);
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

    function emitDepositBalanceUpdated(balanceValue, chatIdValue = null) {
        const numeric = parseNumericAmount(balanceValue);
        const resolvedBalance = numeric !== null ? numeric : balanceValue;
        if (resolvedBalance === null || resolvedBalance === undefined) return;
        const resolvedChatId = chatIdValue ?? currentGameData?.chat_id ?? currentGameData?.group_id ?? null;
        window.dispatchEvent(new CustomEvent('depositBalanceUpdated', {
            detail: {
                chatId: resolvedChatId,
                gameId: currentGameId,
                depositBalance: resolvedBalance,
                source: 'signups',
            },
        }));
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
            if (currentUserId) {
                const tgStr = String(currentUserId);
                if (
                    (p.telegram_id && String(p.telegram_id) === tgStr)
                    || (p.user_id && String(p.user_id) === tgStr)
                    || (p.identity_key && String(p.identity_key) === tgStr)
                ) {
                    return true;
                }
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
            identityKey: resolveIdentityKey(matchedPlayer) || (currentUserId ? String(currentUserId) : ''),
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

        if (payFromDepositBtn) {
            const fee = parseNumericAmount(currentGameData?.entry_fee ?? currentGameData?.price ?? currentGameData?.cost);
            const balance = parseNumericAmount(currentDepositBalance);
            const hasEnoughBalance = fee === null || fee <= 0 || (balance !== null && balance + 1e-9 >= fee);
            const shouldShow = effectivelyRegistered && !currentUserState.isPaid;

            payFromDepositBtn.style.display = shouldShow ? 'block' : 'none';
            payFromDepositBtn.disabled = !shouldShow || !hasEnoughBalance;
            payFromDepositBtn.title = !hasEnoughBalance && balance !== null && fee !== null
                ? `Недостаточно средств на депозите (${balance} из ${fee} ₸)`
                : '';
        }

        if (refs.adminPanel) {
            refs.adminPanel.style.display = data.is_admin ? 'block' : 'none';
        }
    }

    async function runSignupMutation(requestFn, errorFallback, notifyBalance = false) {
        setBusySpinner(true);
        try {
            const result = await requestFn();
            await loadData();
            if (notifyBalance) {
                const fromRes = extractDepositBalance(result);
                const nextBal = fromRes !== null ? fromRes : currentDepositBalance;
                if (nextBal !== null && nextBal !== undefined) {
                    currentDepositBalance = nextBal;
                    renderDepositBalanceBar(currentDepositBalance);
                    emitDepositBalanceUpdated(currentDepositBalance);
                }
            }
        } catch (err) {
            console.error(errorFallback, err);
            const msg = err?.data?.detail || err?.message || errorFallback;
            showSignupsNotice(msg, true);
        } finally {
            setBusySpinner(false);
        }
    }

    if (payFromDepositBtn) {
        payFromDepositBtn.onclick = async () => {
            const activeId = resolveAnnouncementGameId() || currentGameId;
            if (!activeId || payFromDepositBtn.disabled) return;
            payFromDepositBtn.disabled = true;
            try {
                await runSignupMutation(
                    () => apiFetch('/api/signups/pay-from-deposit', {
                        method: 'POST',
                        body: JSON.stringify({
                            game_id: activeId,
                            signup_id: currentUserState.signupId || undefined,
                            player_id: currentUserState.identityKey || undefined,
                        }),
                    }),
                    'Недостаточно средств на депозите',
                    true
                );
            } finally {
                payFromDepositBtn.disabled = false;
            }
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
                    'Не удалось записаться на матч',
                    true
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
                    'Не удалось отменить запись',
                    true
                );
            } finally {
                refs.cancel.disabled = false;
            }
        };
    }

    function createPlayerRow(player, indexLabel, isAdmin, showPayButton = true) {
        const item = document.createElement('div');
        item.className = 'player-item';

        const rowKey = resolveIdentityKey(player);
        const displayName = formatPlayerDisplayName(player.user_name || player.name);
        const paid = isItemPaid(player);
        const paidClass = paid ? 'player-name-paid' : 'player-name-unpaid';

        const payBtnHtml = (isAdmin && showPayButton)
            ? `<button type="button" class="btn-secondary btn-sm toggle-pay" data-id="${escapeHtml(rowKey)}" data-paid="${!paid}" title="Отметить / снять оплату как администратор">${paid ? '↩️' : '💳'}</button>`
            : '';

        const adminHtml = isAdmin
            ? `<div style="display: flex; gap: 4px; flex-shrink: 0;">
                ${payBtnHtml}
                <button type="button" class="btn-danger btn-sm remove-signup" data-id="${escapeHtml(rowKey)}" title="Удалить из списка">🗑</button>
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

    function appendRosterGroup(container, titleText, playersList, prefix, isAdmin, withDivider = false, showPayButton = true) {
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
            container.appendChild(createPlayerRow(player, `${prefix}${idx + 1}`, isAdmin, showPayButton));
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

        appendRosterGroup(refs.players, 'Основной состав', roster.main, '#', Boolean(data.is_admin), false, true);
        appendRosterGroup(refs.players, 'Резерв', roster.reserve, 'Р', Boolean(data.is_admin), true, false);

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
                const playerObj = allSignups.find((p) => resolveIdentityKey(p) === signupId) || null;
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
                        'Не удалось удалить участника',
                        refundToDeposit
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
            if (payFromDepositBtn) payFromDepositBtn.style.display = 'none';
            if (refs.players) refs.players.innerHTML = '';
            if (refs.totalCount) refs.totalCount.textContent = '0';
            if (refs.maxCount) refs.maxCount.textContent = '0';
            return;
        }

        try {
            const data = await apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`);
            const game = data.game || {};
            currentGameData = game;

            const rawMapLink = game.map_link ?? game.venue?.map_link ?? game.location?.map_link ?? game.loc_link;
            const link = safeUrl(rawMapLink);
            const venueName = escapeHtml(extractVenueName(game, data));
            const groupTitle = extractGroupTitle(game, data);
            const scoreboardLabel = extractScoreboardLabel(game, data);
            const currentScore = extractCurrentScore(game, data);
            const playerLimit = getEffectivePlayerLimit(data);
            const roster = normalizeRoster(data.signups, playerLimit);

            const startTime = formatTimeHm(game.start_time ?? game.time_start);
            const endTime = formatTimeHm(game.end_time ?? game.time_end);
            const priceLabel = formatPriceLabel(game.price ?? game.cost);
            const organizerName = game.organizer_name ?? game.org_name ?? '—';

            let depositBalance = extractDepositBalance(data);
            const chatId = game.chat_id ?? game.group_id ?? data?.chat_id ?? null;
            if (depositBalance === null && chatId) {
                for (const path of [
                    `/api/payments/deposit?chat_id=${encodeURIComponent(chatId)}`,
                    `/api/deposits?chat_id=${encodeURIComponent(chatId)}`,
                ]) {
                    try {
                        const depRes = await apiFetch(path);
                        const val = depRes?.balance ?? depRes?.deposit_balance ?? null;
                        if (val !== null && val !== undefined && val !== '') {
                            depositBalance = val;
                            break;
                        }
                    } catch (_) {}
                }
            }
            currentDepositBalance = depositBalance;

            if (refs.details) {
                const locationHtml = link
                    ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" style="color: inherit; text-decoration: none; border-bottom: 1px dotted currentColor; padding-bottom: 1px;">${venueName} ↗</a>`
                    : venueName;
                const extraParts = [];
                if (groupTitle) extraParts.push(`<b>👥</b> ${escapeHtml(groupTitle)}`);
                if (scoreboardLabel) extraParts.push(`<b>📺</b> ${escapeHtml(scoreboardLabel)}`);
                if (currentScore) extraParts.push(`<b>🏐</b> ${escapeHtml(currentScore)}`);

                refs.details.innerHTML = `
                    <div style="margin-bottom: 4px;"><b>📅</b> ${escapeHtml(game.date || '—')} (${escapeHtml(startTime)}–${escapeHtml(endTime)})</div>
                    <div style="margin-bottom: 4px;"><b>📍</b> ${locationHtml}</div>
                    <div style="margin-bottom: ${extraParts.length ? '4px' : '0'};"><b>💰</b> ${escapeHtml(priceLabel)} &nbsp;•&nbsp; <b>👤</b> ${escapeHtml(organizerName)}</div>
                    ${extraParts.length ? `<div>${extraParts.join(' &nbsp;•&nbsp; ')}</div>` : ''}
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
        }
    }

    if (!window.__signupDepositSyncBound) {
        window.__signupDepositSyncBound = true;
        window.addEventListener('depositBalanceUpdated', async (event) => {
            if (event?.detail?.source === 'signups') return;
            if (event?.detail?.depositBalance !== undefined && event?.detail?.depositBalance !== null) {
                currentDepositBalance = event.detail.depositBalance;
                renderDepositBalanceBar(currentDepositBalance);
            }
            if (resolveAnnouncementGameId() || currentGameId) {
                await loadData();
            }
        });
        window.addEventListener('gameStateRefreshNeeded', async () => {
            if (resolveAnnouncementGameId() || currentGameId) {
                await loadData();
            }
        });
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