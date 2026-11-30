import { apiFetch } from '../core/api.js';
import { escapeHtml } from '../core/ui.js';
import { bindMenuNavigation, ensureDepositMenuButton } from './settings-nav.js';

let hooks = {
    getChatId: () => null,
    onTopupSuccess: async () => {},
};

function setDepositReceiptStatus(text, isError = false) {
    const statusEl = document.getElementById('groupDepositReceiptStatus');
    if (!statusEl) return;
    statusEl.classList.remove('is-error', 'is-success');
    if (text) {
        statusEl.classList.add(isError ? 'is-error' : 'is-success');
    }
    statusEl.textContent = text || '';
}

function ensureDepositSectionContainer() {
    let container = document.getElementById('groupDepositSection');
    if (container) return container;

    const anchor =
        document.getElementById('groupActivityCatalogContainer')?.closest('.settings-card, .card, section') ||
        document.getElementById('groupActivityCatalogContainer')?.parentElement;

    container = document.createElement('section');
    container.id = 'groupDepositSection';
    container.className = 'settings-card card settings-section-panel';
    container.dataset.panel = 'deposit';

    if (anchor && anchor.parentElement) {
        anchor.parentElement.insertBefore(container, anchor);
    } else {
        document.body.appendChild(container);
    }
    ensureDepositMenuButton();
    return container;
}

async function fetchGroupDepositBalance(chatId) {
    try {
        const res = await apiFetch(`/api/payments/deposit?chat_id=${encodeURIComponent(chatId)}`);
        if (typeof res?.balance === 'number') return res.balance;
        if (typeof res?.deposit_balance === 'number') return res.deposit_balance;
        if (res?.balance != null) return Number(res.balance) || 0;
        if (res?.deposit_balance != null) return Number(res.deposit_balance) || 0;
    } catch (_) {
        // Fallback if dedicated endpoint path differs
    }
    return 0;
}

function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = String(reader.result || '');
            const idx = result.indexOf(',');
            resolve(idx >= 0 ? result.slice(idx + 1) : result);
        };
        reader.onerror = () => reject(reader.error || new Error('Ошибка чтения файла'));
        reader.readAsDataURL(file);
    });
}

async function handleDepositReceiptSubmit(e) {
    e.preventDefault();
    const chatId = hooks.getChatId();
    if (!chatId) {
        setDepositReceiptStatus('Чек отклонён', true);
        return;
    }

    const textEl = document.getElementById('groupDepositReceiptText');
    const fileEl = document.getElementById('groupDepositReceiptFile');
    const submitBtn = document.getElementById('groupDepositReceiptSubmit');

    const rawText = (textEl?.value || '').trim();
    const file = fileEl?.files?.[0] || null;

    if (!rawText && !file) {
        setDepositReceiptStatus('Чек отклонён', true);
        return;
    }

    if (submitBtn) submitBtn.disabled = true;
    setDepositReceiptStatus('', false);

    try {
        let pdfBase64 = null;
        let imageBase64 = null;

        if (file) {
            const b64 = await readFileAsBase64(file);
            if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
                pdfBase64 = b64;
            } else {
                imageBase64 = b64;
            }
        }

        const uploadRes = await apiFetch('/api/receipts/upload', {
            method: 'POST',
            body: JSON.stringify({
                raw_text: rawText || null,
                pdf_base64: pdfBase64,
                image_base64: imageBase64,
            }),
        });

        const receiptId = uploadRes?.receipt_id || null;
        if (!receiptId && !rawText) {
            setDepositReceiptStatus('Чек отклонён', true);
            return;
        }

        const topupRes = await apiFetch('/api/receipts/deposit-topup', {
            method: 'POST',
            body: JSON.stringify({
                chat_id: Number.isNaN(Number(chatId)) ? chatId : Number(chatId),
                receipt_id: receiptId,
            }),
        });

        const accepted = Boolean(topupRes?.ok && topupRes?.is_valid);
        setDepositReceiptStatus(accepted ? 'Чек принят' : 'Чек отклонён', !accepted);

        if (accepted) {
            if (textEl) textEl.value = '';
            if (fileEl) fileEl.value = '';
            await loadGroupDepositSection(chatId);
            await hooks.onTopupSuccess(chatId);
        }
    } catch (_) {
        setDepositReceiptStatus('Чек отклонён', true);
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
}

export async function loadGroupDepositSection(chatId) {
    const container = ensureDepositSectionContainer();
    const backBtnHtml = '<button type="button" class="btn-secondary btn-back-to-menu" data-back-to-menu>← Пункты</button>';

    if (!chatId) {
        container.innerHTML = `
            <div class="settings-section-top">
                ${backBtnHtml}
                <h3 class="section-title">Депозит группы</h3>
            </div>
            <div class="settings-placeholder">Выберите группу, чтобы посмотреть баланс депозита и отправить чек</div>
        `;
        bindMenuNavigation();
        return;
    }

    container.innerHTML = `
        <div class="settings-section-top">
            ${backBtnHtml}
            <h3 class="section-title">Депозит группы</h3>
        </div>
        <div class="empty-placeholder">Загрузка баланса депозита...</div>
    `;
    bindMenuNavigation();

    const balance = await fetchGroupDepositBalance(chatId);
    const formattedBalance = Number(balance || 0).toLocaleString('ru-RU');

    container.innerHTML = `
        <div class="settings-section-top">
            ${backBtnHtml}
            <h3 class="section-title">Депозит группы</h3>
        </div>
        <div class="deposit-summary-row">
            <span class="settings-placeholder">Текущий баланс</span>
            <div class="deposit-balance-badge" id="groupDepositBalanceValue">${escapeHtml(formattedBalance)}</div>
        </div>
        <form id="groupDepositReceiptForm" class="deposit-receipt-form">
            <div class="modal-field">
                <label for="groupDepositReceiptText">Текст чека</label>
                <textarea id="groupDepositReceiptText" class="field-input" rows="2" placeholder="Вставьте текст чека"></textarea>
            </div>
            <div class="modal-field">
                <label for="groupDepositReceiptFile">Файл чека (PDF или изображение)</label>
                <input id="groupDepositReceiptFile" class="field-input" type="file" accept="application/pdf,image/*">
            </div>
            <button type="submit" id="groupDepositReceiptSubmit" class="btn-mini">Отправить чек</button>
            <div id="groupDepositReceiptStatus" class="deposit-receipt-status" role="status"></div>
        </form>
    `;

    bindMenuNavigation();
    document.getElementById('groupDepositReceiptForm')?.addEventListener('submit', handleDepositReceiptSubmit);
}

export function initDepositModule(customHooks) {
    hooks = { ...hooks, ...customHooks };
}