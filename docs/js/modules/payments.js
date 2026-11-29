import { tg } from '../core/tg.js';
import { apiFetch } from '../core/api.js';

function resolveCurrentGameId() {
    if (typeof window.CURRENT_GAME_ID === 'string' && window.CURRENT_GAME_ID.trim()) {
        return window.CURRENT_GAME_ID.trim();
    }
    const params = new URLSearchParams(window.location.search);
    const fromQuery = (params.get('game_id') || '').trim();
    return fromQuery || null;
}

function setReceiptStatus(statusEl, message) {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.style.display = message ? 'block' : 'none';
}

export function initPayments() {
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
        setReceiptStatus(statusEl, 'Загрузка и проверка чека...');

        try {
            const res = await apiFetch('/api/payments/upload', {
                method: 'POST',
                body: formData,
            });

            const successMsg = res?.message || '✅ Чек отправлен на проверку.';
            setReceiptStatus(statusEl, successMsg);
            fileInput.value = '';
            tg?.showAlert?.(successMsg);
        } catch (err) {
            console.error('[payments] Receipt upload failed:', err);
            const errMsg = `❌ Ошибка загрузки чека: ${err?.message || 'Неизвестная ошибка'}`;
            setReceiptStatus(statusEl, errMsg);
            tg?.showAlert?.(errMsg);
        } finally {
            uploadBtn.disabled = false;
        }
    });
}