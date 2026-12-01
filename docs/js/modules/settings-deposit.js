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
let latestHistoryItems = [];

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

function ensureDepositHistoryModal() {
    let modal = document.getElementById('depositHistoryModal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'depositHistoryModal';
    modal.className = 'modal-backdrop';
    modal.setAttribute('aria-hidden', 'true');
    modal.innerHTML = `
        <div class="modal-box">
            <h3 class="edit-modal-title">История депозита</h3>
            <div id="depositHistoryList" class="items-list" style="max-height: 60vh; overflow-y: auto; margin-top: 0;"></div>
            <div class="modal-footer">
                <button type="button" id="closeDepositHistoryBtn" class="btn-secondary">Закрыть</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    const closeModalFn = () => {
        modal.classList.remove('is-open');
        modal.setAttribute('aria-hidden', 'true');
    };

    modal.querySelector('#closeDepositHistoryBtn')?.addEventListener('click', closeModalFn);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModalFn();
    });

    return modal;
}

function formatAmount(val) {
    if (val === null || val === undefined || val === '') return '0';
    const num = Number(String(val).replace(/\s+/g, '').replace(',', '.').trim());
    if (Number.isFinite(num)) {
        return num.toLocaleString('ru-RU');
    }
    return String(val).trim();
}

function parseTimestampMs(raw) {
    if (!raw) return 0;
    if (typeof raw === 'number') {
        return Number.isFinite(raw) ? (raw < 1e12 ? raw * 1000 : raw) : 0;
    }
    const str = String(raw).trim();
    if (!str) return 0;
    const ms = Date.parse(str);
    return Number.isNaN(ms) ? 0 : ms;
}

function formatDateLabel(raw) {
    if (!raw) return '—';
    const ms = parseTimestampMs(raw);
    if (!ms) return String(raw);
    const dt = new Date(ms);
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

function extractHistoryEntries(data, txList) {
    const combined = [...txList];
    for (const key of ['writeoffs', 'deductions', 'game_payments', 'game_charges', 'charged_signups', 'spends', 'topups']) {
        if (Array.isArray(data?.[key])) {
            combined.push(...data[key]);
        }
    }

    const seen = new Set();
    const unique = [];
    for (const item of combined) {
        if (!item || typeof item !== 'object') continue;
        const idKey = item.id ?? item.transaction_id ?? item.entry_id ?? null;
        const dedupeKey = idKey !== null && idKey !== undefined
            ? `id:${String(idKey)}`
            : `${item.created_at || item.date || item.at || ''}|${item.amount ?? item.delta ?? ''}|${item.title || item.description || item.type || ''}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        unique.push(item);
    }

    return unique.sort((a, b) => {
        const tsA = parseTimestampMs(a?.created_at || a?.date || a?.paid_at || a?.at || a?.timestamp);
        const tsB = parseTimestampMs(b?.created_at || b?.date || b?.paid_at || b?.at || b?.timestamp);
        return tsB - tsA;
    });
}

function renderHistoryPopup(entries) {
    const modal = ensureDepositHistoryModal();
    const listEl = modal.querySelector('#depositHistoryList');
    if (!listEl) return;

    if (!Array.isArray(entries) || entries.length === 0) {
        listEl.innerHTML = '<div class="settings-placeholder">История операций пуста</div>';
    } else {
        listEl.innerHTML = entries
            .map((tx) => {
                const isDebit = isWriteoffTx(tx);
                const dateVal = tx?.created_at || tx?.date || tx?.paid_at || tx?.at || tx?.timestamp;
                const playerKey = resolvePlayerKey(tx);
                const playerLabel = tx?.player_name || (playerKey ? `игрок ${playerKey.slice(0, 8)}` : '');
                const defaultLabel = isDebit ? 'Списание за игру' : 'Пополнение депозита';
                const baseTitle = tx?.game_title || tx?.title || tx?.description || tx?.reason || defaultLabel;
                const titleText = playerLabel && !String(baseTitle).includes(playerLabel)
                    ? `${baseTitle} · ${playerLabel}`
                    : String(baseTitle);

                const rawAmt = tx?.amount ?? tx?.delta ?? null;
                const numAmt = rawAmt !== null && rawAmt !== undefined ? Number(rawAmt) : NaN;
                let amountBadge = '';
                if (Number.isFinite(numAmt)) {
                    const absFormatted = formatAmount(Math.abs(numAmt));
                    if (isDebit || numAmt < 0) {
                        amountBadge = `−${absFormatted}`;
                    } else {
                        amountBadge = `+${absFormatted}`;
                    }
                }

                return `
                    <div class="entity-row">
                        <div class="entity-main">
                            <span class="entity-title">${escapeHtml(titleText)}</span>
                            <span class="entity-sub">${escapeHtml(formatDateLabel(dateVal))}</span>
                        </div>
                        ${amountBadge ? `<div class="entity-actions"><span class="entity-title">${escapeHtml(amountBadge)}</span></div>` : ''}
                    </div>
                `;
            })
            .join('');
    }

    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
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
    ensureDepositHistoryModal();
    activeDepositChatId = chatId ?? null;
    const container = ensureDepositSectionContainer();
    const backBtnHtml = '<button type="button" class="btn-secondary btn-back-to-menu" data-back-to-menu>← Пункты</button>';

    if (!chatId) {
        latestHistoryItems = [];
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
        const historyEntries = extractHistoryEntries(data, txList);
        latestHistoryItems = historyEntries;

        const hasHistory = historyEntries.length > 0;

        container.innerHTML = `
            <div class="settings-section-top">
                ${backBtnHtml}
                <h3 class="section-title">Депозит группы</h3>
            </div>
            <div class="entity-row" style="margin-bottom: 10px;">
                <div class="entity-main">
                    <span class="entity-sub">Текущий баланс</span>
                    <span class="entity-title" id="groupDepositBalanceValue" data-deposit-balance style="font-size: 18px;">${escapeHtml(formatAmount(balance))}</span>
                </div>
                <div class="entity-actions">
                    <button type="button" id="btnOpenDepositHistory" class="btn-mini" ${hasHistory ? '' : 'disabled'}>История</button>
                </div>
            </div>
            <div class="settings-placeholder">
                ${hasHistory ? `Операций в базе: ${escapeHtml(String(historyEntries.length))}` : 'История списаний и пополнений пока пуста'}
            </div>
        `;

        const historyBtn = document.getElementById('btnOpenDepositHistory');
        if (historyBtn && hasHistory) {
            historyBtn.addEventListener('click', () => {
                renderHistoryPopup(latestHistoryItems);
            });
        }

        bindMenuNavigation();
    } finally {
        isDepositSectionLoading = false;
    }
}

export function initDepositModule(customHooks) {
    hooks = { ...hooks, ...customHooks };
    bindDepositBalanceSync();
}