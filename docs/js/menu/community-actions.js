import { escapeHtml } from './navigation.js';
import { apiFetch } from '../core/api.js';
import { getCurrentSettingsGameId, loadGameSettings } from './game-settings.js';

const DEFAULT_ACTION_WEIGHT = 1.0;

function showSettingsError(errorEl, message) {
    if (!errorEl) return;
    errorEl.textContent = message;
    errorEl.style.display = 'block';
}

function clearSettingsError(errorEl) {
    if (!errorEl) return;
    errorEl.textContent = '';
    errorEl.style.display = 'none';
}

export function getActionWeight(a) {
    if (a?.points != null) return a.points;
    if (a?.weight != null) return a.weight;
    if (a?.action_weight != null) return a.action_weight;
    if (a?.payload && a.payload.weight != null) return a.payload.weight;
    return null;
}

function getWeightToneClass(w) {
    if (w == null) return 'match-log-weight-neu';
    const numW = Number(w);
    if (Number.isNaN(numW)) return 'match-log-weight-neu';
    if (numW > 0) return 'match-log-weight-pos';
    if (numW < 0) return 'match-log-weight-neg';
    return 'match-log-weight-neu';
}

export function renderActions(container, actions) {
    if (!container) return;
    container.innerHTML = '';
    if (!Array.isArray(actions) || actions.length === 0) {
        container.innerHTML = '<div class="empty-placeholder">Нет действий сообщества</div>';
        return;
    }

    actions.forEach((a) => {
        const actionEl = document.createElement('div');
        actionEl.className = 'entity-row';

        const info = document.createElement('div');
        info.className = 'entity-main';

        const titleSpan = document.createElement('span');
        titleSpan.className = 'entity-title';
        titleSpan.textContent = a.title || 'Действие';

        const subSpan = document.createElement('span');
        subSpan.className = 'entity-sub';
        const w = getActionWeight(a);
        const weightClass = getWeightToneClass(w);
        subSpan.innerHTML = `вес: <span class="${weightClass}">${escapeHtml(w != null ? w : '-')}</span>`;

        info.appendChild(titleSpan);
        info.appendChild(subSpan);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-mini btn-mini-danger';
        delBtn.textContent = 'Удалить';
        delBtn.dataset.actionId = a.id;
        delBtn.addEventListener('click', () => deleteCommunityAction(a.id));

        actionEl.appendChild(info);
        actionEl.appendChild(delBtn);
        container.appendChild(actionEl);
    });
}

export function wireAddActionButton(gameId) {
    const addBtn = document.getElementById('btnAddAction');
    if (!addBtn) return;
    const newBtn = addBtn.cloneNode(true);
    addBtn.parentNode.replaceChild(newBtn, addBtn);
    newBtn.addEventListener('click', () => addCommunityAction(gameId));
}

async function addCommunityAction(gameId) {
    const titleInput = document.getElementById('newActionTitle');
    const weightInput = document.getElementById('newActionWeight');
    const errorEl = document.getElementById('gameSettingsError');
    const title = titleInput?.value?.trim();
    const parsedWeight = weightInput?.value ? parseFloat(weightInput.value) : DEFAULT_ACTION_WEIGHT;
    const pointsVal = Number.isNaN(parsedWeight) ? DEFAULT_ACTION_WEIGHT : parsedWeight;

    if (!title) {
        showSettingsError(errorEl, 'Введите название действия');
        return;
    }

    clearSettingsError(errorEl);

    try {
        const statusRes = await apiFetch(`/api/signups/status?game_id=${encodeURIComponent(gameId)}`);
        const game = statusRes.game || {};
        const chatId = game.chat_id ?? game.group_id;
        if (!chatId) {
            throw new Error('Не удалось определить chat_id игры');
        }
        await apiFetch('/api/match/community-actions', {
            method: 'POST',
            body: JSON.stringify({ chat_id: chatId, title, points: pointsVal }),
        });
        titleInput.value = '';
        if (weightInput) weightInput.value = '';
        await loadGameSettings(gameId);
    } catch (err) {
        console.error('Failed to add community action:', err);
        showSettingsError(errorEl, `Ошибка добавления действия: ${err?.message || ''}`);
    }
}

async function deleteCommunityAction(actionId) {
    const errorEl = document.getElementById('gameSettingsError');
    if (!confirm('Отключить это действие сообщества?')) return;

    clearSettingsError(errorEl);

    try {
        await apiFetch(`/api/match/community-actions/${encodeURIComponent(actionId)}`, { method: 'DELETE' });
        const currentId = getCurrentSettingsGameId();
        if (currentId) {
            await loadGameSettings(currentId);
        }
    } catch (err) {
        console.error('Failed to delete community action:', err);
        showSettingsError(errorEl, `Ошибка удаления: ${err?.message || ''}`);
    }
}