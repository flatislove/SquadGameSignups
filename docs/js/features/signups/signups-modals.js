import { tg } from '../../core/telegram.js';
import { apiFetch } from '../../core/api.js';
import { openModal, closeModal } from '../../core/ui.js';
import { CONFIG } from '../../core/config.js';

const GAME_PREFIX = CONFIG.PREFIXES.GAME;

export function safeUrl(url) {
    const raw = String(url ?? '').trim();
    return /^https?:\/\//i.test(raw) ? raw : '';
}

export function resolvePlayerIdentityKey(player) {
    if (!player || typeof player !== 'object') return '';
    for (const field of ['identity_key', 'id', 'player_id', 'telegram_id', 'user_id']) {
        const val = player[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

export function formatPlayerDisplayName(rawName, player = null) {
    const cleaned = String(rawName ?? '').trim();
    if (cleaned && !/^\d+$/.test(cleaned)) {
        return cleaned;
    }
    if (player && typeof player === 'object') {
        const uname = String(player.telegram_username || player.username || '').trim().replace(/^@+/, '');
        if (uname) return `@${uname}`;
        const tgId = player.telegram_id ?? player.user_id;
        if (tgId !== undefined && tgId !== null && String(tgId).trim() !== '') {
            return `Игрок #${String(tgId).trim()}`;
        }
        const key = resolvePlayerIdentityKey(player);
        if (key) return `Участник (${key.slice(0, 8)})`;
    }
    return 'Участник';
}

export function formatUsername(rawUsername) {
    const cleaned = String(rawUsername ?? '').trim().replace(/^@+/, '');
    return cleaned ? `@${cleaned}` : 'Не указан';
}

export function formatPriceLabel(rawPrice) {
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

export function formatDepositBalanceLabel(rawBalance) {
    if (rawBalance === null || rawBalance === undefined || rawBalance === '') {
        return '0 ₸';
    }
    const num = Number(String(rawBalance).replace(',', '.').trim());
    if (Number.isFinite(num)) {
        return `${Number.isInteger(num) ? num : num} ₸`;
    }
    return `${String(rawBalance).trim()} ₸`;
}

export function parseGameIdFromValue(rawVal) {
    if (!rawVal || typeof rawVal !== 'string') return '';
    const trimmed = rawVal.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith(GAME_PREFIX)) {
        return trimmed.slice(GAME_PREFIX.length).trim();
    }
    const match = trimmed.match(/game[_=-]?([a-zA-Z0-9_-]+)/i);
    return match ? match[1].trim() : trimmed;
}

export function resolveAnnouncementGameId() {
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
        window.Telegram?.WebApp?.initDataUnsafe?.start_param,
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
        'z-index: 2600',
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

export function setBusySpinner(isBusy) {
    const overlay = ensureSpinnerOverlay();
    overlay.style.display = isBusy ? 'flex' : 'none';
}

export function showSignupsNotice(message, isError = false) {
    const text = String(message || '').trim();
    if (!text) return;
    const tgApp = window.Telegram?.WebApp || tg;
    if (tgApp && typeof tgApp.showPopup === 'function') {
        try {
            tgApp.showPopup({
                title: isError ? 'Ошибка' : 'Уведомление',
                message: text,
                buttons: [{ type: 'ok' }],
            });
            return;
        } catch (_) {}
    }
    if (tgApp && typeof tgApp.showAlert === 'function') {
        try {
            tgApp.showAlert(text);
            return;
        } catch (_) {}
    }
    if (isError) {
        console.error(text);
    } else {
        console.info(text);
    }
}

export function fileToBase64(file) {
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
            : [],
    };

    const jsonStr = JSON.stringify(compactObj);
    const bytes = new TextEncoder().encode(jsonStr);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function buildReceiptTargetUrl(uploadResponse) {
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
                <div id="popupPlayerIdRow" style="display: none;"><b>ID:</b> <span id="popupPlayerId">—</span></div>
            </div>
            <button type="button" id="closePlayerInfoPopup" class="btn-secondary" style="margin-top: 0;">Закрыть</button>
        </div>
    `;

    document.body.appendChild(modal);

    modal.addEventListener('click', (e) => {
        if (e.target === modal || e.target.closest('#closePlayerInfoPopup')) {
            closeModal(modal);
        }
    });

    return modal;
}

export function openPlayerInfoPopup(player) {
    const p = player && typeof player === 'object' ? player : {};
    const modal = ensurePlayerInfoModal();
    const nameEl = modal.querySelector('#popupPlayerName');
    const unameEl = modal.querySelector('#popupPlayerUsername');
    const idRowEl = modal.querySelector('#popupPlayerIdRow');
    const idEl = modal.querySelector('#popupPlayerId');

    if (nameEl) nameEl.textContent = formatPlayerDisplayName(p.user_name || p.name, p);
    if (unameEl) unameEl.textContent = formatUsername(p.telegram_username || p.username);

    const key = resolvePlayerIdentityKey(p);
    if (idRowEl && idEl) {
        if (key) {
            idEl.textContent = key;
            idRowEl.style.display = 'block';
        } else {
            idEl.textContent = '—';
            idRowEl.style.display = 'none';
        }
    }

    openModal(modal);
}

function ensureRemovePlayerPopup() {
    let modal = document.getElementById('removePlayerDepositPopup');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'removePlayerDepositPopup';
    modal.className = 'modal';
    modal.style.display = 'none';
    modal.innerHTML = `
        <div class="modal-content" style="max-width: 360px;">
            <h3 style="margin-top: 0; margin-bottom: 10px;">Удаление игрока</h3>
            <p id="removePlayerPopupDesc" style="font-size: 14px; line-height: 1.5; margin-top: 0; margin-bottom: 16px;">
                Что сделать со средствами игрока?
            </p>
            <div style="display: flex; flex-direction: column; gap: 8px;">
                <button type="button" id="btnRemoveRefundDeposit" class="btn-primary" style="width: 100%; padding: 10px;">
                    💰 Вернуть на депозит
                </button>
                <button type="button" id="btnRemoveWithoutRefund" class="btn-danger" style="width: 100%; padding: 10px;">
                    Без возврата
                </button>
                <button type="button" id="btnRemoveCancel" class="btn-secondary" style="width: 100%; padding: 10px;">
                    Отмена
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    return modal;
}

export function askRemovePlayerRefundChoice(player) {
    return new Promise((resolve) => {
        const modal = ensureRemovePlayerPopup();
        const descEl = modal.querySelector('#removePlayerPopupDesc');
        const refundBtn = modal.querySelector('#btnRemoveRefundDeposit');
        const noRefundBtn = modal.querySelector('#btnRemoveWithoutRefund');
        const cancelBtn = modal.querySelector('#btnRemoveCancel');

        const playerName = formatPlayerDisplayName(player?.user_name || player?.name, player);
        if (descEl) {
            descEl.textContent = `Удалить игрока «${playerName}» из списка. Что сделать с оплатой?`;
        }

        const cleanup = (choice) => {
            modal.onclick = null;
            if (refundBtn) refundBtn.onclick = null;
            if (noRefundBtn) noRefundBtn.onclick = null;
            if (cancelBtn) cancelBtn.onclick = null;
            closeModal(modal);
            resolve(choice);
        };

        if (refundBtn) refundBtn.onclick = () => cleanup('refund');
        if (noRefundBtn) noRefundBtn.onclick = () => cleanup('no_refund');
        if (cancelBtn) cancelBtn.onclick = () => cleanup(null);

        modal.onclick = (e) => {
            if (e.target === modal) cleanup(null);
        };

        openModal(modal);
    });
}

export function bindReceiptModalHandlers(refs, getActiveGameId, onAfterUpload) {
    if (refs.closeReceiptModalBtn && refs.receiptModal) {
        refs.closeReceiptModalBtn.onclick = () => {
            closeModal(refs.receiptModal);
        };
    }

    if (refs.submitReceiptBtn) {
        refs.submitReceiptBtn.onclick = async () => {
            const file = refs.receiptFileInput?.files?.[0];
            if (!file || refs.submitReceiptBtn.disabled) return;

            const activeId = getActiveGameId();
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
                    body: JSON.stringify(payload),
                });

                closeModal(refs.receiptModal);
                if (refs.receiptFileInput) refs.receiptFileInput.value = '';
                if (typeof onAfterUpload === 'function') {
                    onAfterUpload(res);
                } else {
                    window.location.href = buildReceiptTargetUrl(res);
                }
            } catch (err) {
                console.error('Ошибка загрузки чека:', err);
                showSignupsNotice(err?.data?.detail || err?.message || 'Не удалось загрузить чек', true);
            } finally {
                setBusySpinner(false);
                refs.submitReceiptBtn.disabled = false;
            }
        };
    }
}