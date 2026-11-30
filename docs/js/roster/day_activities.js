import { apiFetch } from '../core/api.js';
import { escapeHtml } from '../core/ui.js';

export async function initGroupActivityCatalog(container, groupId) {
    if (!container || !groupId) return;
    container.innerHTML = '<div class="lb-muted">Загрузка справочника группы...</div>';

    try {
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
                        <div class="lb-row" data-act-id="${escapeHtml(String(act.id))}">
                            <input type="text" class="modal-select lb-act-title" value="${escapeHtml(String(act.title ?? ''))}">
                            <input type="number" class="modal-select lb-weight-input lb-act-weight" step="0.1" value="${escapeHtml(String(act.default_weight ?? 1.0))}">
                            <button type="button" class="btn-secondary lb-act-save">Сохранить</button>
                        </div>
                    `).join('')}
                </div>
                <div id="lbCatalogStatus" class="lb-muted"></div>
            </div>
        `;

        const setCatalogStatus = (msg, isErr = false) => {
            const st = document.getElementById('lbCatalogStatus');
            if (!st) return;
            st.textContent = msg || '';
            st.classList.toggle('lb-error', Boolean(isErr));
        };

        const createBtn = document.getElementById('lbCreateActBtn');
        createBtn?.addEventListener('click', async () => {
            if (createBtn.disabled) return;
            const titleInput = document.getElementById('lbNewTitle');
            const title = titleInput?.value.trim();
            const rawWeight = Number(document.getElementById('lbNewWeight')?.value);
            const defaultWeight = Number.isFinite(rawWeight) ? rawWeight : 1.0;
            if (!title) {
                setCatalogStatus('Введите название активности', true);
                titleInput?.focus();
                return;
            }

            createBtn.disabled = true;
            setCatalogStatus('');
            try {
                await apiFetch(`/api/lineup-balance/groups/${encodeURIComponent(groupId)}/activities`, {
                    method: 'POST',
                    body: JSON.stringify({
                        title,
                        default_weight: defaultWeight,
                        sort_order: activities.length + 1,
                    }),
                });
                await initGroupActivityCatalog(container, groupId);
            } catch (err) {
                setCatalogStatus(err?.message || 'Ошибка добавления в справочник', true);
            } finally {
                createBtn.disabled = false;
            }
        });

        container.querySelectorAll('.lb-act-save').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (btn.disabled) return;
                const row = btn.closest('[data-act-id]');
                const actId = row?.getAttribute('data-act-id');
                const title = row?.querySelector('.lb-act-title')?.value.trim();
                const defaultWeight = Number(row?.querySelector('.lb-act-weight')?.value);
                if (!actId || !title) {
                    setCatalogStatus('Название активности не может быть пустым', true);
                    return;
                }

                btn.disabled = true;
                setCatalogStatus('');
                try {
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
                } catch (err) {
                    setCatalogStatus(err?.message || 'Ошибка сохранения справочника', true);
                } finally {
                    btn.disabled = false;
                }
            });
        });
    } catch (err) {
        container.innerHTML = `<div class="lb-error">Не удалось загрузить справочник: ${escapeHtml(err?.message || 'ошибка')}</div>`;
    }
}

export async function loadDayRecords(gameId, matchId = null) {
    if (!gameId) return { records: [], summary: { total_records: 0, total_weight: 0 } };
    const qs = new URLSearchParams({ game_id: String(gameId) });
    if (matchId) qs.set('match_id', String(matchId));
    const res = await apiFetch(`/api/lineup-balance/day-records?${qs.toString()}`);
    return {
        records: Array.isArray(res?.records) ? res.records : [],
        summary: res?.summary && typeof res.summary === 'object'
            ? res.summary
            : { total_records: 0, total_weight: 0 },
    };
}

function computeLocalSummary(records = []) {
    const list = Array.isArray(records) ? records : [];
    const totalWeight = list.reduce((acc, r) => {
        const w = Number(r?.weight ?? r?.details?.weight ?? 0);
        return acc + (Number.isFinite(w) ? w : 0);
    }, 0);
    return {
        total_records: list.length,
        total_weight: Math.round(totalWeight * 100) / 100,
    };
}

export function renderDayPlayerRecords(container, {
    gameId,
    matchId = null,
    playerId,
    catalog = [],
    records = [],
    summary = null,
    onUpdated,
}) {
    if (!container) return;

    const catalogById = new Map((catalog || []).map((item) => [String(item.id), item]));
    const filteredRecords = playerId
        ? (records || []).filter((r) => String(r.player_id) === String(playerId))
        : (records || []);
    const activeSummary = summary || computeLocalSummary(records || []);

    container.innerHTML = `
        <div class="lb-day-panel">
            <div class="lb-day-summary" id="lbDaySummary">
                Записей за день: <strong>${escapeHtml(String(activeSummary.total_records ?? 0))}</strong> ·
                Сумма весов: <strong>${escapeHtml(String(activeSummary.total_weight ?? 0))}</strong>
            </div>
            <div class="lb-row">
                <select id="lbDayActivitySelect" class="modal-select">
                    ${(catalog || []).map((item) => `
                        <option value="${escapeHtml(String(item.id))}">${escapeHtml(String(item.title ?? ''))} (${escapeHtml(String(item.default_weight ?? 1.0))})</option>
                    `).join('')}
                </select>
                <input type="number" id="lbDayWeightInput" class="modal-select lb-weight-input" step="0.1" title="Вес записи">
                <button type="button" id="lbDayAddBtn" class="btn-primary">+ Запись</button>
            </div>
            <div class="lb-list">
                ${filteredRecords.map((rec) => `
                    <div class="lb-row" data-record-id="${escapeHtml(String(rec.id))}">
                        <select class="modal-select lb-rec-activity">
                            ${(catalog || []).map((item) => `
                                <option value="${escapeHtml(String(item.id))}" ${String(item.id) === String(rec.activity_id) ? 'selected' : ''}>
                                    ${escapeHtml(String(item.title ?? ''))}
                                </option>
                            `).join('')}
                        </select>
                        <input type="number" class="modal-select lb-weight-input lb-rec-weight" step="0.1" value="${escapeHtml(String(rec.weight ?? rec.details?.weight ?? 1.0))}">
                        <button type="button" class="btn-secondary lb-rec-save">Ок</button>
                        <button type="button" class="btn-danger lb-rec-delete">✕</button>
                    </div>
                `).join('')}
            </div>
            <div id="lbDayStatus" class="lb-muted"></div>
        </div>
    `;

    const setDayStatus = (msg, isErr = false) => {
        const st = document.getElementById('lbDayStatus');
        if (!st) return;
        st.textContent = msg || '';
        st.classList.toggle('lb-error', Boolean(isErr));
    };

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

    const addBtn = document.getElementById('lbDayAddBtn');
    addBtn?.addEventListener('click', async () => {
        if (addBtn.disabled) return;
        const activityId = selectEl?.value;
        if (!activityId || !playerId || !gameId) return;
        const customWeight = weightEl?.value !== '' ? Number(weightEl.value) : null;

        addBtn.disabled = true;
        setDayStatus('');
        try {
            const res = await apiFetch('/api/lineup-balance/day-records', {
                method: 'POST',
                body: JSON.stringify({
                    game_id: String(gameId),
                    match_id: matchId ? String(matchId) : null,
                    player_id: String(playerId),
                    activity_id: String(activityId),
                    weight: customWeight !== null && Number.isFinite(customWeight) ? customWeight : null,
                }),
            });
            if (typeof onUpdated === 'function') await onUpdated(res);
        } catch (err) {
            setDayStatus(err?.message || 'Ошибка добавления записи', true);
        } finally {
            addBtn.disabled = false;
        }
    });

    container.querySelectorAll('.lb-rec-save').forEach((btn) => {
        btn.addEventListener('click', async () => {
            if (btn.disabled) return;
            const row = btn.closest('[data-record-id]');
            const recordId = row?.getAttribute('data-record-id');
            const activityId = row?.querySelector('.lb-rec-activity')?.value;
            const weightVal = Number(row?.querySelector('.lb-rec-weight')?.value);
            if (!recordId) return;

            btn.disabled = true;
            setDayStatus('');
            try {
                const res = await apiFetch(`/api/lineup-balance/day-records/${encodeURIComponent(recordId)}`, {
                    method: 'PATCH',
                    body: JSON.stringify({
                        activity_id: activityId || null,
                        weight: Number.isFinite(weightVal) ? weightVal : null,
                    }),
                });
                if (typeof onUpdated === 'function') await onUpdated(res);
            } catch (err) {
                setDayStatus(err?.message || 'Ошибка обновления записи', true);
            } finally {
                btn.disabled = false;
            }
        });
    });

    container.querySelectorAll('.lb-rec-delete').forEach((btn) => {
        btn.addEventListener('click', async () => {
            if (btn.disabled) return;
            const row = btn.closest('[data-record-id]');
            const recordId = row?.getAttribute('data-record-id');
            if (!recordId) return;

            btn.disabled = true;
            setDayStatus('');
            try {
                const res = await apiFetch(`/api/lineup-balance/day-records/${encodeURIComponent(recordId)}`, {
                    method: 'DELETE',
                });
                if (typeof onUpdated === 'function') await onUpdated(res);
            } catch (err) {
                setDayStatus(err?.message || 'Ошибка удаления записи', true);
            } finally {
                btn.disabled = false;
            }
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