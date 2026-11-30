import { apiFetch } from '../core/api.js';
import { escapeHtml } from '../core/ui.js';
import { bindMenuNavigation, ensureDepositMenuButton } from './settings-nav.js';

let hooks = {
    getChatId: () => null,
    onTopupSuccess: async () => {},
};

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

function formatAmount(val) {
    if (val === null || val === undefined || val === '') return '0';
    const num = Number(String(val).replace(',', '.').trim());
    if (Number.isFinite(num)) {
        return num.toLocaleString('ru-RU');
    }
    return String(val).trim();
}

function formatDateLabel(raw) {
    if (!raw) return '—';
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) return String(raw);
    return dt.toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

function normalizeTransactions(data) {
    const rawList =
        data?.transactions ||
        data?.history ||
        data?.entries ||
        data?.items ||
        [];
    return Array.isArray(rawList) ? rawList : [];
}

function extractTopupDate(data, txList) {
    const direct =
        data?.last_topup_at ||
        data?.last_credited_at ||
        data?.credited_at ||
        data?.topup_date ||
        data?.updated_at;
    if (direct) return direct;

    const topupTx = txList.find((t) => {
        const type = String(t?.type || t?.kind || t?.direction || '').toLowerCase();
        const amt = Number(t?.amount ?? t?.delta ?? 0);
        return type.includes('topup') || type.includes('deposit') || type.includes('credit') || amt > 0;
    });
    return topupTx?.created_at || topupTx?.date || topupTx?.paid_at || null;
}

function extractWriteoffs(data, txList) {
    const directList = data?.writeoffs || data?.deductions || data?.game_payments;
    if (Array.isArray(directList)) {
        return directList;
    }
    return txList.filter((t) => {
        const type = String(t?.type || t?.kind || t?.direction || '').toLowerCase();
        const amt = Number(t?.amount ?? t?.delta ?? 0);
        return (
            type.includes('writeoff') ||
            type.includes('debit') ||
            type.includes('game') ||
            type.includes('payment') ||
            amt < 0
        );
    });
}

async function fetchGroupDepositData(chatId) {
    try {
        const res = await apiFetch(`/api/payments/deposit?chat_id=${encodeURIComponent(chatId)}`);
        return res || {};
    } catch (_) {
        try {
            const res = await apiFetch(`/api/deposits?chat_id=${encodeURIComponent(chatId)}`);
            return res || {};
        } catch (__) {
            return {};
        }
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
            <div class="settings-placeholder">Выберите группу для просмотра депозита</div>
        `;
        bindMenuNavigation();
        return;
    }

    const data = await fetchGroupDepositData(chatId);
    const txList = normalizeTransactions(data);
    const balance = data?.balance ?? data?.deposit_balance ?? 0;
    const topupDate = extractTopupDate(data, txList);
    const writeoffs = extractWriteoffs(data, txList);

    const writeoffsHtml = writeoffs.length
        ? writeoffs
            .map((w) => {
                const dateVal = w?.created_at || w?.date || w?.paid_at || w?.at;
                const titleVal = w?.game_title || w?.title || w?.description || w?.player_name || 'Оплата за игру';
                const amtVal = w?.amount ?? w?.delta ?? null;
                const amtNum = amtVal !== null && amtVal !== undefined ? Math.abs(Number(amtVal)) : null;
                const amtText = amtNum !== null && Number.isFinite(amtNum)
                    ? ` · ${formatAmount(amtNum)} ₸`
                    : '';
                return `
                    <div class="entity-row">
                        <div class="entity-main">
                            <span class="entity-title">${escapeHtml(formatDateLabel(dateVal))}</span>
                            <span class="entity-sub">${escapeHtml(String(titleVal))}${escapeHtml(amtText)}</span>
                        </div>
                    </div>
                `;
            })
            .join('')
        : '<div class="settings-placeholder">Списаний за игры пока нет</div>';

    container.innerHTML = `
        <div class="settings-section-top">
            ${backBtnHtml}
            <h3 class="section-title">Депозит группы</h3>
        </div>
        <div class="deposit-summary-row">
            <span class="settings-placeholder">Текущий баланс</span>
            <div class="deposit-balance-badge" id="groupDepositBalanceValue">${escapeHtml(formatAmount(balance))}</div>
        </div>
        <div class="entity-row">
            <div class="entity-main">
                <span class="entity-title">Дата зачисления</span>
                <span class="entity-sub" id="groupDepositTopupDate">${escapeHtml(formatDateLabel(topupDate))}</span>
            </div>
        </div>
        <div style="margin-top: 12px;">
            <div class="entity-sub" style="margin-bottom: 6px;">Даты списаний (оплаты за игры)</div>
            <div class="items-list" id="groupDepositWriteoffsList">${writeoffsHtml}</div>
        </div>
    `;

    bindMenuNavigation();
}

export function initDepositModule(customHooks) {
    hooks = { ...hooks, ...customHooks };
}