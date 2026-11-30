import { apiFetch } from '../core/api.js';
import { escapeHtml } from '../core/ui.js';
import { bindMenuNavigation, ensureDepositMenuButton } from './settings-nav.js';

let hooks = {
    getChatId: () => null,
    onTopupSuccess: async () => {},
};

let lastDebugPayload = null;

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

function renderDebugBlock(data) {
    const box = document.getElementById('groupDepositDebugBox');
    if (!box) return;
    if (!data) {
        box.innerHTML = '';
        return;
    }

    const ev = data.evaluation || {};
    const isValid = Boolean(ev.is_valid);
    const receiptId = data.receipt_id || '';
    const parsed = data.parsed || ev.parsed || null;
    const errors = Array.isArray(ev.errors) ? ev.errors : [];
    const eligibleGames = Array.isArray(ev.eligible_games) ? ev.eligible_games : [];

    const parsedRows = parsed
        ? `
            <div class="entity-row">
                <div class="entity-main">
                    <span class="entity-title">Распознанные поля чека</span>
                    <span class="entity-sub">Сумма: ${escapeHtml(parsed.amount ?? '—')} ${escapeHtml(parsed.currency || '')} · Номер: ${escapeHtml(parsed.receipt_number || '—')}</span>
                    <span class="entity-sub">Получатель: ${escapeHtml(parsed.recipient || '—')} · Отправитель: ${escapeHtml(parsed.sender || '—')}</span>
                    <span class="entity-sub">Дата: ${escapeHtml(parsed.paid_at || '—')}</span>
                    ${parsed.raw_text ? `<span class="entity-sub">Текст: ${escapeHtml(String(parsed.raw_text).slice(0, 300))}</span>` : ''}
                </div>
            </div>
        `
        : '';

    const errorsHtml = errors.length
        ? `<div class="close-day-feedback is-error is-visible">${errors.map((err) => escapeHtml(err?.message || String(err))).join('<br>')}</div>`
        : '';

    const gamesHtml = eligibleGames.length
        ? `<div class="entity-sub">Подходящих игр: ${eligibleGames.length} (${eligibleGames.map((g) => escapeHtml(g.title || g.game_id)).join(', ')})</div>`
        : '';

    const acceptBtnHtml = isValid && receiptId
        ? `<div class="closed-day-actions"><a class="btn-primary settings-submit-btn" id="btnChooseDepositGroup" href="deposit-topup.html?receipt_id=${encodeURIComponent(receiptId)}">Выбрать группу для зачисления депозита</a></div>`
        : '';

    box.innerHTML = `
        <div class="close-day-feedback is-visible ${isValid ? 'is-success' : 'is-error'}" role="status">
            <strong>${escapeHtml(ev.summary_message || (isValid ? 'Чек принят' : 'Чек отклонён'))}</strong>
            ${receiptId ? `<div class="entity-sub">receipt_id: ${escapeHtml(receiptId)}</div>` : ''}
            ${gamesHtml}
        </div>
        ${errorsHtml}
        ${parsedRows}
        ${acceptBtnHtml}
        <details class="items-list">
            <summary class="btn-mini">Сырой ответ /api/receipts/upload</summary>
            <pre class="entity-sub">${escapeHtml(JSON.stringify(data, null, 2))}</pre>
        </details>
    `;
}

async function handleDepositReceiptSubmit(e) {
    e.preventDefault();
    const textEl = document.getElementById('groupDepositReceiptText');
    const fileEl = document.getElementById('groupDepositReceiptFile');
    const submitBtn = document.getElementById('groupDepositReceiptSubmit');

    const rawText = (textEl?.value || '').trim();
    const file = fileEl?.files?.[0] || null;

    if (!rawText && !file) {
        lastDebugPayload = {
            evaluation: {
                is_valid: false,
                summary_message: 'Чек отклонён',
                errors: [{ message: 'Не передан текст и не выбран файл чека' }],
            },
        };
        renderDebugBlock(lastDebugPayload);
        return;
    }

    if (submitBtn) submitBtn.disabled = true;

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

        const res = await apiFetch('/api/receipts/upload', {
            method: 'POST',
            body: JSON.stringify({
                raw_text: rawText || null,
                pdf_base64: pdfBase64,
                image_base64: imageBase64,
                chat_id: hooks.getChatId() || null,
            }),
        });

        lastDebugPayload = res;
        renderDebugBlock(lastDebugPayload);
    } catch (err) {
        lastDebugPayload = {
            evaluation: {
                is_valid: false,
                summary_message: 'Чек отклонён',
                errors: [{ message: err?.data?.detail || err?.message || 'Ошибка проверки чека' }],
            },
        };
        renderDebugBlock(lastDebugPayload);
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
}

export async function loadGroupDepositSection(chatId) {
    const container = ensureDepositSectionContainer();
    const backBtnHtml = '<button type="button" class="btn-secondary btn-back-to-menu" data-back-to-menu>← Пункты</button>';
    const balance = chatId ? await fetchGroupDepositBalance(chatId) : 0;
    const formattedBalance = Number(balance || 0).toLocaleString('ru-RU');

    container.innerHTML = `
        <div class="settings-section-top">
            ${backBtnHtml}
            <h3 class="section-title">Депозит группы</h3>
        </div>
        <div class="deposit-summary-row">
            <span class="settings-placeholder">${chatId ? 'Текущий баланс' : 'Группа не выбрана (баланс по выбранной группе):'}</span>
            <div class="deposit-balance-badge" id="groupDepositBalanceValue">${escapeHtml(formattedBalance)}</div>
        </div>
        <form id="groupDepositReceiptForm" class="deposit-receipt-form">
            <div class="modal-field">
                <label for="groupDepositReceiptText">Текст чека</label>
                <textarea id="groupDepositReceiptText" class="field-input" rows="3" placeholder="Вставьте текст чека"></textarea>
            </div>
            <div class="modal-field">
                <label for="groupDepositReceiptFile">Файл чека (PDF или изображение)</label>
                <input id="groupDepositReceiptFile" class="field-input" type="file" accept="application/pdf,image/*">
            </div>
            <button type="submit" id="groupDepositReceiptSubmit" class="btn-primary settings-submit-btn">Проверить чек</button>
        </form>
        <div id="groupDepositDebugBox" class="items-list"></div>
    `;

    bindMenuNavigation();
    document.getElementById('groupDepositReceiptForm')?.addEventListener('submit', handleDepositReceiptSubmit);
    if (lastDebugPayload) {
        renderDebugBlock(lastDebugPayload);
    }
}

export function initDepositModule(customHooks) {
    hooks = { ...hooks, ...customHooks };
}