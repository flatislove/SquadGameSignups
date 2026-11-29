import { tg } from '../core/tg.js';
import { apiFetch } from '../core/api.js';

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function safeUrl(url) {
    const raw = String(url ?? '').trim();
    return /^https?:\/\//i.test(raw) ? raw : '';
}

function formatPlayerDisplayName(rawName) {
    const cleaned = String(rawName ?? '').trim();
    if (!cleaned || /^\d+$/.test(cleaned)) {
        return 'Участник';
    }
    return cleaned;
}

function formatUsername(rawUsername) {
    const cleaned = String(rawUsername ?? '').trim().replace(/^@+/, '');
    return cleaned ? `@${cleaned}` : 'Не указан';
}

function formatPriceLabel(rawPrice) {
    if (rawPrice === null || rawPrice === undefined || rawPrice === '') {
        return '—';
    }
    const num = Number(String(rawPrice).replace(',', '.').trim());
    if (Number.isFinite(num)) {
        if (num <= 0) return 'Бесплатно';
        return `${Number.isInteger(num) ? num : num} ₸`;
    }
    return String(rawPrice).trim() || '—';
}

function parseGameIdFromValue(rawVal) {
    if (!rawVal || typeof rawVal !== 'string') return '';
    const trimmed = rawVal.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('game_')) {
        return trimmed.slice('game_'.length).trim();
    }
    const match = trimmed.match(/game[_=-]?([a-zA-Z0-9_-]+)/i);
    return match ? match[1].trim() : trimmed;
}

function resolveAnnouncementGameId() {
    if (window.CURRENT_GAME_ID) {
        return String(window.CURRENT_GAME_ID).trim();
    }

    const searchParams = new URLSearchParams(window.location.search);
    const queryGameId = searchParams.get('game_id')?.trim() || searchParams.get('gameId')?.trim();
    if (queryGameId) {
        window.CURRENT_GAME_ID = queryGameId;
        return queryGameId;
    }

    const hashParams = new URLSearchParams(String(window.location.hash || '').replace(/^#/, ''));
    const candidates = [
        searchParams.get('startapp'),
        searchParams.get('tgWebAppStartParam'),
        hashParams.get('tgWebAppStartParam'),
        hashParams.get('startapp'),
        tg?.initDataUnsafe?.start_param,
        window.Telegram?.WebApp?.initDataUnsafe?.start_param
    ];

    for (const candidate of candidates) {
        const parsedId = parseGameIdFromValue(candidate);
        if (parsedId) {
            window.CURRENT_GAME_ID = parsedId;
            return parsedId;
        }
    }

    return null;
}

function ensureSpinnerOverlay() {
    let overlay = document.getElementById('signupsActionSpinner');
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = 'signupsActionSpinner';
    overlay.style.cssText = [
        'display: none',
        'position: fixed',
        'inset: 0',
        'background: rgba(0, 0, 0, 0.45)',
        'align-items: center',
        'justify-content: center',
        'z-index: 2600'
    ].join(';');

    overlay.innerHTML = `
        <div style="
            width: 38px;
            height: 38px;
            border: 4px solid rgba(255, 255, 255, 0.25);
            border-top-color: #ffffff;
            border-radius: 50%;
            animation: signupsSpinAnim 0.8s linear infinite;
        "></div>
    `;

    if (!document.getElementById('signupsSpinStyle')) {
        const style = document.createElement('style');
        style.id = 'signupsSpinStyle';
        style.textContent = '@keyframes signupsSpinAnim { to { transform: rotate(360deg); } }';
        document.head.appendChild(style);
    }

    document.body.appendChild(overlay);
    return overlay;
}

function setBusySpinner(isBusy) {
    const overlay = ensureSpinnerOverlay();
    overlay.style.display = isBusy ? 'flex' : 'none';
}

function showSignupsNotice(message, isError = false) {
    const text = String(message || '').trim();
    if (!text) return;
    const tgApp = window.Telegram?.WebApp || tg;
    if (tgApp && typeof tgApp.showPopup === 'function') {
        try {
            tgApp.showPopup({
                title: isError ? 'Ошибка' : 'Уведомление',
                message: text,
                buttons: [{ type: 'ok' }]
            });
            return;
        } catch (_) {}
    }
    if (isError) {
        console.error(text);
    }
}

function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = String(reader.result || '');
            const commaIdx = result.indexOf(',');
            resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
        };
        reader.onerror = () => reject(new Error('Не удалось прочитать файл чека'));
        reader.readAsDataURL(file);
    });
}

function encodeCompactReceiptPayload(uploadResponse) {
    const evalData = uploadResponse?.evaluation;
    const receipt = evalData?.receipt;
    if (!receipt) return '';

    const compactObj = {
        a: receipt.amount ?? null,
        n: receipt.receipt_number || null,
        r: receipt.recipient || null,
        d: receipt.paid_at || null,
        v: Boolean(evalData?.is_valid),
        e: Array.isArray(evalData?.errors)
            ? evalData.errors.map((err) => err?.message).filter(Boolean)
            : []
    };

    const jsonStr = JSON.stringify(compactObj);
    const bytes = new TextEncoder().encode(jsonStr);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function buildReceiptTargetUrl(uploadResponse) {
    const receiptId = String(uploadResponse?.receipt_id || '').trim();
    const compact = encodeCompactReceiptPayload(uploadResponse);
    const params = new URLSearchParams();
    if (receiptId) params.set('receipt_id', receiptId);
    if (compact) params.set('d', compact);
    const query = params.toString();
    return query ? `receipt.html?${query}` : 'receipt.html';
}

function ensurePlayerInfoModal() {
    let modal = document.getElementById('playerInfoPopup');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'playerInfoPopup';
    modal.className = 'modal';
    modal.style.display = 'none';
    modal.innerHTML = `
        <div class="modal-content" style="max-width: 340px;">
            <h3 style="margin-top: 0; margin-bottom: 12px;">Информация об игроке</h3>
            <div style="font-size: 14px; line-height: 1.6; margin-bottom: 14px;">
                <div><b>Имя:</b> <span id="popupPlayerName">—</span></div>
                <div><b>Telegram:</b> <span id="popupPlayerUsername">—</span></div>
            </div>
            <button type="button" id="closePlayerInfoPopup" class="btn-secondary" style="margin-top: 0;">Закрыть</button>
        </div>
    `;

    document.body.appendChild(modal);

    modal.addEventListener('click', (e) => {
        if (e.target === modal || e.target.closest('#closePlayerInfoPopup')) {
            modal.style.display = 'none';
        }
    });

    return modal;
}

function openPlayerInfoPopup(player) {
    const modal = ensurePlayerInfoModal();
    const nameEl = modal.querySelector('#popupPlayerName');
    const unameEl = modal.querySelector('#popupPlayerUsername');

    if (nameEl) nameEl.textContent = formatPlayerDisplayName(player.user_name || player.name);
    if (unameEl) unameEl.textContent = formatUsername(player.telegram_username || player.username);

    modal.style.display = 'flex';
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
        reserve: reserveList.map((p) => ({ ...p, status: 'reserve', signup_status: 'reserve' }))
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
        closeReceiptModalBtn: document.getElementById('close-receipt-modal')
    };

    if (refs.confirmPaymentBtn) {
        refs.confirmPaymentBtn.style.display = 'none';
    }
    if (refs.adminPanel) {
        refs.adminPanel.style.display = 'none';
    }

    let gameId = resolveAnnouncementGameId();
    let currentGameId = gameId;
    let currentUserState = {
        status: 'not_registered',
        isPaid: false,
        signupId: null
    };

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
            'border-radius: 8px'
        ].join(';');
        refs.cancel.parentElement.appendChild(paymentIconBtn);
    }

    function openReceiptModal() {
        if (!refs.receiptModal) return;
        refs.receiptModal.classList.add('is-open');
        refs.receiptModal.style.display = 'flex';
    }

    function closeReceiptModal() {
        if (!refs.receiptModal) return;
        refs.receiptModal.classList.remove('is-open');
        refs.receiptModal.style.display = 'none';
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
        const playerLimit = Number(
            data?.player_limit ?? data?.max_players ?? data?.game?.player_limit ?? data?.game?.max_players ?? 18
        );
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
            signupId: matchedPlayer?.id || data?.signup_id || null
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

        syncPaymentIcon();
    }

    if (paymentIconBtn) {
        paymentIconBtn.onclick = () => {
            if (paymentIconBtn.disabled || currentUserState.status === 'not_registered' || currentUserState.isPaid) {
                return;
            }
            openReceiptModal();
        };
    }

    if (refs.action) {
        refs.action.onclick = async () => {
            const activeId = resolveAnnouncementGameId() || currentGameId;
            if (!activeId || refs.action.disabled) return;
            currentGameId = activeId;
            refs.action.disabled = true;
            setBusySpinner(true);
            try {
                await apiFetch('/api/signups', {
                    method: 'POST',
                    body: JSON.stringify({ game_id: activeId })
                });
                await loadData();
            } catch (err) {
                console.error('Ошибка записи:', err);
                showSignupsNotice(err?.message || 'Не удалось записаться на матч', true);
            } finally {
                setBusySpinner(false);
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
            setBusySpinner(true);
            try {
                await apiFetch(`/api/signups?game_id=${encodeURIComponent(activeId)}`, { method: 'DELETE' });
                await loadData();
            } catch (err) {
                console.error('Ошибка отмены записи:', err);
                showSignupsNotice(err?.message || 'Не удалось отменить запись', true);
            } finally {
                setBusySpinner(false);
                refs.cancel.disabled = false;
            }
        };
    }

    function renderPlayers(data) {
        if (!refs.players) return;
        refs.players.innerHTML = '';

        const playerLimit = Number(
            data?.player_limit ?? data?.max_players ?? data?.game?.player_limit ?? data?.game?.max_players ?? 18
        );
        const roster = normalizeRoster(data?.signups, playerLimit);

        if (roster.main.length === 0 && roster.reserve.length === 0) {
            refs.players.innerHTML = '<div style="color: gray; font-size: 13px;">Пока никто не записался.</div>';
            return;
        }

        const createRow = (player, indexLabel) => {
            const item = document.createElement('div');
            item.className = 'player-item';

            const displayName = formatPlayerDisplayName(player.user_name || player.name);
            const paid = isItemPaid(player);
            const paidClass = paid ? 'player-name-paid' : 'player-name-unpaid';

            const adminHtml = data.is_admin
                ? `<div style="display: flex; gap: 4px; flex-shrink: 0;">
                    <button type="button" class="btn-secondary btn-sm toggle-pay" data-id="${escapeHtml(player.id)}" data-paid="${!paid}" title="Подтвердить / снять оплату">${paid ? '↩️' : '💳'}</button>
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
        };

        if (roster.main.length > 0) {
            const mainTitle = document.createElement('div');
            mainTitle.style.cssText = 'font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; color: gray; margin: 6px 0 8px;';
            mainTitle.textContent = 'Основной состав';
            refs.players.appendChild(mainTitle);

            roster.main.forEach((player, idx) => {
                refs.players.appendChild(createRow(player, `#${idx + 1}`));
            });
        }

        if (roster.reserve.length > 0) {
            const divider = document.createElement('div');
            divider.style.cssText = 'display: flex; align-items: center; gap: 10px; margin: 14px 0 10px; color: gray; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px;';
            divider.innerHTML = `
                <span style="flex: 1; height: 1px; background: rgba(128, 128, 128, 0.35);"></span>
                <span>Резерв</span>
                <span style="flex: 1; height: 1px; background: rgba(128, 128, 128, 0.35);"></span>
            `;
            refs.players.appendChild(divider);

            roster.reserve.forEach((player, idx) => {
                refs.players.appendChild(createRow(player, `Р${idx + 1}`));
            });
        }

        refs.players.querySelectorAll('.toggle-pay').forEach((btn) => {
            btn.onclick = async () => {
                if (btn.disabled) return;
                const signupId = String(btn.dataset.id || '').trim();
                if (!signupId) return;
                const targetIsPaid = btn.dataset.paid === 'true';
                btn.disabled = true;
                setBusySpinner(true);
                try {
                    await apiFetch(`/api/signups/${encodeURIComponent(signupId)}/pay`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                            is_paid: targetIsPaid,
                            payment_status: targetIsPaid ? 'approved' : 'unpaid'
                        })
                    });
                    await loadData();
                } catch (err) {
                    console.error('Ошибка смены статуса оплаты:', err);
                    showSignupsNotice(err?.message || 'Не удалось обновить статус оплаты', true);
                } finally {
                    setBusySpinner(false);
                    btn.disabled = false;
                }
            };
        });

        refs.players.querySelectorAll('.remove-signup').forEach((btn) => {
            btn.onclick = async () => {
                if (btn.disabled) return;
                const signupId = String(btn.dataset.id || '').trim();
                if (!signupId) return;
                btn.disabled = true;
                setBusySpinner(true);
                try {
                    await apiFetch(`/api/signups/${encodeURIComponent(signupId)}/admin-remove`, {
                        method: 'DELETE'
                    });
                    await loadData();
                } catch (err) {
                    console.error('Ошибка удаления игрока:', err);
                    showSignupsNotice(err?.message || 'Не удалось удалить участника', true);
                } finally {
                    setBusySpinner(false);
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
            const rawMapLink = game.map_link ?? game.venue?.map_link ?? game.loc_link;
            const link = safeUrl(rawMapLink);
            const rawVenueName = game.venue_name ?? game.venue?.name ?? game.loc_name;
            const venueName = escapeHtml(rawVenueName || 'Площадка');
            const playerLimit = Number(
                data.player_limit ?? data.max_players ?? game.player_limit ?? game.max_players ?? 18
            );
            const roster = normalizeRoster(data.signups, playerLimit);

            const startTime = game.start_time ?? game.time_start ?? '—';
            const endTime = game.end_time ?? game.time_end ?? '—';
            const priceLabel = formatPriceLabel(game.price ?? game.cost);
            const organizerName = game.organizer_name ?? game.org_name ?? '—';

            if (refs.details) {
                const locationHtml = link
                    ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" style="color: inherit; text-decoration: none; border-bottom: 1px dotted currentColor; padding-bottom: 1px;">${venueName} ↗</a>`
                    : venueName;

                refs.details.innerHTML = `
                    <div style="margin-bottom: 4px;"><b>📅</b> ${escapeHtml(game.date || '—')} (${escapeHtml(startTime)}–${escapeHtml(endTime)})</div>
                    <div style="margin-bottom: 4px;"><b>📍</b> ${locationHtml}</div>
                    <div><b>💰</b> ${escapeHtml(priceLabel)} &nbsp;•&nbsp; <b>👤</b> ${escapeHtml(organizerName)}</div>
                `;
            }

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
            if (refs.players) refs.players.innerHTML = '';
            syncPaymentIcon();
        }
    }

    if (refs.closeReceiptModalBtn && refs.receiptModal) {
        refs.closeReceiptModalBtn.onclick = () => {
            closeReceiptModal();
        };
    }

    if (refs.submitReceiptBtn) {
        refs.submitReceiptBtn.onclick = async () => {
            const file = refs.receiptFileInput?.files?.[0];
            if (!file || refs.submitReceiptBtn.disabled) return;

            const activeId = resolveAnnouncementGameId() || currentGameId;
            refs.submitReceiptBtn.disabled = true;
            setBusySpinner(true);
            try {
                const base64Data = await fileToBase64(file);
                const isImage = (file.type || '').startsWith('image/') || /\.(png|jpe?g|webp|heic)$/i.test(file.name || '');
                const payload = isImage
                    ? { image_base64: base64Data, ...(activeId ? { game_id: activeId } : {}) }
                    : { pdf_base64: base64Data, ...(activeId ? { game_id: activeId } : {}) };

                const res = await apiFetch('/api/receipts/upload', {
                    method: 'POST',
                    body: JSON.stringify(payload)
                });

                closeReceiptModal();
                if (refs.receiptFileInput) refs.receiptFileInput.value = '';
                window.location.href = buildReceiptTargetUrl(res);
            } catch (err) {
                console.error('Ошибка загрузки чека:', err);
                showSignupsNotice(err?.message || 'Не удалось загрузить чек', true);
            } finally {
                setBusySpinner(false);
                refs.submitReceiptBtn.disabled = false;
            }
        };
    }

    setBusySpinner(true);
    try {
        await loadData();
    } finally {
        setBusySpinner(false);
    }
}