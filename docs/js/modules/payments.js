import { tg } from '../core/tg.js';
import { apiFetch } from '../core/api.js';

function resolveCurrentGameId() {
    if (typeof window.CURRENT_GAME_ID === 'string' && window.CURRENT_GAME_ID.trim()) {
        return window.CURRENT_GAME_ID.trim();
    }
    const params = new URLSearchParams(window.location.search);
    const fromQuery = (params.get('game_id') || params.get('gameId') || '').trim();
    return fromQuery || null;
}

function setReceiptStatus(statusEl, message) {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.style.display = message ? 'block' : 'none';
}

function updateDepositBalanceUI(balance) {
    if (balance === undefined || balance === null || Number.isNaN(Number(balance))) {
        return;
    }
    const formatted = `${Number(balance)} ₸`;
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
        const gameId = resolveCurrentGameId();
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
        const formData = new FormData();
        formData.append('file', file);
        if (gameId) {
            formData.append('game_id', gameId);
        }

        uploadBtn.disabled = true;
        setReceiptStatus(statusEl, 'Проверка чека...');

        try {
            const res = await apiFetch('/api/payments/upload', {
                method: 'POST',
                body: formData,
            });

            if (res?.deposit_balance !== undefined && res?.deposit_balance !== null) {
                updateDepositBalanceUI(res.deposit_balance);
                window.dispatchEvent(
                    new CustomEvent('depositBalanceUpdated', {
                        detail: {
                            chatId: res.chat_id ?? null,
                            depositBalance: Number(res.deposit_balance),
                            chargedSignups: res.charged_signups || [],
                        },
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