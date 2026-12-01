import { apiFetch } from '../core/api.js';
import { escapeHtml } from '../core/ui.js';

function resolveActivityKey(item) {
    if (!item || typeof item !== 'object') return '';
    for (const field of ['id', 'activity_id', 'code', 'slug']) {
        const val = item[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

function resolvePlayerKey(item) {
    if (!item || typeof item !== 'object') return '';
    for (const field of ['identity_key', 'player_id', 'telegram_id', 'user_id', 'id']) {
        const val = item[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

function resolveRecordKey(rec) {
    if (!rec || typeof rec !== 'object') return '';
    for (const field of ['id', 'record_id', 'log_id', 'uuid']) {
        const val = rec[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

function formatWeightLabel(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return '1.0';
    return Number.isInteger(num) ? String(num) : String(num);
}

function openActivityEditModal(activity, onSave) {
    const modal = document.getElementById('editModal');
    const titleEl = document.getElementById('editModalTitle');
    const fieldsEl = document.getElementById('editModalFields');
    const formEl = document.getElementById('editModalForm');
    const cancelBtn = document.getElementById('editModalCancelBtn');

    if (!modal || !titleEl || !fieldsEl || !formEl) {
        const nextTitle = window.prompt('Название активности:', String(activity.title ?? ''));
        if (nextTitle === null) return;
        const nextWeightRaw = window.prompt('Вес по умолчанию:', String(activity.default_weight ?? 1.0));
        if (nextWeightRaw === null) return;
        const nextWeight = Number(nextWeightRaw);
        onSave(nextTitle.trim(), Number.isFinite(nextWeight) ? nextWeight : 1.0);
        return;
    }

    titleEl.textContent = 'Редактировать активность';
    fieldsEl.innerHTML = `
        <div class="modal-field">
            <label for="editActivityTitle">Название активности</label>
            <input id="editActivityTitle" class="field-input" type="text" value="${escapeHtml(String(activity.title ?? ''))}" required>
        </div>
        <div class="modal-field">
            <label for="editActivityWeight">Вес по умолчанию</label>
            <input id="editActivityWeight" class="field-input" type="number" step="0.1" value="${escapeHtml(String(activity.default_weight ?? 1.0))}" required>
        </div>
    `;

    const cleanup = () => {
        modal.classList.remove('is-open');
        formEl.removeEventListener('submit', handleSubmit);
        cancelBtn?.removeEventListener('click', handleCancel);
        modal.removeEventListener('click', handleBackdrop);
    };

    const handleCancel = () => {
        cleanup();
    };

    const handleBackdrop = (e) => {
        if (e.target === modal) cleanup();
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        const titleInput = document.getElementById('editActivityTitle');
        const weightInput = document.getElementById('editActivityWeight');
        const title = (titleInput?.value || '').trim();
        const rawWeight = Number(weightInput?.value);
        if (!title) {
            titleInput?.focus();
            return;
        }
        const defaultWeight = Number.isFinite(rawWeight) ? rawWeight : 1.0;
        cleanup();
        await onSave(title, defaultWeight);
    };

    formEl.addEventListener('submit', handleSubmit);
    cancelBtn?.addEventListener('click', handleCancel);
    modal.addEventListener('click', handleBackdrop);
    modal.classList.add('is-open');
}

export async function initGroupActivityCatalog(container, groupId) {
    if (!container || !groupId) return;
    container.innerHTML = '<div class="settings-placeholder">Загрузка справочника группы...</div>';

    try {
        const data = await apiFetch(`/api/lineup-balance/groups/${encodeURIComponent(groupId)}/activities`);
        const rawActivities = Array.isArray(data?.activities) ? data.activities : [];
        const activities = rawActivities
            .map((act) => ({
                ...act,
                id: resolveActivityKey(act),
            }))
            .filter((act) => act.id);

        container.innerHTML = `
            <div class="form-row">
                <input
                    type="text"
                    id="lbNewTitle"
                    class="field-input field-grow"
                    placeholder="Название активности"
                    maxlength="120"
                    autocomplete="off"
                >
                <input
                    type="number"
                    id="lbNewWeight"
                    class="field-input field-sm"
                    step="0.1"
                    value="1.0"
                    title="Вес по умолчанию"
                >
            </div>
            <button type="button" id="lbCreateActBtn" class="btn-primary settings-submit-btn">
                + Добавить активность
            </button>
            <div id="lbCatalogStatus" class="settings-status"></div>
            <div class="items-list" id="lbActivitiesList">
                ${activities.length === 0
                    ? '<div class="empty-placeholder">Активностей пока нет</div>'
                    : activities.map((act) => {
                        const title = String(act.title ?? 'Активность');
                        const weightText = formatWeightLabel(act.default_weight ?? 1.0);
                        return `
                            <div class="entity-row" data-act-id="${escapeHtml(act.id)}">
                                <div class="entity-main">
                                    <span class="entity-title">${escapeHtml(title)}</span>
                                    <span class="entity-sub">Вес: ${escapeHtml(weightText)}</span>
                                </div>
                                <div class="entity-actions">
                                    <button type="button" class="btn-mini lb-act-edit">Изменить</button>
                                    <button type="button" class="btn-mini btn-mini-danger lb-act-delete">Удалить</button>
                                </div>
                            </div>
                        `;
                    }).join('')
                }
            </div>
        `;

        const setCatalogStatus = (msg, isErr = false) => {
            const st = document.getElementById('lbCatalogStatus');
            if (!st) return;
            st.textContent = msg || '';
            st.classList.remove('is-error', 'is-success');
            if (msg) {
                st.classList.add(isErr ? 'is-error' : 'is-success');
            }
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

        const activitiesById = new Map(activities.map((act) => [act.id, act]));

        container.querySelectorAll('.lb-act-edit').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (btn.disabled) return;
                const row = btn.closest('[data-act-id]');
                const actId = String(row?.getAttribute('data-act-id') || '').trim();
                const act = activitiesById.get(actId);
                if (!actId || !act) return;

                openActivityEditModal(act, async (nextTitle, nextWeight) => {
                    btn.disabled = true;
                    setCatalogStatus('');
                    try {
                        await apiFetch(
                            `/api/lineup-balance/groups/${encodeURIComponent(groupId)}/activities/${encodeURIComponent(actId)}`,
                            {
                                method: 'PATCH',
                                body: JSON.stringify({
                                    title: nextTitle,
                                    default_weight: nextWeight,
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
        });

        container.querySelectorAll('.lb-act-delete').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (btn.disabled) return;
                const row = btn.closest('[data-act-id]');
                const actId = String(row?.getAttribute('data-act-id') || '').trim();
                const act = activitiesById.get(actId);
                if (!actId) return;

                const actTitle = String(act?.title || 'активность');
                if (!window.confirm(`Удалить активность «${actTitle}»?`)) return;

                btn.disabled = true;
                setCatalogStatus('');
                try {
                    await apiFetch(
                        `/api/lineup-balance/groups/${encodeURIComponent(groupId)}/activities/${encodeURIComponent(actId)}`,
                        { method: 'DELETE' }
                    );
                    await initGroupActivityCatalog(container, groupId);
                } catch (err) {
                    setCatalogStatus(err?.message || 'Ошибка удаления активности', true);
                } finally {
                    btn.disabled = false;
                }
            });
        });
    } catch (err) {
        container.innerHTML = `<div class="settings-status is-error">Не удалось загрузить справочник: ${escapeHtml(err?.message || 'ошибка')}</div>`;
    }
}

export async function loadDayRecords(gameId, matchId = null) {
    if (!gameId) return { records: [], summary: { total_records: 0, total_weight: 0 } };
    const qs = new URLSearchParams({ game_id: String(gameId) });
    if (matchId) qs.set('match_id', String(matchId));
    const res = await apiFetch(`/api/lineup-balance/day-records?${qs.toString()}`);
    const normalizedRecords = (Array.isArray(res?.records) ? res.records : []).map((rec) => ({
        ...rec,
        id: resolveRecordKey(rec),
        player_id: resolvePlayerKey(rec) || String(rec?.player_id || ''),
        activity_id: resolveActivityKey({ id: rec?.activity_id, activity_code: rec?.activity_code }) || String(rec?.activity_id || ''),
    }));
    return {
        records: normalizedRecords,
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

    const resolvedPlayerId = String(playerId || '').trim();
    const normalizedCatalog = (catalog || [])
        .map((item) => ({
            ...item,
            id: resolveActivityKey(item),
        }))
        .filter((item) => item.id);
    const catalogById = new Map(normalizedCatalog.map((item) => [item.id, item]));

    const filteredRecords = resolvedPlayerId
        ? (records || []).filter((r) => {
            const recPlayerKey = resolvePlayerKey(r) || String(r?.player_id || '').trim();
            return recPlayerKey === resolvedPlayerId;
        })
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
                    ${normalizedCatalog.map((item) => `
                        <option value="${escapeHtml(item.id)}">${escapeHtml(String(item.title ?? ''))} (${escapeHtml(String(item.default_weight ?? 1.0))})</option>
                    `).join('')}
                </select>
                <input type="number" id="lbDayWeightInput" class="modal-select lb-weight-input" step="0.1" title="Вес записи">
                <button type="button" id="lbDayAddBtn" class="btn-primary">+ Запись</button>
            </div>
            <div class="lb-list">
                ${filteredRecords.map((rec) => {
                    const recId = resolveRecordKey(rec);
                    const recActId = String(rec?.activity_id || '').trim();
                    return `
                        <div class="lb-row" data-record-id="${escapeHtml(recId)}">
                            <select class="modal-select lb-rec-activity">
                                ${normalizedCatalog.map((item) => `
                                    <option value="${escapeHtml(item.id)}" ${item.id === recActId ? 'selected' : ''}>
                                        ${escapeHtml(String(item.title ?? ''))}
                                    </option>
                                `).join('')}
                            </select>
                            <input type="number" class="modal-select lb-weight-input lb-rec-weight" step="0.1" value="${escapeHtml(String(rec?.weight ?? rec?.details?.weight ?? 1.0))}">
                            <button type="button" class="btn-secondary lb-rec-save">Ок</button>
                            <button type="button" class="btn-danger lb-rec-delete">✕</button>
                        </div>
                    `;
                }).join('')}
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
        if (!activityId || !resolvedPlayerId || !gameId) return;
        const customWeight = weightEl?.value !== '' ? Number(weightEl.value) : null;

        addBtn.disabled = true;
        setDayStatus('');
        try {
            const res = await apiFetch('/api/lineup-balance/day-records', {
                method: 'POST',
                body: JSON.stringify({
                    game_id: String(gameId),
                    match_id: matchId ? String(matchId) : null,
                    player_id: resolvedPlayerId,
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
            const recordId = String(row?.getAttribute('data-record-id') || '').trim();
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
            const recordId = String(row?.getAttribute('data-record-id') || '').trim();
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