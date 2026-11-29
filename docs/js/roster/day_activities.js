import { apiFetch } from '../core/api.js';
import { escapeHtml } from '../core/ui.js';

export async function initGroupActivityCatalog(container, groupId) {
    if (!container || !groupId) return;
    container.innerHTML = '<div class="lb-muted">Загрузка справочника группы...</div>';

    const data = await apiFetch(`/api/lineup-balance/groups/${encodeURIComponent(groupId)}/activities`);
    const activities = Array.isArray(data?.activities) ? data.activities : [];

    container.innerHTML = `
        <div class="lb-catalog-panel">
            <div class="lb-catalog-title">Справочник активностей группы</div>
            <div class="lb-row">
                <input type="text" id="lbNewTitle" class="modal-select" placeholder="Название активности">
                <input type="number" id="lbNewWeight" class="modal-select lb-weight-input" step="0.1" value="1.0" title="Вес по умолчанию">
                <button type="button" id="lbCreateActBtn" class="btn-primary">Добавить</button>
            </div>
            <div class="lb-list">
                ${activities.map((act) => `
                    <div class="lb-row" data-act-id="${escapeHtml(act.id)}">
                        <input type="text" class="modal-select lb-act-title" value="${escapeHtml(act.title)}">
                        <input type="number" class="modal-select lb-weight-input lb-act-weight" step="0.1" value="${escapeHtml(act.default_weight)}">
                        <button type="button" class="btn-secondary lb-act-save">Сохранить</button>
                    </div>
                `).join('')}
            </div>
        </div>
    `;

    document.getElementById('lbCreateActBtn')?.addEventListener('click', async () => {
        const title = document.getElementById('lbNewTitle')?.value.trim();
        const defaultWeight = Number(document.getElementById('lbNewWeight')?.value) || 1.0;
        if (!title) return;

        await apiFetch(`/api/lineup-balance/groups/${encodeURIComponent(groupId)}/activities`, {
            method: 'POST',
            body: JSON.stringify({
                title,
                default_weight: defaultWeight,
                sort_order: activities.length + 1,
            }),
        });
        await initGroupActivityCatalog(container, groupId);
    });

    container.querySelectorAll('.lb-act-save').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const row = btn.closest('[data-act-id]');
            const actId = row?.getAttribute('data-act-id');
            const title = row?.querySelector('.lb-act-title')?.value.trim();
            const defaultWeight = Number(row?.querySelector('.lb-act-weight')?.value);
            if (!actId || !title) return;

            await apiFetch(
                `/api/lineup-balance/groups/${encodeURIComponent(groupId)}/activities/${encodeURIComponent(actId)}`,
                {
                    method: 'PATCH',
                    body: JSON.stringify({
                        title,
                        default_weight: Number.isFinite(defaultWeight) ? defaultWeight : 1.0,
                    }),
                }
            );
            await initGroupActivityCatalog(container, groupId);
        });
    });
}

export function renderDayPlayerRecords(container, {
    gameId,
    matchId = null,
    playerId,
    catalog = [],
    records = [],
    onUpdated,
}) {
    if (!container) return;

    const catalogById = new Map((catalog || []).map((item) => [String(item.id), item]));

    container.innerHTML = `
        <div class="lb-day-panel">
            <div class="lb-row">
                <select id="lbDayActivitySelect" class="modal-select">
                    ${(catalog || []).map((item) => `
                        <option value="${escapeHtml(item.id)}">${escapeHtml(item.title)} (${escapeHtml(item.default_weight)})</option>
                    `).join('')}
                </select>
                <input type="number" id="lbDayWeightInput" class="modal-select lb-weight-input" step="0.1" title="Вес записи">
                <button type="button" id="lbDayAddBtn" class="btn-primary">+ Запись</button>
            </div>
            <div class="lb-list">
                ${(records || []).map((rec) => `
                    <div class="lb-row" data-record-id="${escapeHtml(rec.id)}">
                        <select class="modal-select lb-rec-activity">
                            ${(catalog || []).map((item) => `
                                <option value="${escapeHtml(item.id)}" ${String(item.id) === String(rec.activity_id) ? 'selected' : ''}>
                                    ${escapeHtml(item.title)}
                                </option>
                            `).join('')}
                        </select>
                        <input type="number" class="modal-select lb-weight-input lb-rec-weight" step="0.1" value="${escapeHtml(rec.weight)}">
                        <button type="button" class="btn-secondary lb-rec-save">Ок</button>
                        <button type="button" class="btn-danger lb-rec-delete">✕</button>
                    </div>
                `).join('')}
            </div>
        </div>
    `;

    const selectEl = document.getElementById('lbDayActivitySelect');
    const weightEl = document.getElementById('lbDayWeightInput');
    if (selectEl && weightEl) {
        const applyDefaultWeight = () => {
            const found = catalogById.get(String(selectEl.value));
            if (found) {
                weightEl.value = String(found.default_weight ?? 1.0);
            }
        };
        applyDefaultWeight();
        selectEl.addEventListener('change', applyDefaultWeight);
    }

    document.getElementById('lbDayAddBtn')?.addEventListener('click', async () => {
        const activityId = selectEl?.value;
        if (!activityId || !playerId || !gameId) return;
        const customWeight = weightEl?.value !== '' ? Number(weightEl.value) : null;

        await apiFetch('/api/lineup-balance/day-records', {
            method: 'POST',
            body: JSON.stringify({
                game_id: String(gameId),
                match_id: matchId ? String(matchId) : null,
                player_id: String(playerId),
                activity_id: String(activityId),
                weight: customWeight !== null && Number.isFinite(customWeight) ? customWeight : null,
            }),
        });
        if (typeof onUpdated === 'function') await onUpdated();
    });

    container.querySelectorAll('.lb-rec-save').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const row = btn.closest('[data-record-id]');
            const recordId = row?.getAttribute('data-record-id');
            const activityId = row?.querySelector('.lb-rec-activity')?.value;
            const weightVal = Number(row?.querySelector('.lb-rec-weight')?.value);
            if (!recordId) return;

            await apiFetch(`/api/lineup-balance/day-records/${encodeURIComponent(recordId)}`, {
                method: 'PATCH',
                body: JSON.stringify({
                    activity_id: activityId || null,
                    weight: Number.isFinite(weightVal) ? weightVal : null,
                }),
            });
            if (typeof onUpdated === 'function') await onUpdated();
        });
    });

    container.querySelectorAll('.lb-rec-delete').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const row = btn.closest('[data-record-id]');
            const recordId = row?.getAttribute('data-record-id');
            if (!recordId) return;

            await apiFetch(`/api/lineup-balance/day-records/${encodeURIComponent(recordId)}`, {
                method: 'DELETE',
            });
            if (typeof onUpdated === 'function') await onUpdated();
        });
    });

    container.querySelectorAll('.lb-rec-activity').forEach((sel) => {
        sel.addEventListener('change', () => {
            const found = catalogById.get(String(sel.value));
            const rowWeight = sel.closest('[data-record-id]')?.querySelector('.lb-rec-weight');
            if (found && rowWeight) {
                rowWeight.value = String(found.default_weight ?? 1.0);
            }
        });
    });
}