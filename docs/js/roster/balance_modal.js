import { apiFetch } from '../core/api.js';
import { escapeHtml } from '../core/ui.js';

function resolvePlayerKey(player) {
    if (!player || typeof player !== 'object') return '';
    for (const field of ['identity_key', 'player_id', 'telegram_id', 'user_id', 'id']) {
        const val = player[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

function normalizePlayerEntry(player) {
    const p = player && typeof player === 'object' ? player : {};
    const key = resolvePlayerKey(p);
    return {
        ...p,
        player_id: key || (p.player_id != null ? String(p.player_id).trim() : ''),
        identity_key: key || (p.identity_key != null ? String(p.identity_key).trim() : ''),
    };
}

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
    let togetherGroupsState = [];
    let apartPairsState = [];

    let modal = document.getElementById('lineupBalanceModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'lineupBalanceModal';
        modal.className = 'modal';
        modal.innerHTML = `
            <style>
                .lb-switch-row {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 12px;
                    margin: 4px 0 14px;
                    padding: 10px 12px;
                    border-radius: 10px;
                    background: rgba(255, 255, 255, 0.04);
                    border: 1px solid rgba(128, 128, 128, 0.22);
                    cursor: pointer;
                }
                .lb-switch-label {
                    font-size: 13px;
                    font-weight: 600;
                }
                .lb-switch {
                    position: relative;
                    display: inline-block;
                    width: 42px;
                    height: 24px;
                    flex-shrink: 0;
                }
                .lb-switch input {
                    opacity: 0;
                    width: 0;
                    height: 0;
                }
                .lb-slider {
                    position: absolute;
                    inset: 0;
                    border-radius: 999px;
                    background: rgba(148, 163, 184, 0.35);
                    transition: background 0.18s ease;
                }
                .lb-slider::before {
                    content: '';
                    position: absolute;
                    width: 18px;
                    height: 18px;
                    left: 3px;
                    top: 3px;
                    border-radius: 50%;
                    background: #ffffff;
                    transition: transform 0.18s ease;
                }
                .lb-switch input:checked + .lb-slider {
                    background: #3b82f6;
                }
                .lb-switch input:checked + .lb-slider::before {
                    transform: translateX(18px);
                }
                .lb-rules-box {
                    margin-bottom: 12px;
                    padding: 10px 12px;
                    border-radius: 10px;
                    background: rgba(255, 255, 255, 0.03);
                    border: 1px solid rgba(128, 128, 128, 0.2);
                }
                .lb-rules-head {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 8px;
                    margin-bottom: 8px;
                }
                .lb-rules-title {
                    font-size: 13px;
                    font-weight: 700;
                }
                .lb-rule-tags {
                    display: flex;
                    flex-direction: column;
                    gap: 6px;
                }
                .lb-rule-chip {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 8px;
                    padding: 6px 8px;
                    border-radius: 8px;
                    background: rgba(255, 255, 255, 0.05);
                    font-size: 12px;
                }
                .lb-rule-del {
                    border: none;
                    background: transparent;
                    color: #f87171;
                    font-weight: 700;
                    cursor: pointer;
                    padding: 2px 6px;
                }
                .lb-picker-backdrop {
                    position: fixed;
                    inset: 0;
                    z-index: 1200;
                    display: none;
                    align-items: center;
                    justify-content: center;
                    padding: 14px;
                    background: rgba(0, 0, 0, 0.72);
                }
                .lb-picker-backdrop.is-open {
                    display: flex;
                }
                .lb-picker-card {
                    width: 100%;
                    max-width: 440px;
                    max-height: 82vh;
                    overflow-y: auto;
                    padding: 14px;
                    border-radius: 12px;
                    background: var(--tg-theme-bg-color, #18191c);
                    color: var(--tg-theme-text-color, #ffffff);
                    border: 1px solid rgba(128, 128, 128, 0.3);
                }
                .lb-picker-list {
                    display: flex;
                    flex-direction: column;
                    gap: 6px;
                    margin: 10px 0 12px;
                    max-height: 260px;
                    overflow-y: auto;
                }
                .lb-picker-item {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 10px;
                    padding: 8px 10px;
                    border-radius: 8px;
                    background: rgba(255, 255, 255, 0.04);
                    cursor: pointer;
                    font-size: 13px;
                }
                .lb-col-variant {
                    display: flex;
                    flex-direction: column;
                    gap: 10px;
                }
                .lb-col-team {
                    display: flex;
                    flex-direction: column;
                    gap: 4px;
                    padding: 8px 10px;
                    border-radius: 8px;
                    background: rgba(255, 255, 255, 0.03);
                    border: 1px solid rgba(128, 128, 128, 0.18);
                }
                .lb-col-team-name {
                    font-size: 13px;
                    font-weight: 700;
                }
                .lb-col-player {
                    font-size: 12px;
                    padding-left: 8px;
                    opacity: 0.92;
                }
            </style>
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

                <label class="lb-switch-row" for="lbBalancedGender">
                    <span class="lb-switch-label">Одинаковое число девушек и парней</span>
                    <span class="lb-switch">
                        <input type="checkbox" id="lbBalancedGender">
                        <span class="lb-slider"></span>
                    </span>
                </label>

                <div class="lb-rules-box">
                    <div class="lb-rules-head">
                        <span class="lb-rules-title">Связки и разделения</span>
                        <button type="button" id="lbOpenRulesPopupBtn" class="btn-secondary" style="width:auto;padding:6px 10px;font-size:12px;">Настроить</button>
                    </div>
                    <div id="lbRulesSummary" class="lb-rule-tags"></div>
                </div>

                <div class="modal-actions-row lb-actions-gap">
                    <button type="button" id="lbCalculateBtn" class="btn-primary modal-btn-half">Подобрать 5 вариантов</button>
                    <button type="button" id="lbCloseBtn" class="btn-secondary modal-btn-half">Закрыть</button>
                </div>

                <div id="lbLoading" class="lb-loading">Расчёт по TrueSkill...</div>
                <div id="lbVariants" class="lb-variants"></div>
            </div>

            <div id="lbRulesPickerModal" class="lb-picker-backdrop" aria-hidden="true">
                <div class="lb-picker-card">
                    <h4 style="margin:0 0 8px;">Выбор игроков для категории</h4>
                    <div class="form-group" style="margin-bottom:8px;">
                        <label for="lbRuleModeSelect">Категория</label>
                        <select id="lbRuleModeSelect" class="modal-select">
                            <option value="together">Вместе (одна команда)</option>
                            <option value="apart">Порозь (разные команды)</option>
                        </select>
                    </div>
                    <div id="lbRulePlayersList" class="lb-picker-list"></div>
                    <div class="modal-actions-row lb-actions-gap">
                        <button type="button" id="lbApplyRuleBtn" class="btn-primary modal-btn-half">Добавить</button>
                        <button type="button" id="lbCancelRuleBtn" class="btn-secondary modal-btn-half">Отмена</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    const getNameMap = (playersList) => {
        const map = new Map();
        (playersList || []).forEach((p, idx) => {
            const key = resolvePlayerKey(p);
            const label = p?.name || (key ? `Игрок ${idx + 1}` : `Игрок ${idx + 1}`);
            if (key) map.set(key, label);
        });
        return map;
    };

    const renderRulesSummary = () => {
        const box = document.getElementById('lbRulesSummary');
        if (!box) return;

        const rawPlayers = typeof getPlayers === 'function' ? getPlayers() : [];
        const players = (Array.isArray(rawPlayers) ? rawPlayers : []).map(normalizePlayerEntry);
        const nameMap = getNameMap(players);

        const chips = [];
        togetherGroupsState.forEach((grp, idx) => {
            const labels = grp.map((id) => nameMap.get(id) || id).join(', ');
            chips.push(`
                <div class="lb-rule-chip">
                    <span><b>Вместе:</b> ${escapeHtml(labels)}</span>
                    <button type="button" class="lb-rule-del" data-rule-type="together" data-rule-idx="${idx}">✕</button>
                </div>
            `);
        });
        apartPairsState.forEach((grp, idx) => {
            const labels = grp.map((id) => nameMap.get(id) || id).join(', ');
            chips.push(`
                <div class="lb-rule-chip">
                    <span><b>Порозь:</b> ${escapeHtml(labels)}</span>
                    <button type="button" class="lb-rule-del" data-rule-type="apart" data-rule-idx="${idx}">✕</button>
                </div>
            `);
        });

        box.innerHTML = chips.length
            ? chips.join('')
            : '<div class="lb-muted">Ограничения не заданы</div>';

        box.querySelectorAll('.lb-rule-del').forEach((btn) => {
            btn.addEventListener('click', () => {
                const rType = btn.getAttribute('data-rule-type');
                const rIdx = Number(btn.getAttribute('data-rule-idx'));
                if (rType === 'together') {
                    togetherGroupsState.splice(rIdx, 1);
                } else if (rType === 'apart') {
                    apartPairsState.splice(rIdx, 1);
                }
                renderRulesSummary();
            });
        });
    };

    const openRulesPicker = () => {
        const picker = document.getElementById('lbRulesPickerModal');
        const listEl = document.getElementById('lbRulePlayersList');
        if (!picker || !listEl) return;

        const rawPlayers = typeof getPlayers === 'function' ? getPlayers() : [];
        const players = (Array.isArray(rawPlayers) ? rawPlayers : []).map(normalizePlayerEntry);
        const pickedIds = new Set();

        listEl.innerHTML = players.map((p, idx) => {
            const key = resolvePlayerKey(p) || `p_${idx}`;
            const label = p.name || `Игрок ${idx + 1}`;
            return `
                <label class="lb-picker-item">
                    <span>${escapeHtml(label)}</span>
                    <span class="lb-switch">
                        <input type="checkbox" data-pick-key="${escapeHtml(key)}">
                        <span class="lb-slider"></span>
                    </span>
                </label>
            `;
        }).join('');

        listEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
            cb.addEventListener('change', () => {
                const k = cb.getAttribute('data-pick-key');
                if (!k) return;
                if (cb.checked) pickedIds.add(k);
                else pickedIds.delete(k);
            });
        });

        const applyBtn = document.getElementById('lbApplyRuleBtn');
        const cancelBtn = document.getElementById('lbCancelRuleBtn');
        const modeSel = document.getElementById('lbRuleModeSelect');

        const closePicker = () => {
            picker.classList.remove('is-open');
            picker.setAttribute('aria-hidden', 'true');
        };

        if (applyBtn) {
            applyBtn.onclick = () => {
                const selected = Array.from(pickedIds);
                if (selected.length >= 2) {
                    if (modeSel?.value === 'apart') {
                        apartPairsState.push(selected);
                    } else {
                        togetherGroupsState.push(selected);
                    }
                    renderRulesSummary();
                }
                closePicker();
            };
        }
        if (cancelBtn) {
            cancelBtn.onclick = closePicker;
        }
        picker.onclick = (e) => {
            if (e.target === picker) closePicker();
        };

        picker.classList.add('is-open');
        picker.setAttribute('aria-hidden', 'false');
    };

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

        renderRulesSummary();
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

    const rulesPopupBtn = document.getElementById('lbOpenRulesPopupBtn');
    if (rulesPopupBtn && !rulesPopupBtn.dataset.lbBound) {
        rulesPopupBtn.dataset.lbBound = 'true';
        rulesPopupBtn.addEventListener('click', openRulesPicker);
    }

    const closeBtn = document.getElementById('lbCloseBtn');
    if (closeBtn && !closeBtn.dataset.lbBound) {
        closeBtn.dataset.lbBound = 'true';
        closeBtn.addEventListener('click', close);
    }

    const calcBtn = document.getElementById('lbCalculateBtn');
    if (calcBtn && !calcBtn.dataset.lbBound) {
        calcBtn.dataset.lbBound = 'true';
        calcBtn.addEventListener('click', async () => {
            const loadingEl = document.getElementById('lbLoading');
            const variantsEl = document.getElementById('lbVariants');

            const rawPlayers = typeof getPlayers === 'function' ? getPlayers() : [];
            const players = (Array.isArray(rawPlayers) ? rawPlayers : []).map(normalizePlayerEntry);
            const teamNames = typeof getTeamNames === 'function' ? getTeamNames() : [];
            const rawUnassigned = typeof getUnassignedPlayerIds === 'function' ? getUnassignedPlayerIds() : [];
            const unassignedIds = (Array.isArray(rawUnassigned) ? rawUnassigned : [])
                .map((id) => String(id ?? '').trim())
                .filter(Boolean);
            const teamsCount = Math.min(8, Math.max(2, Number(document.getElementById('lbTeamsCount')?.value) || 3));
            const teamSize = Math.min(12, Math.max(1, Number(document.getElementById('lbTeamSize')?.value) || 6));
            const balancedGender = Boolean(document.getElementById('lbBalancedGender')?.checked);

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
                        together_groups: togetherGroupsState,
                        apart_pairs: apartPairsState,
                        team_names: teamNames,
                        unassigned_player_ids: unassignedIds,
                        players,
                        variants_count: 5,
                    }),
                });

                const variants = Array.isArray(response?.variants) ? response.variants : [];
                const namesById = getNameMap(players);

                if (variantsEl) {
                    if (variants.length === 0) {
                        variantsEl.innerHTML = '<div class="lb-error">Не удалось подобрать варианты под текущие ограничения.</div>';
                        return;
                    }

                    variantsEl.innerHTML = variants
                        .map((variant, vIdx) => {
                            const assignedIds = new Set();
                            const variantId = variant.variant_id ?? (vIdx + 1);
                            const variantTitle = variant.label
                                ? `Вариант ${variantId} — ${variant.label}`
                                : `Вариант ${variantId}`;

                            const teamBlocks = (variant.teams || [])
                                .map((team, tIdx) => {
                                    const ids = Array.isArray(team.player_ids) ? team.player_ids : [];
                                    ids.forEach((id) => assignedIds.add(String(id).trim()));
                                    const playersRows = ids.length
                                        ? ids
                                            .map((id) => {
                                                const k = String(id ?? '').trim();
                                                return `<div class="lb-col-player">• ${escapeHtml(namesById.get(k) || k)}</div>`;
                                            })
                                            .join('')
                                        : '<div class="lb-col-player">• Нет игроков</div>';

                                    return `
                                        <div class="lb-col-team">
                                            <div class="lb-col-team-name">${escapeHtml(team.name || `Команда ${tIdx + 1}`)}</div>
                                            ${playersRows}
                                        </div>
                                    `;
                                })
                                .join('');

                            const benchPlayers = players.filter((p) => {
                                const k = resolvePlayerKey(p);
                                return k && !assignedIds.has(k);
                            });

                            const benchBlock = benchPlayers.length > 0
                                ? `
                                    <div class="lb-col-team">
                                        <div class="lb-col-team-name">Нераспределённые</div>
                                        ${benchPlayers.map((p, idx) => `<div class="lb-col-player">• ${escapeHtml(p.name || `Игрок ${idx + 1}`)}</div>`).join('')}
                                    </div>
                                `
                                : '';

                            return `
                                <div class="lb-variant-card">
                                    <div class="lb-variant-top">
                                        <span class="lb-variant-title">${escapeHtml(variantTitle)}</span>
                                        <button type="button" class="btn-primary lb-pick-btn" data-variant-id="${escapeHtml(String(variantId))}">Применить</button>
                                    </div>
                                    <div class="lb-col-variant">${teamBlocks}${benchBlock}</div>
                                </div>
                            `;
                        })
                        .join('');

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