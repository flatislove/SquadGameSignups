import { apiFetch } from '../core/api.js';
import { escapeHtml } from '../core/ui.js';

export function mountBalanceModal({
    triggerBtnId = null,
    getGameId,
    getGroupId,
    getPlayers,
    getTeamNames,
    getUnassignedPlayerIds,
    getInitialConfig,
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

                <label class="lb-gender-check">
                    <input type="checkbox" id="lbBalancedGender">
                    <span>Одинаковое число девушек и парней</span>
                </label>

                <div class="form-group">
                    <label for="lbTogether">Вместе (одна строка — одна связка, ID или имена через запятую)</label>
                    <textarea id="lbTogether" class="lb-textarea" rows="2" placeholder="Игрок 1, Игрок 2"></textarea>
                </div>

                <div class="form-group">
                    <label for="lbApart">Порозь (одна строка — пара, ID или имена через запятую)</label>
                    <textarea id="lbApart" class="lb-textarea" rows="2" placeholder="Игрок 3, Игрок 4"></textarea>
                </div>

                <div class="modal-actions-row lb-actions-gap">
                    <button type="button" id="lbCalculateBtn" class="btn-primary modal-btn-half">Подобрать 5 вариантов</button>
                    <button type="button" id="lbCloseBtn" class="btn-secondary modal-btn-half">Закрыть</button>
                </div>

                <div id="lbLoading" class="lb-loading">Расчёт по TrueSkill (μ, σ)...</div>
                <div id="lbVariants" class="lb-variants"></div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    const close = () => modal.classList.remove('is-open');
    const open = () => {
        const variantsEl = document.getElementById('lbVariants');
        const loadingEl = document.getElementById('lbLoading');
        if (variantsEl) variantsEl.innerHTML = '';
        if (loadingEl) loadingEl.classList.remove('is-visible');

        if (typeof getInitialConfig === 'function') {
            const cfg = getInitialConfig() || {};
            const teamsInput = document.getElementById('lbTeamsCount');
            const sizeInput = document.getElementById('lbTeamSize');
            const genderCheck = document.getElementById('lbBalancedGender');

            if (teamsInput && Number.isFinite(Number(cfg.teamsCount))) {
                teamsInput.value = String(Math.min(8, Math.max(2, Number(cfg.teamsCount))));
            }
            if (sizeInput && Number.isFinite(Number(cfg.teamSize))) {
                sizeInput.value = String(Math.min(12, Math.max(1, Number(cfg.teamSize))));
            }
            if (genderCheck && typeof cfg.balancedGender === 'boolean') {
                genderCheck.checked = cfg.balancedGender;
            }
        }

        modal.classList.add('is-open');
    };

    if (!modal.dataset.lbBackdropBound) {
        modal.dataset.lbBackdropBound = 'true';
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                close();
            }
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && modal.classList.contains('is-open')) {
                close();
            }
        });
    }

    if (triggerBtnId) {
        const triggerBtn = document.getElementById(triggerBtnId);
        if (triggerBtn && !triggerBtn.dataset.lbBound) {
            triggerBtn.dataset.lbBound = 'true';
            triggerBtn.addEventListener('click', open);
        }
    }

    const closeBtn = document.getElementById('lbCloseBtn');
    if (closeBtn && !closeBtn.dataset.lbBound) {
        closeBtn.dataset.lbBound = 'true';
        closeBtn.addEventListener('click', close);
    }

    const parseGroups = (raw, playersList) => {
        const lookup = new Map();
        (playersList || []).forEach((p) => {
            if (p.player_id != null) lookup.set(String(p.player_id).trim().toLowerCase(), String(p.player_id));
            if (p.name) lookup.set(String(p.name).trim().toLowerCase(), String(p.player_id));
        });

        return String(raw || '')
            .split('\n')
            .map((line) =>
                line
                    .split(',')
                    .map((item) => item.trim())
                    .filter(Boolean)
                    .map((item) => lookup.get(item.toLowerCase()) || item)
            )
            .filter((group) => group.length >= 2);
    };

    const calcBtn = document.getElementById('lbCalculateBtn');
    if (calcBtn && !calcBtn.dataset.lbBound) {
        calcBtn.dataset.lbBound = 'true';
        calcBtn.addEventListener('click', async () => {
            const loadingEl = document.getElementById('lbLoading');
            const variantsEl = document.getElementById('lbVariants');

            const players = typeof getPlayers === 'function' ? getPlayers() : [];
            const teamNames = typeof getTeamNames === 'function' ? getTeamNames() : [];
            const unassignedIds = typeof getUnassignedPlayerIds === 'function' ? getUnassignedPlayerIds() : [];
            const teamsCount = Math.min(8, Math.max(2, Number(document.getElementById('lbTeamsCount')?.value) || 3));
            const teamSize = Math.min(12, Math.max(1, Number(document.getElementById('lbTeamSize')?.value) || 6));
            const balancedGender = Boolean(document.getElementById('lbBalancedGender')?.checked);
            const togetherGroups = parseGroups(document.getElementById('lbTogether')?.value, players);
            const apartPairs = parseGroups(document.getElementById('lbApart')?.value, players);

            calcBtn.disabled = true;
            loadingEl?.classList.add('is-visible');
            if (variantsEl) variantsEl.innerHTML = '';

            try {
                const response = await apiFetch('/api/lineup-balance/split', {
                    method: 'POST',
                    body: JSON.stringify({
                        game_id: String(getGameId ? getGameId() || '' : ''),
                        group_id: getGroupId ? (getGroupId() ? String(getGroupId()) : null) : null,
                        teams_count: teamsCount,
                        team_size: teamSize,
                        balanced_gender: balancedGender,
                        together_groups: togetherGroups,
                        apart_pairs: apartPairs,
                        team_names: teamNames,
                        unassigned_player_ids: unassignedIds,
                        players,
                        variants_count: 5,
                    }),
                });

                const variants = Array.isArray(response?.variants) ? response.variants : [];
                const namesById = new Map((players || []).map((p) => [String(p.player_id), p.name || p.player_id]));

                if (variantsEl) {
                    if (variants.length === 0) {
                        variantsEl.innerHTML = '<div class="lb-error">Не удалось подобрать варианты под текущие ограничения.</div>';
                        return;
                    }

                    variantsEl.innerHTML = variants
                        .map((variant) => {
                            const m = variant.metrics || {};
                            const assignedIds = new Set();

                            const teamLines = (variant.teams || [])
                                .map((team) => {
                                    const ids = Array.isArray(team.player_ids) ? team.player_ids : [];
                                    ids.forEach((id) => assignedIds.add(String(id)));
                                    const memberNames = ids
                                        .map((id) => escapeHtml(namesById.get(String(id)) || id))
                                        .join(', ');
                                    const gc = team.gender_counts || {};
                                    const genderHint = balancedGender
                                        ? ` · М:${gc.male ?? 0}/Ж:${gc.female ?? 0}`
                                        : '';
                                    return `<div class="lb-team-row"><strong>${escapeHtml(team.name)}</strong> (μ≈${team.avg_mu}, σ≈${team.avg_sigma}${genderHint}): ${memberNames || '—'}</div>`;
                                })
                                .join('');

                            const benchNames = (players || [])
                                .filter((p) => !assignedIds.has(String(p.player_id)))
                                .map((p) => escapeHtml(p.name || p.player_id));

                            const benchLine = benchNames.length > 0
                                ? `<div class="lb-team-row"><em>Вне слотов (нераспределённые):</em> ${benchNames.join(', ')}</div>`
                                : '';

                            return `
                                <div class="lb-variant-card">
                                    <div class="lb-variant-top">
                                        <span class="lb-variant-title">#${variant.variant_id} ${escapeHtml(variant.label)}</span>
                                        <button type="button" class="btn-primary lb-pick-btn" data-variant-id="${variant.variant_id}">Применить</button>
                                    </div>
                                    <div class="lb-variant-metrics">
                                        Δμ: <strong>${m.mu_spread}</strong> · σ: <strong>${m.avg_sigma}</strong> ·
                                        Вместе: <strong>${m.together_satisfied}/${m.together_total}</strong> ·
                                        Порозь: <strong>${m.apart_satisfied}/${m.apart_total}</strong> ·
                                        Пол: <strong>${m.gender_balanced ? 'баланс' : 'частично'}</strong>
                                    </div>
                                    <div class="lb-variant-teams">${teamLines}${benchLine}</div>
                                </div>
                            `;
                        })
                        .join('');

                    variantsEl.querySelectorAll('.lb-pick-btn').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            const vid = Number(btn.getAttribute('data-variant-id'));
                            const picked = variants.find((item) => Number(item.variant_id) === vid);
                            if (picked && typeof onSelectVariant === 'function') {
                                onSelectVariant(picked);
                            }
                            close();
                        });
                    });
                }
            } catch (err) {
                if (variantsEl) {
                    variantsEl.innerHTML = `<div class="lb-error">Ошибка расчёта: ${escapeHtml(err?.message || 'неизвестная ошибка')}</div>`;
                }
            } finally {
                calcBtn.disabled = false;
                loadingEl?.classList.remove('is-visible');
            }
        });
    }

    return { open, close };
}