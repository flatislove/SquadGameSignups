import { apiFetch } from '../core/api.js';
import { tg } from '../core/tg.js';
import { escapeHtml } from '../core/ui.js';

let selectedChatId = null;
let receiptId = null;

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
    if (!tgUserId) return groups;
    const checks = await Promise.all(
        groups.map(async (g) => {
            const chatId = g.chat_id ?? g.group_id ?? g.id;
            if (!chatId) return null;
            try {
                const res = await apiFetch(`/api/signups/players?chat_id=${encodeURIComponent(chatId)}`);
                const players = Array.isArray(res?.players) ? res.players : (Array.isArray(res) ? res : []);
                const isMember = players.some((p) => String(p.telegram_id ?? p.tg_id ?? '') === String(tgUserId));
                return isMember ? g : null;
            } catch (_) {
                return null;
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
    const tgUserId = tg?.initDataUnsafe?.user?.id || null;

    if (!receiptId) {
        if (infoEl) infoEl.textContent = 'Не передан receipt_id принятого чека. Вернитесь в настройки и проверьте чек.';
        return;
    }

    if (infoEl) infoEl.textContent = `Чек: ${receiptId}. Выберите группу, на счёт которой нужно зачислить депозит:`;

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
        memberGroups.forEach((g, idx) => {
            const chatId = String(g.chat_id ?? g.group_id ?? g.id);
            const title = g.title || g.group_title || g.name || `Группа ${chatId}`;
            const radioId = `depositGroup_${idx}`;
            const isPreselected = initialChatId !== null && String(initialChatId) === chatId;

            const row = document.createElement('label');
            row.className = 'entity-row';
            row.htmlFor = radioId;
            row.innerHTML = `
                <div class="entity-main">
                    <span class="entity-title">${escapeHtml(title)}</span>
                    <span class="entity-sub">ID группы: ${escapeHtml(chatId)}</span>
                </div>
                <input type="radio" name="depositTargetGroup" id="${escapeHtml(radioId)}" value="${escapeHtml(chatId)}"${isPreselected ? ' checked' : ''}>
            `;

            const input = row.querySelector('input');
            input?.addEventListener('change', (e) => {
                selectedChatId = e.target.value || null;
                if (confirmBtn) confirmBtn.disabled = !selectedChatId;
                setResultMessage('', false);
            });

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
        const res = await apiFetch('/api/receipts/deposit-topup', {
            method: 'POST',
            body: JSON.stringify({
                receipt_id: receiptId,
                chat_id: Number.isNaN(Number(selectedChatId)) ? selectedChatId : Number(selectedChatId),
            }),
        });

        if (res?.ok && res?.is_valid !== false) {
            const balText = res?.deposit_balance != null ? ` Баланс: ${res.deposit_balance}.` : '';
            setResultMessage(`Успешно зачислено на депозит выбранной группы.${balText}`, true);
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