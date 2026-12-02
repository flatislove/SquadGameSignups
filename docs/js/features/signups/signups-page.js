import { initSignups } from './signups-service.js';
import { tg, getStartParam } from '../../core/telegram.js';
import { apiFetch } from '../../core/api.js';
import { escapeHtml, openModal, closeModal } from '../../core/ui.js';

const GAME_PREFIX = 'game_';
const TOAST_DURATION_MS = 2600;

let toastTimer = null;
let dbPlayersCache = [];
let signedPlayerIds = new Set();
let selectedPlayerIds = new Set();
let isInitialized = false;

function readStartParam() {
    return typeof getStartParam === 'function'
        ? (getStartParam() || tg?.initDataUnsafe?.start_param || '')
        : (tg?.initDataUnsafe?.start_param || '');
}

function showSpinner() {
    document.getElementById('globalSpinnerOverlay')?.classList.add('is-visible');
}

function hideSpinner() {
    document.getElementById('globalSpinnerOverlay')?.classList.remove('is-visible');
}

function showToast(message) {
    const toast = document.getElementById('signupToast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        toast.classList.remove('is-visible');
    }, TOAST_DURATION_MS);
}

function setPlayerModalTab(tab) {
    const showDb = tab === 'db';
    document.getElementById('dbPlayersPane')?.classList.toggle('pane-hidden', !showDb);
    document.getElementById('newPlayerPane')?.classList.toggle('pane-hidden', showDb);
    if (!showDb) {
        document.getElementById('modalUserName')?.focus();
    }
}

function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = String(reader.result || '');
            const commaIdx = result.indexOf(',');
            resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
        };
        reader.onerror = () => reject(new Error('Не удалось прочитать файл чека'));
        reader.readAsDataURL(file);
    });
}

function encodeCompactReceiptPayload(uploadResponse) {
    const evalData = uploadResponse?.evaluation;
    const receipt = evalData?.receipt;
    if (!receipt) return '';

    const compactObj = {
        a: receipt.amount ?? null,
        n: receipt.receipt_number || null,
        r: receipt.recipient || null,
        d: receipt.paid_at || null,
        v: Boolean(evalData?.is_valid),
        e: Array.isArray(evalData?.errors)
            ? evalData.errors.map((err) => err?.message).filter(Boolean)
            : [],
    };

    const jsonStr = JSON.stringify(compactObj);
    const bytes = new TextEncoder().encode(jsonStr);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function buildReceiptTargetUrl(uploadResponse) {
    const receiptId = String(uploadResponse?.receipt_id || '').trim();
    const compact = encodeCompactReceiptPayload(uploadResponse);
    const params = new URLSearchParams();
    if (receiptId) params.set('receipt_id', receiptId);
    if (compact) params.set('d', compact);
    const query = params.toString();
    return query ? `receipt.html?${query}` : 'receipt.html';
}

function resolveGameId() {
    const params = new URLSearchParams(window.location.search);
    const rawStart = params.get('startapp') || params.get('tgWebAppStartParam') || readStartParam();

    let gameId = params.get('game_id') || params.get('gameId') || window.CURRENT_GAME_ID || '';
    if (!gameId && rawStart) {
        gameId = rawStart.startsWith(GAME_PREFIX) ? rawStart.slice(GAME_PREFIX.length).trim() : rawStart.trim();
    }
    return gameId || null;
}

function extractPlayerId(p) {
    for (const f of ['player_id', 'identity_key', 'telegram_id', 'user_id', 'id']) {
        const v = p?.[f];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
            return String(v).trim();
        }
    }
    return '';
}

function collectEntryKeys(entry) {
    const keys = [];
    if (!entry || typeof entry !== 'object') return keys;
    for (const f of ['player_id', 'identity_key', 'telegram_id', 'user_id', 'id']) {
        const v = entry[f];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
            keys.push(String(v).trim());
        }
    }
    if (entry.player && typeof entry.player === 'object') {
        keys.push(...collectEntryKeys(entry.player));
    }
    return keys;
}

function updateBulkButtonLabel() {
    const btn = document.getElementById('bulk-add-selected-btn');
    if (!btn) return;
    const count = selectedPlayerIds.size;
    btn.textContent = `Добавить выбранных (${count})`;
    btn.disabled = count === 0;
}

function renderDbPlayersList(query = '') {
    const listEl = document.getElementById('dbPlayersList');
    if (!listEl) return;

    const normalized = query.trim().toLowerCase();
    const available = dbPlayersCache.filter((p) => {
        const keys = collectEntryKeys(p);
        if (keys.some((k) => signedPlayerIds.has(k))) return false;
        if (!normalized) return true;
        return String(p.name || '').toLowerCase().includes(normalized);
    });

    if (!available.length) {
        listEl.innerHTML = '<div class="db-players-empty">Нет доступных игроков для добавления</div>';
        updateBulkButtonLabel();
        return;
    }

    listEl.innerHTML = '';
    available.forEach((p) => {
        const pid = extractPlayerId(p);
        const item = document.createElement('label');
        item.className = 'player-row player-row--selectable';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'player-row-name';
        nameSpan.textContent = p.name || 'Без имени';

        const toggle = document.createElement('span');
        toggle.className = 'toggle-switch';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = Boolean(pid && selectedPlayerIds.has(pid));
        checkbox.addEventListener('change', () => {
            if (!pid) return;
            if (checkbox.checked) {
                selectedPlayerIds.add(pid);
            } else {
                selectedPlayerIds.delete(pid);
            }
            updateBulkButtonLabel();
        });

        const slider = document.createElement('span');
        slider.className = 'toggle-slider';

        toggle.appendChild(checkbox);
        toggle.appendChild(slider);

        item.appendChild(nameSpan);
        item.appendChild(toggle);
        listEl.appendChild(item);
    });

    updateBulkButtonLabel();
}

async function loadDbPlayersForModal(gameId) {
    const listEl = document.getElementById('dbPlayersList');
    if (!listEl) return;
    listEl.innerHTML = 'Загрузка игроков...';
    selectedPlayerIds.clear();
    signedPlayerIds.clear();

    try {
        let chatId = null;
        if (gameId) {
            const statusRes = await apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`);
            chatId = statusRes?.game?.chat_id ?? statusRes?.game?.group_id ?? null;

            const signupsList = [
                ...(Array.isArray(statusRes?.main_players) ? statusRes.main_players : []),
                ...(Array.isArray(statusRes?.reserve_players) ? statusRes.reserve_players : []),
                ...(Array.isArray(statusRes?.signups) ? statusRes.signups : []),
                ...(Array.isArray(statusRes?.players) ? statusRes.players : []),
            ];
            signupsList.forEach((sp) => {
                collectEntryKeys(sp).forEach((k) => signedPlayerIds.add(k));
            });
        }

        const query = chatId ? `?chat_id=${encodeURIComponent(chatId)}` : '';
        let pRes;
        try {
            pRes = await apiFetch(`/api/signups/players${query}`);
        } catch (_) {
            pRes = await apiFetch(`/api/signups/players-list${query}`);
        }
        dbPlayersCache = Array.isArray(pRes) ? pRes : (pRes?.players || []);
        renderDbPlayersList(document.getElementById('playerSearchInput')?.value || '');
    } catch (err) {
        console.error('Ошибка загрузки списка игроков:', err);
        const msg = err?.message || 'ошибка загрузки списка игроков';
        listEl.innerHTML = `<div class="db-players-error">Ошибка: ${escapeHtml(msg)}</div>`;
    }
}

function syncBackLink(params, hasStartapp) {
    const backBtn = document.getElementById('signupBackBtn');
    if (!backBtn) return;

    if (!hasStartapp) {
        backBtn.classList.add('is-visible');
        const gameIdForMenu = params.get('game_id') || params.get('gameId');
        backBtn.href = gameIdForMenu ? 'my-signups.html' : 'menu.html';
    } else {
        backBtn.classList.remove('is-visible');
    }
}

function bindReceiptHandlers() {
    document.getElementById('close-receipt-modal')?.addEventListener('click', () => {
        closeModal('receiptModal');
    });

    const submitReceiptBtn = document.getElementById('submit-receipt-btn');
    submitReceiptBtn?.addEventListener('click', async () => {
        const fileInput = document.getElementById('receiptFileInput');
        const file = fileInput?.files?.[0];
        if (!file) {
            showToast('Выберите файл чека');
            return;
        }

        const activeGameId = resolveGameId();
        submitReceiptBtn.disabled = true;
        showSpinner();
        try {
            const base64Data = await fileToBase64(file);
            const isImage = (file.type || '').startsWith('image/') || /\.(png|jpe?g|webp|heic)$/i.test(file.name || '');
            const payload = isImage
                ? { image_base64: base64Data, ...(activeGameId ? { game_id: activeGameId } : {}) }
                : { pdf_base64: base64Data, ...(activeGameId ? { game_id: activeGameId } : {}) };

            const res = await apiFetch('/api/receipts/upload', {
                method: 'POST',
                body: JSON.stringify(payload),
            });

            closeModal('receiptModal');
            if (fileInput) fileInput.value = '';

            window.location.href = buildReceiptTargetUrl(res);
        } catch (err) {
            showToast('Ошибка: ' + (err?.message || 'не удалось загрузить чек'));
        } finally {
            hideSpinner();
            submitReceiptBtn.disabled = false;
        }
    });
}

function bindPlayerModalHandlers() {
    document.getElementById('open-add-player-modal')?.addEventListener('click', async () => {
        setPlayerModalTab('db');
        openModal('playerModal');
        await loadDbPlayersForModal(resolveGameId());
    });

    document.getElementById('bulk-add-selected-btn')?.addEventListener('click', async () => {
        const gameId = resolveGameId();
        if (!gameId) {
            showToast('Не найден идентификатор игры');
            return;
        }
        const ids = Array.from(selectedPlayerIds);
        if (!ids.length) return;

        const bulkBtn = document.getElementById('bulk-add-selected-btn');
        if (bulkBtn) bulkBtn.disabled = true;
        showSpinner();
        try {
            for (const pid of ids) {
                await apiFetch('/api/signups/admin-add', {
                    method: 'POST',
                    body: JSON.stringify({
                        game_id: gameId,
                        player_id: pid,
                        is_paid: false,
                    }),
                });
            }
            selectedPlayerIds.clear();
            closeModal('playerModal');
            await initSignups();
            showToast(`Добавлено игроков: ${ids.length}`);
        } catch (err) {
            showToast('Ошибка: ' + (err.message || 'не удалось добавить игроков'));
        } finally {
            hideSpinner();
            updateBulkButtonLabel();
        }
    });

    document.getElementById('close-player-modal')?.addEventListener('click', () => {
        closeModal('playerModal');
    });
    document.getElementById('close-player-modal-db')?.addEventListener('click', () => {
        closeModal('playerModal');
    });

    document.getElementById('tab-db-players')?.addEventListener('click', () => {
        setPlayerModalTab('db');
    });
    document.getElementById('tab-new-player')?.addEventListener('click', () => {
        setPlayerModalTab('new');
    });

    document.getElementById('playerSearchInput')?.addEventListener('input', (e) => {
        renderDbPlayersList(e.target.value);
    });

    document.getElementById('playerForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const nameInput = document.getElementById('modalUserName');
        const genderSelect = document.getElementById('modalUserGender');
        const name = nameInput?.value.trim() || '';
        const gender = genderSelect?.value || 'male';
        const activeGameId = resolveGameId();

        if (!name) {
            showToast('Введите имя игрока');
            return;
        }
        if (!activeGameId) {
            showToast('Не найден идентификатор игры');
            return;
        }

        showSpinner();
        try {
            const statusRes = await apiFetch(`/api/signups/status?game_id=${encodeURIComponent(activeGameId)}`);
            const chatId = statusRes?.game?.chat_id ?? statusRes?.game?.group_id ?? null;

            const createRes = await apiFetch('/api/signups/players', {
                method: 'POST',
                body: JSON.stringify({ name, gender, chat_id: chatId }),
            });
            const player = createRes?.player || createRes;

            await apiFetch('/api/signups/admin-add', {
                method: 'POST',
                body: JSON.stringify({
                    game_id: activeGameId,
                    player_id: player.id,
                    is_paid: false,
                }),
            });

            if (nameInput) nameInput.value = '';
            closeModal('playerModal');
            await initSignups();
            showToast('Игрок создан и добавлен в игру');
        } catch (err) {
            showToast('Ошибка: ' + (err.message || 'не удалось создать игрока'));
        } finally {
            hideSpinner();
        }
    });
}

async function init() {
    if (isInitialized) return;
    isInitialized = true;

    try {
        tg?.ready?.();
        tg?.expand?.();

        const params = new URLSearchParams(window.location.search);
        const startParam = readStartParam();
        const hasStartapp = Boolean(
            (startParam && startParam.startsWith(GAME_PREFIX)) ||
            params.has('startapp') ||
            params.has('tgWebAppStartParam')
        );

        syncBackLink(params, hasStartapp);

        const gameId = resolveGameId();
        if (gameId) {
            window.CURRENT_GAME_ID = gameId;
        }

        if (!gameId && !hasStartapp) {
            document.getElementById('noGameNotice')?.classList.add('is-visible');
            document.getElementById('signupSection')?.classList.add('pane-hidden');
            return;
        }

        await initSignups();
        bindReceiptHandlers();
        bindPlayerModalHandlers();
    } catch (err) {
        console.error(err);
        showToast('Ошибка инициализации страницы');
    } finally {
        hideSpinner();
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}