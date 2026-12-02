import { apiFetch } from '../../core/api.js';
import { escapeHtml } from '../../core/ui.js';

export function mountBalanceModal({
    triggerBtnId = null,
    getGameId,
    getGroupId,
    getPlayers,
    getTeamNames,
    getUnassignedPlayerIds,
    onSelectVariant,
}) {
    let modal = document.getElementById('lineupBalanceModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'lineupBalanceModal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content lb-modal-dialog">
                <h3 class="modal-title">⚡ Деление по TrueSkill</h3>
                <div class="lb-two-col">
                    <div class="form-group">
                        <label for="lbTeamsCount">Количество команд</label>
                        <input type="number" id="lbTeamsCount" class="modal-select" min="2" max="8" value="3">
                    </div>
                    <div class="form-group">
                        <label for="lbTeamSize">Игроков в команде</label>
                        <input type="number" id="lbTeamSize" class="modal-select" min="1" max="12" value="6">
                    </div>
                </div>
                <div class="modal-actions-row lb-actions-gap">
                    <button type="button" id="lbCalculateBtn" class="btn-primary modal-btn-half">Подобрать 5 вариантов</button>
                    <button type="button" id="lbCloseBtn" class="btn-secondary modal-btn-half">Закрыть</button>
                </div>
                <div id="lbLoading" class="lb-loading">Расчёт по TrueSkill...</div>
                <div id="lbVariants" class="lb-variants"></div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    const close = () => modal.classList.remove('is-open');
    const open = () => modal.classList.add('is-open');

    document.getElementById('lbCloseBtn')?.addEventListener('click', close);
    if (triggerBtnId) {
        document.getElementById(triggerBtnId)?.addEventListener('click', open);
    }

    document.getElementById('lbCalculateBtn')?.addEventListener('click', async () => {
        const loadingEl = document.getElementById('lbLoading');
        const variantsEl = document.getElementById('lbVariants');
        const calcBtn = document.getElementById('lbCalculateBtn');
        if (!calcBtn) return;

        calcBtn.disabled = true;
        loadingEl?.classList.add('is-visible');
        if (variantsEl) variantsEl.innerHTML = '';

        try {
            const rawPlayers = typeof getPlayers === 'function' ? getPlayers() : [];
            const response = await apiFetch('/api/lineup-balance/split', {
                method: 'POST',
                body: JSON.stringify({
                    game_id: String(getGameId ? getGameId() || '' : ''),
                    group_id: getGroupId ? (getGroupId() ? String(getGroupId()) : null) : null,
                    teams_count: Number(document.getElementById('lbTeamsCount')?.value) || 3,
                    team_size: Number(document.getElementById('lbTeamSize')?.value) || 6,
                    balanced_gender: false,
                    together_groups: [],
                    apart_pairs: [],
                    team_names: typeof getTeamNames === 'function' ? getTeamNames() : [],
                    unassigned_player_ids: typeof getUnassignedPlayerIds === 'function' ? getUnassignedPlayerIds() : [],
                    players: rawPlayers,
                    variants_count: 5,
                }),
            });

            const variants = Array.isArray(response?.variants) ? response.variants : [];
            if (variantsEl) {
                if (!variants.length) {
                    variantsEl.innerHTML = '<div class="lb-error">Не удалось подобрать варианты под текущие ограничения.</div>';
                    return;
                }
                variantsEl.innerHTML = variants.map((v, i) => `
                    <div class="lb-variant-card">
                        <div class="lb-variant-top">
                            <span class="lb-variant-title">Вариант ${v.variant_id ?? (i + 1)}</span>
                            <button type="button" class="btn-primary lb-pick-btn" data-variant-id="${v.variant_id ?? (i + 1)}">Применить</button>
                        </div>
                    </div>
                `).join('');

                variantsEl.querySelectorAll('.lb-pick-btn').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const vid = String(btn.getAttribute('data-variant-id'));
                        const picked = variants.find((item, idx) => String(item.variant_id ?? (idx + 1)) === vid);
                        if (picked && typeof onSelectVariant === 'function') {
                            onSelectVariant(picked);
                        }
                        close();
                    });
                });
            }
        } catch (err) {
            if (variantsEl) {
                variantsEl.innerHTML = `<div class="lb-error">Ошибка расчёта: ${escapeHtml(err?.message || 'ошибка')}</div>`;
            }
        } finally {
            calcBtn.disabled = false;
            loadingEl?.classList.remove('is-visible');
        }
    });

    return { open, close };
}
