import React, { useEffect, useState } from "react";
import { isManagerRole } from "../../shared/community-role";
import { SubScreen } from "../../components/SubScreen";
import { getSelectedCommunityId } from "../../features/auth/session-store";
import { useSignupSession } from "../../app/providers";
import { fetchVenues, type Venue } from "../../features/venues/venues.api";
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";
import type { ManagementSettingsPageProps } from "./ManagementSettingsPage.types";
import {
  ManagementPresetsCard,
  type PresetVenueOption,
} from "./ManagementPresetsCard";
import { resolveAuthToken } from "./managementSettings.storage";
import { useManagementSettings } from "./useManagementSettings";

export const ManagementSettingsPage: React.FC<ManagementSettingsPageProps> = ({
  community,
  token,
  apiBaseUrl,
  onBack,
}) => {
  const { apiBaseUrl: sessionApiBaseUrl } = useSignupSession();
  const effectiveBaseUrl = apiBaseUrl || sessionApiBaseUrl;
  const communityId = String(community.id || getSelectedCommunityId() || "");
  const isManager = isManagerRole(community.role);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const {
    form,
    setForm,
    presetId,
    presetRaw,
    presets,
    presetsLoading,
    presetsSaving,
    savedStrategies,
    activeSavedStrategyId,
    loading,
    saving,
    error,
    savedMessage,
    handleAutoReserveChange,
    selectPreset,
    savePreset,
    deletePreset,
    saveStrategyToGroup,
    applySavedStrategy,
    saveSettings,
  } = useManagementSettings({
    community,
    communityId,
    effectiveBaseUrl,
    token,
    isManager,
  });

  const [venues, setVenues] = useState<PresetVenueOption[]>([]);
  const [venuesLoading, setVenuesLoading] = useState<boolean>(false);
  const [strategyName, setStrategyName] = useState("");
  const [selectedStrategyId, setSelectedStrategyId] = useState("");

  useEffect(() => {
    if (!communityId) {
      setVenues([]);
      return;
    }
    let cancelled = false;

    const loadVenues = async () => {
      setVenuesLoading(true);
      try {
        const authToken = resolveAuthToken(token);
        const list: Venue[] = await fetchVenues(communityId, authToken);
        if (cancelled) return;
        const activeOptions = list
          .filter((venue) => venue.is_active !== false)
          .map((venue) => ({
            id: String(venue.id),
            name: venue.name,
          }));
        setVenues(activeOptions);
      } catch {
        if (!cancelled) {
          setVenues([]);
        }
      } finally {
        if (!cancelled) {
          setVenuesLoading(false);
        }
      }
    };

    void loadVenues();
    return () => {
      cancelled = true;
    };
  }, [communityId, token, effectiveBaseUrl]);

  const isLocked = !isManager || loading || saving || presetsSaving;

  const handleSaveStrategy = () => {
    if (isLocked) return;
    const saved = saveStrategyToGroup(strategyName);
    if (saved) {
      setSelectedStrategyId(saved.id);
      setStrategyName("");
    }
  };

  const handleApplySelectedStrategy = () => {
    if (isLocked || !selectedStrategyId) return;
    applySavedStrategy(selectedStrategyId);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked) return;
    await saveSettings();
  };

  return (
    <SubScreen title="Настройки" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light">
        {!isManager && (
          <div className="alert alert-warning py-2 px-3 small mb-3">
            Изменение настроек доступно только организаторам и администраторам
            сообщества.
          </div>
        )}

        {loading && (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-3">
            <span
              className="spinner-border spinner-border-sm"
              style={{ color: ACCENT_COLOR }}
            />
            <span className="small">Загрузка настроек...</span>
          </div>
        )}

        {error && (
          <div className="alert alert-danger py-2 px-3 small mb-3" role="alert">
            {error}
          </div>
        )}

        {savedMessage && (
          <div className="alert alert-success py-2 px-3 small mb-3">
            {savedMessage}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="d-grid gap-3">
          <ManagementPresetsCard
            isManager={isManager}
            isLocked={isLocked}
            presetId={presetId}
            presetRaw={presetRaw}
            presets={presets}
            venues={venues}
            venuesLoading={venuesLoading}
            presetsLoading={presetsLoading}
            onSelectPreset={selectPreset}
            onSavePreset={savePreset}
            onDeletePreset={deletePreset}
          />

          <div className="card bg-body-tertiary border border-secondary-subtle rounded-3 p-3">
            <div
              className="small text-uppercase mb-3"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              Запись, приоритет и резерв
            </div>

            <div className="border border-secondary-subtle rounded-2 p-2 mb-3 d-grid gap-2 bg-dark bg-opacity-50">
              <div>
                <label
                  htmlFor="strategy-name-input"
                  className="form-label small mb-1"
                >
                  Название стратегии группы
                </label>
                <div className="input-group input-group-sm">
                  <input
                    id="strategy-name-input"
                    type="text"
                    className="form-control bg-body-tertiary text-light border-secondary"
                    placeholder="Например: Основа + оплата"
                    value={strategyName}
                    disabled={isLocked}
                    onChange={(e) => setStrategyName(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-outline-light"
                    disabled={isLocked}
                    onClick={handleSaveStrategy}
                  >
                    Сохранить стратегию
                  </button>
                </div>
              </div>

              <div className="form-check form-switch m-0">
                <input
                  id="custom-prioritize-members"
                  type="checkbox"
                  className="form-check-input"
                  disabled={isLocked}
                  checked={form.customStrategy.prioritize_members}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      memberPriorityEnabled: e.target.checked,
                      customStrategy: {
                        ...prev.customStrategy,
                        prioritize_members: e.target.checked,
                      },
                    }))
                  }
                />
                <label
                  htmlFor="custom-prioritize-members"
                  className="form-check-label small"
                >
                  Приоритет участникам группы
                </label>
              </div>

              <div className="form-check form-switch m-0">
                <input
                  id="custom-prioritize-paid"
                  type="checkbox"
                  className="form-check-input"
                  disabled={isLocked}
                  checked={form.customStrategy.prioritize_paid_or_deposit}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      customStrategy: {
                        ...prev.customStrategy,
                        prioritize_paid_or_deposit: e.target.checked,
                      },
                    }))
                  }
                />
                <label
                  htmlFor="custom-prioritize-paid"
                  className="form-check-label small"
                >
                  Выше при оплате или депозите от суммы взноса
                </label>
              </div>

              <div className="form-check form-switch m-0">
                <input
                  id="custom-penalize-late"
                  type="checkbox"
                  className="form-check-input"
                  disabled={isLocked}
                  checked={form.customStrategy.penalize_late_cancels}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      customStrategy: {
                        ...prev.customStrategy,
                        penalize_late_cancels: e.target.checked,
                      },
                    }))
                  }
                />
                <label
                  htmlFor="custom-penalize-late"
                  className="form-check-label small"
                >
                  Понижать за историю поздних отмен
                </label>
              </div>

              <div className="form-check form-switch m-0">
                <input
                  id="custom-suggested-earlier"
                  type="checkbox"
                  className="form-check-input"
                  disabled={isLocked}
                  checked={form.customStrategy.suggested_enter_main_if_earlier}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      customStrategy: {
                        ...prev.customStrategy,
                        suggested_enter_main_if_earlier: e.target.checked,
                      },
                    }))
                  }
                />
                <label
                  htmlFor="custom-suggested-earlier"
                  className="form-check-label small"
                >
                  Предложенные идут в основу по времени заявки
                </label>
              </div>

              <div className="form-check form-switch m-0">
                <input
                  id="custom-role-balance"
                  type="checkbox"
                  className="form-check-input"
                  disabled={isLocked}
                  checked={form.customStrategy.enforce_role_balance}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      customStrategy: {
                        ...prev.customStrategy,
                        enforce_role_balance: e.target.checked,
                      },
                    }))
                  }
                />
                <label
                  htmlFor="custom-role-balance"
                  className="form-check-label small"
                >
                  Учитывать квоты/роли при наборе состава
                </label>
              </div>

              <div className="row g-2 pt-1">
                <div className="col-6">
                  <label className="form-label small mb-1">
                    Промоут из резерва
                  </label>
                  <select
                    className="form-select form-select-sm bg-dark text-light border-secondary"
                    disabled={isLocked}
                    value={form.customStrategy.promote_order}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        customStrategy: {
                          ...prev.customStrategy,
                          promote_order:
                            e.target.value === "priority" ? "priority" : "fifo",
                        },
                      }))
                    }
                  >
                    <option value="fifo">Строго FIFO</option>
                    <option value="priority">По приоритету</option>
                  </select>
                </div>

                <div className="col-6">
                  <label className="form-label small mb-1">
                    При переполнении
                  </label>
                  <select
                    className="form-select form-select-sm bg-dark text-light border-secondary"
                    disabled={isLocked}
                    value={form.customStrategy.overflow_target}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        customStrategy: {
                          ...prev.customStrategy,
                          overflow_target:
                            e.target.value === "suggested"
                              ? "suggested"
                              : "reserve",
                        },
                      }))
                    }
                  >
                    <option value="reserve">В резерв</option>
                    <option value="suggested">На согласование</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 border-top border-secondary-subtle">
                <label
                  htmlFor="saved-strategy-select"
                  className="form-label small mb-1"
                >
                  Сохранённые стратегии группы
                </label>
                {savedStrategies.length === 0 ? (
                  <div className="small text-body-secondary">
                    Добавьте и сохраните стратегию, чтобы применить её к группе.
                  </div>
                ) : (
                  <div className="input-group input-group-sm">
                    <select
                      id="saved-strategy-select"
                      className="form-select bg-body-tertiary text-light border-secondary"
                      value={selectedStrategyId || activeSavedStrategyId || ""}
                      disabled={isLocked}
                      onChange={(e) => setSelectedStrategyId(e.target.value)}
                    >
                      <option value="">Выберите стратегию</option>
                      {savedStrategies.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                          {item.id === activeSavedStrategyId
                            ? " (активна)"
                            : ""}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={
                        isLocked ||
                        !(selectedStrategyId || activeSavedStrategyId)
                      }
                      onClick={handleApplySelectedStrategy}
                    >
                      Применить
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="d-grid gap-3">
              <div>
                <div className="d-flex justify-content-between align-items-center mb-1">
                  <label
                    htmlFor="memberPrioritySlider"
                    className="form-label small mb-0"
                  >
                    Окно приоритета участников
                  </label>
                  <span
                    className="small fw-semibold"
                    style={{
                      color: ACCENT_COLOR,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {form.memberPriorityWindowHours} ч
                  </span>
                </div>
                <input
                  id="memberPrioritySlider"
                  type="range"
                  className="form-range"
                  min={0}
                  max={72}
                  step={1}
                  disabled={isLocked}
                  value={form.memberPriorityWindowHours}
                  onChange={(e) => {
                    const nextHours = Number(e.target.value);
                    setForm((prev) => ({
                      ...prev,
                      memberPriorityWindowHours: nextHours,
                    }));
                  }}
                />
              </div>

              <div>
                <div className="d-flex justify-content-between align-items-center mb-1">
                  <label
                    htmlFor="signupDeadlineSlider"
                    className="form-label small mb-0"
                  >
                    Дедлайн записи (до начала игры)
                  </label>
                  <span
                    className="small fw-semibold"
                    style={{
                      color: ACCENT_COLOR,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {form.signupDeadlineHours} ч
                  </span>
                </div>
                <input
                  id="signupDeadlineSlider"
                  type="range"
                  className="form-range"
                  min={0}
                  max={48}
                  step={1}
                  disabled={isLocked}
                  value={form.signupDeadlineHours}
                  onChange={(e) => {
                    const nextHours = Number(e.target.value);
                    setForm((prev) => ({
                      ...prev,
                      signupDeadlineHours: nextHours,
                    }));
                  }}
                />
              </div>

              <div className="form-check form-switch pt-2 border-top border-secondary-subtle">
                <input
                  id="setting-auto-reserve"
                  type="checkbox"
                  className="form-check-input"
                  disabled={isLocked}
                  checked={form.auto_reserve}
                  onChange={(e) => handleAutoReserveChange(e.target.checked)}
                />
                <label
                  htmlFor="setting-auto-reserve"
                  className="form-check-label small"
                >
                  Логика резерва при заполнении состава
                </label>
              </div>

              <div className="form-check form-switch">
                <input
                  id="setting-auto-promote-reserve"
                  type="checkbox"
                  className="form-check-input"
                  disabled={isLocked || !form.auto_reserve}
                  checked={form.auto_reserve && form.auto_promote_from_reserve}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      auto_promote_from_reserve: e.target.checked,
                    }))
                  }
                />
                <label
                  htmlFor="setting-auto-promote-reserve"
                  className="form-check-label small"
                >
                  Автоперевод из резерва при освобождении места
                </label>
              </div>
            </div>
          </div>

          <div className="card bg-body-tertiary border border-secondary-subtle rounded-3 p-3">
            <div
              className="small text-uppercase mb-3"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              Матчи, табло и рейтинг
            </div>
            <div className="d-grid gap-3">
              <div className="form-check form-switch">
                <input
                  id="setting-use-scoreboard"
                  type="checkbox"
                  className="form-check-input"
                  disabled={isLocked}
                  checked={form.use_scoreboard}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      use_scoreboard: e.target.checked,
                    }))
                  }
                />
                <label
                  htmlFor="setting-use-scoreboard"
                  className="form-check-label small"
                >
                  Использование табло
                </label>
              </div>

              <div className="form-check form-switch">
                <input
                  id="setting-update-score-actions"
                  type="checkbox"
                  className="form-check-input"
                  disabled={isLocked}
                  checked={form.update_score_from_actions}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      update_score_from_actions: e.target.checked,
                    }))
                  }
                />
                <label
                  htmlFor="setting-update-score-actions"
                  className="form-check-label small"
                >
                  Автообновление счёта по игровым действиям
                </label>
              </div>

              <div className="form-check form-switch">
                <input
                  id="setting-restrict-visibility"
                  type="checkbox"
                  className="form-check-input"
                  disabled={isLocked}
                  checked={form.restrict_visibility_to_members}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      restrict_visibility_to_members: e.target.checked,
                    }))
                  }
                />
                <label
                  htmlFor="setting-restrict-visibility"
                  className="form-check-label small"
                >
                  Скрывать игры сообщества от посторонних
                </label>
              </div>
            </div>
          </div>

          {isManager && (
            <button
              type="submit"
              className="btn w-100 py-2 text-uppercase"
              style={PRIMARY_BTN_STYLE}
              disabled={saving || loading || presetsSaving}
            >
              {saving ? "Сохраняем..." : "Сохранить настройки"}
            </button>
          )}
        </form>
      </div>
    </SubScreen>
  );
};
