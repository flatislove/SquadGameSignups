import { apiFetch } from '../core/api.js';
import { tg } from '../core/telegram.js';
import { escapeHtml } from '../core/ui.js';

let selectedChatId = null;
let receiptId = null;

function resolveIdentityKey(item) {
    if (!item || typeof item !== 'object') return '';
    for (const field of ['identity_key', 'player_id', 'telegram_id', 'user_id', 'tg_id', 'id']) {
        const val = item[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

function getGroupChatId(group) {
    if (!group || typeof group !== 'object') return '';
    for (const field of ['chat_id', 'group_id', 'id']) {
        const val = group[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

function getGroupTitle(group, fallbackIdx = 0) {
    if (!group || typeof group !== 'object') return `Группа ${fallbackIdx + 1}`;
    for (const field of ['title', 'chat_title', 'group_title', 'name']) {
        const val = group[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return `Группа ${fallbackIdx + 1}`;
}

function setResultMessage(text, isSuccess) {
    const el = document.getElementById('depositTopupResult');
    if (!el) return;
    el.classList.remove('is-error', 'is-success', 'is-visible');
    if (!text) {
        el.textContent = '';
        return;
    }
    el.classList.add('is-visible', isSuccess ? 'is-success' : 'is-error');
    el.textContent = text;
}

function decodeBase64UrlToJson(encoded) {
    if (!encoded) return null;
    try {
        let b64 = String(encoded).replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4 !== 0) {
            b64 += '=';
        }
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
            bytes[i] = binary.charCodeAt(i);
        }
        const jsonStr = new TextDecoder('utf-8').decode(bytes);
        return JSON.parse(jsonStr);
    } catch (_) {
        return null;
    }
}

function formatCurrencySymbol(rawCurrency) {
    const cur = String(rawCurrency || '').trim().toUpperCase();
    if (!cur || cur === 'KZT' || cur === '₸') return '₸';
    return rawCurrency;
}

function resolveTopupParams() {
    const params = new URLSearchParams(window.location.search);
    let resolvedReceiptId = (params.get('receipt_id') || '').trim();
    let initialChatId = (params.get('chat_id') || '').trim() || null;

    const rawStartParam = String(
        tg?.initDataUnsafe?.start_param ||
        params.get('tgWebAppStartParam') ||
        ''
    ).trim();

    if (rawStartParam.startsWith('deposit_')) {
        const body = rawStartParam.slice('deposit_'.length);
        const [idPart, payloadPart] = body.split('__', 2);
        if (!resolvedReceiptId && idPart) {
            resolvedReceiptId = idPart.trim();
        }
        const meta = decodeBase64UrlToJson(payloadPart);
        if (!initialChatId && meta && meta.c != null && String(meta.c).trim() !== '') {
            initialChatId = String(meta.c).trim();
        }
    }

    return {
        receiptId: resolvedReceiptId,
        initialChatId,
    };
}

async function fetchReceiptSummary(id) {
    if (!id) return null;
    try {
        const data = await apiFetch(`/api/receipts/${encodeURIComponent(id)}`);
        const parsed = data?.parsed || data?.receipt || data || {};
        const amount = parsed.amount ?? data?.amount ?? null;
        const currency = formatCurrencySymbol(parsed.currency || data?.currency || '₸');
        const number = parsed.receipt_number || parsed.number || data?.receipt_number || null;
        const recipient = parsed.recipient || data?.recipient || null;
        return { amount, currency, number, recipient };
    } catch (_) {
        return null;
    }
}

function formatReceiptSummary(summary) {
    if (!summary) {
        return 'Выберите группу, на счёт которой нужно зачислить депозит по проверенному чеку:';
    }
    const parts = [];
    if (summary.amount != null && summary.amount !== '') {
        parts.push(`Сумма: ${summary.amount} ${summary.currency || '₸'}`);
    }
    if (summary.number) {
        parts.push(`Чек № ${summary.number}`);
    }
    if (summary.recipient) {
        parts.push(`Получатель: ${summary.recipient}`);
    }
    if (!parts.length) {
        return 'Выберите группу, на счёт которой нужно зачислить депозит по проверенному чеку:';
    }
    return `${parts.join(' · ')}. Выберите группу для зачисления:`;
}

async function fetchCandidateGroups() {
    try {
        const res = await apiFetch('/api/groups');
        const list = Array.isArray(res) ? res : (res?.groups || []);
        if (list.length) return list;
    } catch (_) {}

    try {
        const ctx = await apiFetch('/api/me/context');
        const list = ctx?.groups || ctx?.admin_groups || [];
        if (list.length) return list;
    } catch (_) {}

    try {
        const adminChats = await apiFetch('/api/groups/admin-chats');
        return Array.isArray(adminChats) ? adminChats : [];
    } catch (_) {
        return [];
    }
}

async function filterMemberGroups(groups, tgUserId) {
    const userKey = tgUserId != null && String(tgUserId).trim() !== '' ? String(tgUserId).trim() : '';
    if (!userKey) return groups;
    const checks = await Promise.all(
        groups.map(async (g) => {
            const chatId = getGroupChatId(g);
            if (!chatId) return null;
            try {
                const res = await apiFetch(`/api/signups/players?chat_id=${encodeURIComponent(chatId)}`);
                const players = Array.isArray(res?.players) ? res.players : (Array.isArray(res) ? res : []);
                if (!players.length) return g;
                const isMember = players.some((p) => {
                    const pKey = resolveIdentityKey(p);
                    return pKey === userKey
                        || String(p.telegram_id ?? p.tg_id ?? p.user_id ?? '') === userKey;
                });
                return isMember ? g : null;
            } catch (_) {
                return g;
            }
        })
    );
    return checks.filter(Boolean);
}

async function loadMemberGroups() {
    const infoEl = document.getElementById('depositTopupInfo');
    const listEl = document.getElementById('depositGroupsList');
    const confirmBtn = document.getElementById('btnConfirmDepositTopup');

    selectedChatId = null;
    if (confirmBtn) confirmBtn.disabled = true;

    const { receiptId: resolvedReceiptId, initialChatId } = resolveTopupParams();
    receiptId = resolvedReceiptId;
    const tgUser = tg?.initDataUnsafe?.user || window.Telegram?.WebApp?.initDataUnsafe?.user || null;
    const tgUserId = resolveIdentityKey(tgUser) || null;

    if (!receiptId) {
        if (infoEl) infoEl.textContent = 'Не найден проверенный чек. Отправьте чек в диалог с ботом и нажмите кнопку зачисления.';
        return;
    }

    const summary = await fetchReceiptSummary(receiptId);
    if (infoEl) infoEl.textContent = formatReceiptSummary(summary);

    const allGroups = await fetchCandidateGroups();
    const memberGroups = await filterMemberGroups(allGroups, tgUserId);

    if (!memberGroups.length) {
        if (listEl) {
            listEl.innerHTML = '<div class="settings-placeholder">Не найдено подключённых групп, где вы состоите как участник.</div>';
        }
        return;
    }

    if (listEl) {
        listEl.innerHTML = '';
        const inputs = [];

        memberGroups.forEach((g, idx) => {
            const chatId = getGroupChatId(g);
            if (!chatId) return;
            const title = getGroupTitle(g, idx);
            const switchId = `depositGroupSwitch_${idx}`;
            const isPreselected = initialChatId !== null && String(initialChatId) === chatId;

            const row = document.createElement('label');
            row.className = 'entity-row deposit-group-row';
            row.htmlFor = switchId;
            row.innerHTML = `
                <div class="entity-main">
                    <span class="entity-title">${escapeHtml(title)}</span>
                </div>
                <span class="deposit-switch">
                    <input type="checkbox" id="${escapeHtml(switchId)}" value="${escapeHtml(chatId)}"${isPreselected ? ' checked' : ''}>
                    <span class="deposit-switch-slider"></span>
                </span>
            `;

            const input = row.querySelector('input');
            if (input) {
                inputs.push(input);
                input.addEventListener('change', (e) => {
                    if (e.target.checked) {
                        inputs.forEach((other) => {
                            if (other !== e.target) other.checked = false;
                        });
                        selectedChatId = e.target.value || null;
                    } else if (selectedChatId === e.target.value) {
                        selectedChatId = null;
                    }
                    if (confirmBtn) confirmBtn.disabled = !selectedChatId;
                    setResultMessage('', false);
                });
            }

            if (isPreselected) {
                selectedChatId = chatId;
                if (confirmBtn) confirmBtn.disabled = false;
            }

            listEl.appendChild(row);
        });
    }
}

async function handleConfirmTopup() {
    if (!selectedChatId || !receiptId) {
        setResultMessage('Группа не выбрана — зачисление отменено, чек не учтён.', false);
        return;
    }

    const confirmBtn = document.getElementById('btnConfirmDepositTopup');
    if (confirmBtn) confirmBtn.disabled = true;
    setResultMessage('', false);

    try {
        const tgUser = tg?.initDataUnsafe?.user || window.Telegram?.WebApp?.initDataUnsafe?.user || null;
        const playerKey = resolveIdentityKey(tgUser);
        const res = await apiFetch('/api/receipts/deposit-topup', {
            method: 'POST',
            body: JSON.stringify({
                receipt_id: receiptId,
                chat_id: Number.isNaN(Number(selectedChatId)) ? selectedChatId : Number(selectedChatId),
                ...(playerKey ? { player_id: playerKey } : {}),
            }),
        });

        if (res?.ok && res?.is_valid !== false) {
            const balanceVal = res?.deposit_balance != null ? Number(res.deposit_balance) : null;
            const balText = balanceVal != null && !Number.isNaN(balanceVal)
                ? ` Баланс: ${balanceVal} ₸.`
                : '';
            const chargedSignups = Array.isArray(res?.charged_signups)
                ? res.charged_signups.map((item) => ({
                    ...item,
                    identity_key: resolveIdentityKey(item) || item?.identity_key || '',
                }))
                : [];
            const chargedCount = chargedSignups.length;
            const chargedText = chargedCount > 0
                ? ` Автоматически оплачено записей: ${chargedCount}.`
                : '';

            window.dispatchEvent(new CustomEvent('depositBalanceUpdated', {
                detail: {
                    chatId: selectedChatId,
                    depositBalance: balanceVal,
                    chargedSignups,
                    source: 'deposit-topup',
                },
            }));

            setResultMessage(`Успешно зачислено на депозит выбранной группы.${balText}${chargedText}`, true);
            if (confirmBtn) confirmBtn.disabled = true;
        } else {
            setResultMessage(res?.message || 'Чек не зачислен.', false);
            if (confirmBtn) confirmBtn.disabled = !selectedChatId;
        }
    } catch (err) {
        setResultMessage(err?.data?.detail || err?.message || 'Ошибка при зачислении депозита.', false);
        if (confirmBtn) confirmBtn.disabled = !selectedChatId;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    tg?.ready?.();
    tg?.expand?.();
    document.getElementById('btnConfirmDepositTopup')?.addEventListener('click', handleConfirmTopup);
    loadMemberGroups();
});