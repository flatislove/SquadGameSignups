import { tg } from '../core/telegram.js';
import { apiFetch } from '../core/api.js';

function resolveCurrentGameId() {
    if (typeof window.CURRENT_GAME_ID === 'string' && window.CURRENT_GAME_ID.trim()) {
        return window.CURRENT_GAME_ID.trim();
    }
    const params = new URLSearchParams(window.location.search);
    const fromQuery = (params.get('game_id') || params.get('gameId') || '').trim();
    return fromQuery || null;
}

function resolvePlayerIdentityKey(item) {
    if (!item || typeof item !== 'object') return '';
    for (const field of ['identity_key', 'player_id', 'telegram_id', 'user_id', 'id']) {
        const val = item[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

function setReceiptStatus(statusEl, message) {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.style.display = message ? 'block' : 'none';
}

function parseBalanceValue(rawBalance) {
    if (rawBalance === undefined || rawBalance === null || rawBalance === '') return null;
    if (typeof rawBalance === 'number') {
        return Number.isFinite(rawBalance) ? rawBalance : null;
    }
    const cleaned = String(rawBalance).replace(/\s+/g, '').replace(',', '.').trim();
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
}

function updateDepositBalanceUI(balance) {
    const num = parseBalanceValue(balance);
    if (num === null) return;
    const formatted = `${Number.isInteger(num) ? num : num} ₸`;
    document.querySelectorAll('[data-deposit-balance]').forEach((el) => {
        el.textContent = formatted;
    });
}

function bindDepositBalanceEvents() {
    if (window.__paymentsDepositListenerBound) return;
    window.__paymentsDepositListenerBound = true;

    window.addEventListener('depositBalanceUpdated', (event) => {
        const nextBal = event?.detail?.depositBalance;
        if (nextBal !== undefined && nextBal !== null) {
            updateDepositBalanceUI(nextBal);
        }
        const gameId = event?.detail?.gameId || resolveCurrentGameId();
        if (gameId) {
            window.dispatchEvent(new CustomEvent('gameStateRefreshNeeded', { detail: { gameId } }));
        }
    });
}

export function initPayments() {
    bindDepositBalanceEvents();

    const fileInput = document.getElementById('receiptFileInput') || document.getElementById('paymentFile');
    const uploadBtn = document.getElementById('btnUploadReceipt') || document.getElementById('uploadReceiptBtn');
    const statusEl = document.getElementById('receiptStatus') || document.getElementById('paymentStatus');

    if (!fileInput || !uploadBtn) return;
    if (uploadBtn.dataset.boundByPayments) return;
    uploadBtn.dataset.boundByPayments = 'true';

    uploadBtn.addEventListener('click', async () => {
        const file = fileInput.files?.[0];
        if (!file) {
            const msg = 'Выберите файл чека для загрузки.';
            setReceiptStatus(statusEl, msg);
            tg?.showAlert?.(msg);
            return;
        }

        const gameId = resolveCurrentGameId();
        const tgUser = tg?.initDataUnsafe?.user || window.Telegram?.WebApp?.initDataUnsafe?.user || null;
        const playerKey = resolvePlayerIdentityKey(tgUser);
        const formData = new FormData();
        formData.append('file', file);
        if (gameId) {
            formData.append('game_id', gameId);
        }
        if (playerKey) {
            formData.append('player_id', playerKey);
        }

        uploadBtn.disabled = true;
        setReceiptStatus(statusEl, 'Проверка чека...');

        try {
            const res = await apiFetch('/api/payments/upload', {
                method: 'POST',
                body: formData,
            });

            const chargedSignups = Array.isArray(res?.charged_signups)
                ? res.charged_signups.map((item) => ({
                    ...item,
                    identity_key: resolvePlayerIdentityKey(item) || item?.identity_key || '',
                }))
                : [];

            const parsedBal = parseBalanceValue(res?.deposit_balance);
            if (parsedBal !== null) {
                updateDepositBalanceUI(parsedBal);
                window.dispatchEvent(
                    new CustomEvent('depositBalanceUpdated', {
                        detail: {
                            chatId: res.chat_id ?? res.group_id ?? null,
                            gameId: res.game_id ?? gameId ?? null,
                            depositBalance: parsedBal,
                            chargedSignups,
                            source: 'payments',
                        },
                    })
                );
            } else if (chargedSignups.length > 0 && (res?.game_id || gameId)) {
                window.dispatchEvent(
                    new CustomEvent('gameStateRefreshNeeded', {
                        detail: { gameId: res.game_id ?? gameId, chargedSignups },
                    })
                );
            }

            const evaluation = res?.evaluation;
            const isValid =
                typeof evaluation?.is_valid === 'boolean'
                    ? evaluation.is_valid
                    : typeof res?.is_valid === 'boolean'
                      ? res.is_valid
                      : null;

            let summaryMsg;
            if (isValid === true) {
                summaryMsg = evaluation?.summary_message || res?.tag || 'Чек проверен.';
                fileInput.value = '';
            } else if (isValid === false) {
                summaryMsg = evaluation?.summary_message || res?.tag || 'Чек не прошёл проверку.';
            } else {
                summaryMsg = res?.message || res?.tag || 'Проверка завершена.';
                fileInput.value = '';
            }

            setReceiptStatus(statusEl, summaryMsg);
            tg?.showAlert?.(summaryMsg);
        } catch (err) {
            console.error('[payments] Receipt upload failed:', err);
            const errMsg = err?.data?.detail || err?.message || 'Не удалось проверить чек.';
            setReceiptStatus(statusEl, errMsg);
            tg?.showAlert?.(errMsg);
        } finally {
            uploadBtn.disabled = false;
        }
    });
}