import { apiFetch } from '../core/api.js';
import { tg } from '../core/tg.js';
import { escapeHtml } from '../core/ui.js';
import { bindMenuNavigation, ensureDepositMenuButton } from './settings-nav.js';

let hooks = {
    getChatId: () => null,
    onTopupSuccess: async () => {},
};

let activeDepositChatId = null;
let isDepositSectionLoading = false;

function resolvePlayerKey(entry) {
    if (!entry || typeof entry !== 'object') return '';
    for (const field of ['identity_key', 'player_id', 'telegram_id', 'user_id', 'id']) {
        const val = entry[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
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

function formatAmount(val) {
    if (val === null || val === undefined || val === '') return '0';
    const num = Number(String(val).replace(/\s+/g, '').replace(',', '.').trim());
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

function unwrapDepositPayload(res) {
    if (!res || typeof res !== 'object') return {};
    const merged = { ...res };
    for (const key of ['data', 'deposit', 'summary', 'wallet', 'account']) {
        if (res[key] && typeof res[key] === 'object' && !Array.isArray(res[key])) {
            Object.assign(merged, res[key]);
        }
    }
    return merged;
}

function normalizeTransactions(data) {
    const rawList =
        data?.transactions ||
        data?.history ||
        data?.entries ||
        data?.operations ||
        data?.logs ||
        data?.items ||
        data?.charged_signups ||
        [];
    return Array.isArray(rawList) ? rawList : [];
}

function isWriteoffTx(t) {
    const type = String(
        t?.type || t?.kind || t?.direction || t?.operation_type || t?.reason || t?.transaction_type || ''
    ).toLowerCase();
    if (
        type.includes('writeoff') ||
        type.includes('write_off') ||
        type.includes('debit') ||
        type.includes('spend') ||
        type.includes('game') ||
        type.includes('charge') ||
        type.includes('payment') ||
        type.includes('signup')
    ) {
        return true;
    }
    if (
        type.includes('topup') ||
        type.includes('top_up') ||
        type.includes('deposit') ||
        type.includes('credit') ||
        type.includes('refund')
    ) {
        return false;
    }
    const amt = Number(t?.amount ?? t?.delta ?? 0);
    return Number.isFinite(amt) && amt < 0;
}

function extractBalance(data) {
    const candidates = [
        data?.balance,
        data?.deposit_balance,
        data?.group_deposit_balance,
        data?.current_balance,
        data?.amount,
    ];
    for (const val of candidates) {
        if (val !== undefined && val !== null && val !== '') {
            return val;
        }
    }
    return 0;
}

function extractTopupDate(data, txList) {
    const direct =
        data?.last_topup_at ||
        data?.last_credited_at ||
        data?.credited_at ||
        data?.topup_at ||
        data?.topup_date ||
        data?.latest_topup?.created_at ||
        data?.latest_topup?.date ||
        data?.topup?.created_at ||
        data?.topup?.date ||
        data?.created_at ||
        data?.updated_at;
    if (direct) return direct;

    const topupTx = txList.find((t) => !isWriteoffTx(t));
    return topupTx?.created_at || topupTx?.date || topupTx?.paid_at || topupTx?.at || null;
}

function extractWriteoffs(data, txList) {
    const directList =
        data?.writeoffs ||
        data?.deductions ||
        data?.game_payments ||
        data?.game_charges ||
        data?.charged_signups ||
        data?.spends;
    if (Array.isArray(directList)) {
        return directList;
    }
    return txList.filter((t) => isWriteoffTx(t));
}

function applyBalanceToDom(balanceVal) {
    const badge = document.getElementById('groupDepositBalanceValue');
    if (!badge) return;
    badge.textContent = formatAmount(balanceVal);
}

async function fetchGroupDepositData(chatId) {
    const tgUserId = tg?.initDataUnsafe?.user?.id || window.Telegram?.WebApp?.initDataUnsafe?.user?.id || null;
    const encChat = encodeURIComponent(chatId);
    const encUser = tgUserId ? `&tg_user_id=${encodeURIComponent(tgUserId)}` : '';

    const endpoints = [
        `/api/payments/deposit?chat_id=${encChat}${encUser}`,
        `/api/payments/deposit?chat_id=${encChat}`,
        `/api/deposits?chat_id=${encChat}${encUser}`,
        `/api/deposits?chat_id=${encChat}`,
        `/api/signups/deposit?chat_id=${encChat}${encUser}`,
        `/api/signups/deposit?chat_id=${encChat}`,
        `/api/groups/${encChat}/deposit`,
    ];

    for (const url of endpoints) {
        try {
            const res = await apiFetch(url);
            if (res && typeof res === 'object') {
                const unwrapped = unwrapDepositPayload(res);
                const hasAnyData =
                    unwrapped.balance !== undefined ||
                    unwrapped.deposit_balance !== undefined ||
                    unwrapped.group_deposit_balance !== undefined ||
                    unwrapped.current_balance !== undefined ||
                    unwrapped.last_topup_at !== undefined ||
                    unwrapped.topup_date !== undefined ||
                    normalizeTransactions(unwrapped).length > 0;
                if (hasAnyData) {
                    return unwrapped;
                }
            }
        } catch (_) {
            // Пробуем следующий кандидат эндпоинта
        }
    }
    return {};
}

function bindDepositBalanceSync() {
    if (window.__settingsDepositBalanceSyncBound) return;
    window.__settingsDepositBalanceSyncBound = true;

    window.addEventListener('depositBalanceUpdated', async (event) => {
        const detail = event?.detail || {};
        const currentChat = activeDepositChatId ?? hooks.getChatId?.() ?? null;
        if (detail.chatId != null && currentChat != null && String(detail.chatId) !== String(currentChat)) {
            return;
        }
        if (detail.depositBalance !== undefined && detail.depositBalance !== null) {
            applyBalanceToDom(detail.depositBalance);
        }
        if (currentChat && !isDepositSectionLoading) {
            await loadGroupDepositSection(currentChat);
        }
    });
}

export async function loadGroupDepositSection(chatId) {
    bindDepositBalanceSync();
    activeDepositChatId = chatId ?? null;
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

    isDepositSectionLoading = true;
    container.innerHTML = `
        <div class="settings-section-top">
            ${backBtnHtml}
            <h3 class="section-title">Депозит группы</h3>
        </div>
        <div class="settings-placeholder">Загрузка депозита...</div>
    `;
    bindMenuNavigation();

    try {
        const data = await fetchGroupDepositData(chatId);
        const txList = normalizeTransactions(data);
        const balance = extractBalance(data);
        const topupDate = extractTopupDate(data, txList);
        const writeoffs = extractWriteoffs(data, txList);

        const writeoffsHtml = writeoffs.length
            ? writeoffs
                .map((w) => {
                    const dateVal = w?.created_at || w?.date || w?.paid_at || w?.at;
                    const playerKey = resolvePlayerKey(w);
                    const playerLabel = w?.player_name || (playerKey ? `игрок ${playerKey.slice(0, 8)}` : '');
                    const baseTitle = w?.game_title || w?.title || w?.description || 'Оплата за игру';
                    const titleVal = playerLabel && !String(baseTitle).includes(playerLabel)
                        ? `${baseTitle} · ${playerLabel}`
                        : baseTitle;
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
                <div class="deposit-balance-badge" id="groupDepositBalanceValue" data-deposit-balance>${escapeHtml(formatAmount(balance))}</div>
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
    } finally {
        isDepositSectionLoading = false;
    }
}


export function initDepositModule(customHooks) {
    hooks = { ...hooks, ...customHooks };
    bindDepositBalanceSync();
}