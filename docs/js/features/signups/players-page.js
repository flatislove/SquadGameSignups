import { apiFetch } from '../../core/api.js';
import { tg } from '../../core/telegram.js';
import { escapeHtml, openModal, closeModal } from '../../core/ui.js';

let allPlayers = [];
let isSavingPlayer = false;

function parseTelegramId(rawVal) {
    const cleaned = String(rawVal || '').trim();
    if (!cleaned || !/^\d+$/.test(cleaned)) return null;
    const num = Number(cleaned);
    return Number.isSafeInteger(num) ? num : cleaned;
}

async function init() {
    try {
        tg?.ready?.();
        tg?.expand?.();

        await loadPlayers();

        document.getElementById('playerSearchInput')?.addEventListener('input', (e) => {
            filterPlayers(e.target.value);
        });

        document.getElementById('btnAddPlayerModal')?.addEventListener('click', () => {
            openModal('playerModal');
        });

        document.getElementById('close-player-modal')?.addEventListener('click', () => {
            closeModal('playerModal');
        });

        document.getElementById('playerModal')?.addEventListener('click', (e) => {
            if (e.target === e.currentTarget) {
                closeModal('playerModal');
            }
        });

        document.getElementById('playerForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            await savePlayer();
        });
    } catch (err) {
        console.error(err);
        showStatus('Ошибка инициализации: ' + (err?.message || 'ошибка'), true);
    }
}

async function loadPlayers() {
    showStatus('Загрузка игроков...', false);
    try {
        const res = await apiFetch('/api/players').catch(() => apiFetch('/api/signups/players'));
        allPlayers = Array.isArray(res) ? res : (Array.isArray(res?.players) ? res.players : []);
        const currentQuery = document.getElementById('playerSearchInput')?.value || '';
        filterPlayers(currentQuery);
        showStatus('', false);
    } catch (e) {
        showStatus('Не удалось загрузить базу игроков: ' + (e?.message || 'ошибка'), true);
        const container = document.getElementById('playersListContainer');
        if (container) {
            container.innerHTML = '<p class="players-empty">Список пуст или эндпоинт недоступен.</p>';
        }
    }
}

function renderPlayers(list) {
    const container = document.getElementById('playersListContainer');
    if (!container) return;

    if (!list.length) {
        container.innerHTML = '<p class="players-empty">Игроки не найдены.</p>';
        return;
    }

    container.innerHTML = list.map((p) => {
        const name = escapeHtml(p.name || p.user_name || 'Без имени');
        const username = p.telegram_username ? escapeHtml('@' + String(p.telegram_username).replace(/^@/, '')) : '';
        const tgId = p.telegram_id || p.user_id || '';
        const gender = p.gender === 'female' ? 'Женский' : 'Мужской';

        return `
            <div class="player-card">
                <div>
                    <div class="player-card-name">${name}</div>
                    <div class="player-card-meta">
                        ${username ? `${username} | ` : ''}ID: ${escapeHtml(tgId)} | ${gender}
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

function filterPlayers(query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) {
        renderPlayers(allPlayers);
        return;
    }
    const filtered = allPlayers.filter((p) => {
        const name = String(p.name || p.user_name || '').toLowerCase();
        const username = String(p.telegram_username || '').toLowerCase();
        const tgId = String(p.telegram_id || p.user_id || '');
        return name.includes(q) || username.includes(q) || tgId.includes(q);
    });
    renderPlayers(filtered);
}

async function savePlayer() {
    if (isSavingPlayer) return;
    const name = document.getElementById('modalUserName')?.value.trim() || '';
    const gender = document.getElementById('modalUserGender')?.value || 'male';
    const telegramId = parseTelegramId(document.getElementById('modalTelegramId')?.value);
    const telegramUsername = (document.getElementById('modalTelegramUsername')?.value || '').trim().replace(/^@/, '') || null;

    if (!name) return;

    const submitBtn = document.getElementById('btnSavePlayerSubmit');
    isSavingPlayer = true;
    if (submitBtn) submitBtn.disabled = true;

    try {
        await apiFetch('/api/players', {
            method: 'POST',
            body: JSON.stringify({
                name,
                gender,
                telegram_id: telegramId,
                telegram_username: telegramUsername,
            }),
        });

        closeModal('playerModal');
        document.getElementById('playerForm')?.reset();
        await loadPlayers();
        showStatus('✅ Игрок успешно добавлен', false);
    } catch (e) {
        showStatus('Ошибка сохранения игрока: ' + (e?.message || 'ошибка'), true);
    } finally {
        isSavingPlayer = false;
        if (submitBtn) submitBtn.disabled = false;
    }
}

function showStatus(msg, isError) {
    const el = document.getElementById('statusMessage');
    if (!el) return;
    el.classList.remove('is-error', 'is-success');
    if (msg) {
        el.classList.add(isError ? 'is-error' : 'is-success');
    }
    el.textContent = msg;
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}
