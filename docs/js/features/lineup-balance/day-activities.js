import { apiFetch } from '../../core/api.js';
import { escapeHtml } from '../../core/ui.js';

function resolveActivityKey(item) {
    if (!item || typeof item !== 'object') return '';
    for (const field of ['id', 'activity_id', 'activity_code', 'code', 'slug']) {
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

export async function initGroupActivityCatalog(container, groupId) {
    if (!container || !groupId) return;
    container.innerHTML = '<div class="settings-placeholder">Загрузка справочника группы...</div>';

    try {
        const data = await apiFetch(`/api/lineup-balance/groups/${encodeURIComponent(String(groupId))}/activities`);
        const rawActivities = Array.isArray(data?.activities) ? data.activities : [];
        const activities = rawActivities
            .map((act) => ({
                ...act,
                id: resolveActivityKey(act),
            }))
            .filter((act) => act.id);

        container.innerHTML = `
            <div class="items-list" id="lbActivitiesList">
                ${activities.length === 0
                    ? '<div class="empty-placeholder">Активностей пока нет</div>'
                    : activities.map((act) => `
                        <div class="entity-row" data-act-id="${escapeHtml(act.id)}">
                            <div class="entity-main">
                                <span class="entity-title">${escapeHtml(String(act.title ?? act.name ?? 'Активность'))}</span>
                                <span class="entity-sub">Вес: ${escapeHtml(String(act.default_weight ?? 1.0))}</span>
                            </div>
                        </div>
                    `).join('')
                }
            </div>
        `;
    } catch (err) {
        container.innerHTML = `<div class="settings-status is-error">Не удалось загрузить справочник: ${escapeHtml(err?.message || 'ошибка')}</div>`;
    }
}

export async function loadDayRecords(gameId, matchId = null) {
    if (!gameId) {
        return { records: [], summary: { total_records: 0, total_weight: 0 } };
    }

    const qs = new URLSearchParams({ game_id: String(gameId) });
    if (matchId) qs.set('match_id', String(matchId));

    const res = await apiFetch(`/api/lineup-balance/day-records?${qs.toString()}`);
    const normalizedRecords = (Array.isArray(res?.records) ? res.records : []).map((rec) => ({
        ...rec,
        id: resolveRecordKey(rec),
        player_id: resolvePlayerKey(rec) || String(rec?.player_id || ''),
        activity_id: resolveActivityKey(rec) || String(rec?.activity_id || ''),
    }));

    return {
        records: normalizedRecords,
        summary: res?.summary && typeof res.summary === 'object'
            ? res.summary
            : { total_records: normalizedRecords.length, total_weight: 0 },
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
} = {}) {
    if (!container) return;
    const count = Array.isArray(records) ? records.length : 0;
    const totalWeight = summary && summary.total_weight != null ? ` · вес: ${escapeHtml(String(summary.total_weight))}` : '';
    container.innerHTML = `<div class="lb-day-panel"><div class="lb-muted">Записей за день: ${count}${totalWeight}</div></div>`;
}