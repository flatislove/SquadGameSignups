import React, { useEffect, useState } from "react";
import type { UserCommunity } from "../../features/communities/communities.api";
import { isManagerRole } from "../../shared/community-role";
import { SubScreen } from "../../components/SubScreen";
import {
  getSelectedCommunityId,
  getSessionToken,
} from "../../features/auth/session-store";
import { buildApiUrl, useSignupSession } from "../../app/providers";
import { COMMUNITY_SETTINGS_UPDATED_EVENT } from "../../shared/scoreboard-settings";
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";

interface ManagementSettingsPageProps {
  community: UserCommunity;
  token?: string | null;
  apiBaseUrl?: string;
  onBack: () => void;
}

type SignupStrategyPreset = "fifo" | "members_first" | "custom";
type OverflowTarget = "reserve" | "suggested";
type PromoteOrder = "fifo" | "priority";

interface CustomStrategyConfig {
  prioritize_members: boolean;
  prioritize_paid_or_deposit: boolean;
  penalize_late_cancels: boolean;
  suggested_enter_main_if_earlier: boolean;
  promote_order: PromoteOrder;
  overflow_target: OverflowTarget;
  enforce_role_balance: boolean;
}

interface SettingsFormState {
  signupStrategy: SignupStrategyPreset;
  customStrategy: CustomStrategyConfig;
  memberPriorityEnabled: boolean;
  memberPriorityWindowHours: number;
  signupDeadlineHours: number;
  auto_reserve: boolean;
  auto_promote_from_reserve: boolean;
  use_scoreboard: boolean;
  update_score_from_actions: boolean;
  trueskill_include_substitutes: boolean;
  restrict_visibility_to_members: boolean;
}

const DEFAULT_CUSTOM_STRATEGY: CustomStrategyConfig = {
  prioritize_members: true,
  prioritize_paid_or_deposit: true,
  penalize_late_cancels: true,
  suggested_enter_main_if_earlier: false,
  promote_order: "fifo",
  overflow_target: "reserve",
  enforce_role_balance: false,
};

function resolveAuthToken(explicitToken?: string | null): string {
  if (explicitToken && explicitToken.trim()) {
    return explicitToken.trim();
  }
  const sessionToken = getSessionToken();
  if (sessionToken) {
    return sessionToken.trim();
  }
  for (const storage of [window.sessionStorage, window.localStorage]) {
    for (const key of [
      "squad_session_token",
      "auth_token",
      "access_token",
      "token",
      "initData",
    ]) {
      try {
        const val = storage.getItem(key);
        if (val && val.trim()) {
          return val.trim();
        }
      } catch {
        // Ignore storage errors
      }
    }
  }
  const tgInitData = (
    window as unknown as { Telegram?: { WebApp?: { initData?: string } } }
  ).Telegram?.WebApp?.initData;
  return tgInitData && tgInitData.trim() ? tgInitData.trim() : "";
}

function resolveDefaultPresetUrl(
  baseUrl: string | undefined,
  communityId: string
): string {
  const cleanBase = (baseUrl ?? "").trim().replace(/\/+$/, "");
  const encodedId = encodeURIComponent(communityId.trim());
  const path = `/communities/${encodedId}/presets/default`;
  const hasApiInBase = /\/api$/i.test(cleanBase);
  const normalizedPath = hasApiInBase ? path : `/api${path}`;
  return buildApiUrl(cleanBase, normalizedPath);
}

function syncScoreboardLocalStorage(
  targetCommunityId: string,
  useScoreboard: boolean,
  strategy: SignupStrategyPreset,
  customStrategy: CustomStrategyConfig,
  notify = true
): void {
  if (typeof window === "undefined" || !targetCommunityId) return;
  const storageKey = `community_settings_${targetCommunityId}`;
  try {
    const raw = window.localStorage.getItem(storageKey);
    const prev = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const changed =
      prev.scoreboardEnabled !== useScoreboard ||
      prev.signupStrategy !== strategy;
    const next = {
      ...prev,
      scoreboardEnabled: useScoreboard,
      signupStrategy: strategy,
      customStrategy,
    };
    window.localStorage.setItem(storageKey, JSON.stringify(next));
    if (notify && changed) {
      window.dispatchEvent(
        new CustomEvent(COMMUNITY_SETTINGS_UPDATED_EVENT, {
          detail: { communityId: targetCommunityId },
        })
      );
    }
  } catch {
    // Ignore storage errors
  }
}

function parseStrategy(raw: unknown): SignupStrategyPreset {
  if (raw === "fifo" || raw === "members_first" || raw === "custom") {
    return raw;
  }
  return "members_first";
}

function parseCustomStrategy(raw: unknown): CustomStrategyConfig {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_CUSTOM_STRATEGY };
  }
  const obj = raw as Record<string, unknown>;
  return {
    prioritize_members:
      typeof obj.prioritize_members === "boolean"
        ? obj.prioritize_members
        : DEFAULT_CUSTOM_STRATEGY.prioritize_members,
    prioritize_paid_or_deposit:
      typeof obj.prioritize_paid_or_deposit === "boolean"
        ? obj.prioritize_paid_or_deposit
        : DEFAULT_CUSTOM_STRATEGY.prioritize_paid_or_deposit,
    penalize_late_cancels:
      typeof obj.penalize_late_cancels === "boolean"
        ? obj.penalize_late_cancels
        : DEFAULT_CUSTOM_STRATEGY.penalize_late_cancels,
    suggested_enter_main_if_earlier:
      typeof obj.suggested_enter_main_if_earlier === "boolean"
        ? obj.suggested_enter_main_if_earlier
        : DEFAULT_CUSTOM_STRATEGY.suggested_enter_main_if_earlier,
    promote_order:
      obj.promote_order === "priority" ? "priority" : "fifo",
    overflow_target:
      obj.overflow_target === "suggested" ? "suggested" : "reserve",
    enforce_role_balance:
      typeof obj.enforce_role_balance === "boolean"
        ? obj.enforce_role_balance
        : DEFAULT_CUSTOM_STRATEGY.enforce_role_balance,
  };
}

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

  const [form, setForm] = useState<SettingsFormState>({
    signupStrategy: "members_first",
    customStrategy: { ...DEFAULT_CUSTOM_STRATEGY },
    memberPriorityEnabled: true,
    memberPriorityWindowHours: 24,
    signupDeadlineHours: 2,
    auto_reserve: true,
    auto_promote_from_reserve: true,
    use_scoreboard: false,
    update_score_from_actions: false,
    trueskill_include_substitutes: true,
    restrict_visibility_to_members: false,
  });

  const [presetId, setPresetId] = useState<string | null>(null);
  const [presetRaw, setPresetRaw] = useState<Record<string, unknown> | null>(
    null
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!communityId) return;
    let cancelled = false;

    const loadSettings = async () => {
      setLoading(true);
      setError(null);
      try {
        const authToken = resolveAuthToken(token);
        const res = await fetch(
          resolveDefaultPresetUrl(effectiveBaseUrl, communityId),
          {
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
          }
        );
        if (!res.ok) {
          if (res.status === 404) return;
          throw new Error(`Ошибка загрузки настроек (${res.status})`);
        }
        const data = (await res.json()) as Record<string, unknown>;
        if (cancelled) return;

        setPresetRaw(data);
        setPresetId(typeof data.id === "string" ? data.id : null);
        const settingsObj =
          data.settings && typeof data.settings === "object"
            ? (data.settings as Record<string, unknown>)
            : {};

        const loadedAutoReserve =
          typeof settingsObj.auto_reserve === "boolean"
            ? settingsObj.auto_reserve
            : true;
        const loadedAutoPromote =
          typeof settingsObj.auto_promote_from_reserve === "boolean"
            ? settingsObj.auto_promote_from_reserve
            : true;
        const loadedUseScoreboard =
          typeof data.use_scoreboard === "boolean"
            ? data.use_scoreboard
            : Boolean(settingsObj.use_scoreboard);

        const loadedStrategy = parseStrategy(settingsObj.signup_strategy);
        const loadedCustom = parseCustomStrategy(settingsObj.custom_strategy);

        syncScoreboardLocalStorage(
          communityId,
          loadedUseScoreboard,
          loadedStrategy,
          loadedCustom,
          false
        );

        setForm({
          signupStrategy: loadedStrategy,
          customStrategy: loadedCustom,
          memberPriorityEnabled:
            loadedStrategy === "fifo"
              ? false
              : typeof settingsObj.member_priority_enabled === "boolean"
                ? settingsObj.member_priority_enabled
                : true,
          memberPriorityWindowHours:
            typeof settingsObj.member_priority_window_hours === "number" &&
            Number.isFinite(settingsObj.member_priority_window_hours)
              ? settingsObj.member_priority_window_hours
              : 24,
          signupDeadlineHours:
            typeof settingsObj.signup_deadline_hours === "number" &&
            Number.isFinite(settingsObj.signup_deadline_hours)
              ? settingsObj.signup_deadline_hours
              : 2,
          auto_reserve: loadedAutoReserve,
          auto_promote_from_reserve: loadedAutoReserve
            ? loadedAutoPromote
            : false,
          use_scoreboard: loadedUseScoreboard,
          update_score_from_actions:
            typeof settingsObj.update_score_from_actions === "boolean"
              ? settingsObj.update_score_from_actions
              : false,
          trueskill_include_substitutes:
            typeof settingsObj.trueskill_include_substitutes === "boolean"
              ? settingsObj.trueskill_include_substitutes
              : true,
          restrict_visibility_to_members:
            typeof settingsObj.restrict_visibility_to_members === "boolean"
              ? settingsObj.restrict_visibility_to_members
              : false,
        });
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Не удалось загрузить настройки"
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadSettings();
    return () => {
      cancelled = true;
    };
  }, [effectiveBaseUrl, communityId, token]);

  const handleStrategySelect = (strategy: SignupStrategyPreset) => {
    setForm((prev) => ({
      ...prev,
      signupStrategy: strategy,
      memberPriorityEnabled:
        strategy === "fifo"
          ? false
          : strategy === "members_first"
            ? true
            : prev.customStrategy.prioritize_members,
      customStrategy:
        strategy === "fifo"
          ? {
              ...prev.customStrategy,
              prioritize_members: false,
              suggested_enter_main_if_earlier: true,
            }
          : strategy === "members_first"
            ? {
                ...prev.customStrategy,
                prioritize_members: true,
                suggested_enter_main_if_earlier: false,
              }
            : prev.customStrategy,
    }));
  };

  const handleAutoReserveChange = (enabled: boolean) => {
    setForm((prev) => ({
      ...prev,
      auto_reserve: enabled,
      auto_promote_from_reserve: enabled ? prev.auto_promote_from_reserve : false,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!communityId || saving || !isManager) return;

    setSaving(true);
    setError(null);
    setSavedMessage(null);

    const authToken = resolveAuthToken(token);
    try {
      const basePreset = presetRaw ?? {};
      const resolvedPresetId =
        presetId ?? (typeof basePreset.id === "string" ? basePreset.id : null);
      const effectiveAutoPromote =
        form.auto_reserve && form.auto_promote_from_reserve;
      const effectiveMemberPriority =
        form.signupStrategy === "fifo"
          ? false
          : form.signupStrategy === "members_first"
            ? true
            : form.customStrategy.prioritize_members;

      const mergedSettings = {
        ...(typeof basePreset.settings === "object" &&
        basePreset.settings !== null
          ? (basePreset.settings as Record<string, unknown>)
          : {}),
        signup_strategy: form.signupStrategy,
        custom_strategy: form.customStrategy,
        member_priority_enabled: effectiveMemberPriority,
        member_priority_window_hours: form.memberPriorityWindowHours,
        signup_deadline_hours: form.signupDeadlineHours,
        auto_reserve: form.auto_reserve,
        auto_promote_from_reserve: effectiveAutoPromote,
        use_scoreboard: form.use_scoreboard,
        update_score_from_actions: form.update_score_from_actions,
        trueskill_include_substitutes: form.trueskill_include_substitutes,
        restrict_visibility_to_members: form.restrict_visibility_to_members,
      };

      const presetPayload = {
        id: resolvedPresetId,
        community_id: communityId,
        name:
          typeof basePreset.name === "string"
            ? basePreset.name
            : "Основной пресет",
        default_player_limit: Number(basePreset.default_player_limit ?? 18),
        default_entry_fee: Number(basePreset.default_entry_fee ?? 0),
        default_start_time: String(basePreset.default_start_time ?? "19:00"),
        default_end_time: String(basePreset.default_end_time ?? "22:00"),
        game_day_weekday: basePreset.game_day_weekday ?? null,
        organizer_name: String(basePreset.organizer_name ?? ""),
        payment_details: String(basePreset.payment_details ?? ""),
        use_scoreboard: form.use_scoreboard,
        settings: mergedSettings,
        is_default: true,
      };

      const presetRes = await fetch(
        resolveDefaultPresetUrl(effectiveBaseUrl, communityId),
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify(presetPayload),
        }
      );
      if (!presetRes.ok) {
        throw new Error(`Ошибка сохранения настроек (${presetRes.status})`);
      }

      const savedPreset = (await presetRes.json()) as Record<string, unknown>;
      if (typeof savedPreset.id === "string") {
        setPresetId(savedPreset.id);
      }

      const persistedUseScoreboard =
        typeof savedPreset.use_scoreboard === "boolean"
          ? savedPreset.use_scoreboard
          : form.use_scoreboard;

      const mergedSaved = {
        ...presetPayload,
        ...savedPreset,
        use_scoreboard: persistedUseScoreboard,
        settings: {
          ...mergedSettings,
          ...(typeof savedPreset.settings === "object" &&
          savedPreset.settings !== null
            ? (savedPreset.settings as Record<string, unknown>)
            : {}),
          use_scoreboard: persistedUseScoreboard,
        },
      };

      setPresetRaw(mergedSaved);
      setForm((prev) => ({ ...prev, use_scoreboard: persistedUseScoreboard }));
      syncScoreboardLocalStorage(
        communityId,
        persistedUseScoreboard,
        form.signupStrategy,
        form.customStrategy,
        true
      );
      setSavedMessage("Настройки успешно сохранены");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не удалось сохранить настройки"
      );
    } finally {
      setSaving(false);
    }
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
          <div className="alert alert-danger py-2 px-3 small mb-3">
            {error}
          </div>
        )}

        {savedMessage && (
          <div className="alert alert-success py-2 px-3 small mb-3">
            {savedMessage}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="d-grid gap-3">
          <div className="card bg-body-tertiary border border-secondary-subtle rounded-3 p-3">
            <div
              className="small text-uppercase mb-3"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              Запись, приоритет и резерв
            </div>

            <div className="d-grid gap-2 mb-3">
              <div className="small text-body-secondary">Стратегия записи</div>
              <div className="btn-group" role="group" aria-label="Стратегия записи">
                <button
                  type="button"
                  disabled={!isManager || loading}
                  className={`btn btn-sm ${
                    form.signupStrategy === "fifo"
                      ? "btn-primary"
                      : "btn-outline-secondary text-light"
                  }`}
                  onClick={() => handleStrategySelect("fifo")}
                >
                  Живая очередь
                </button>
                <button
                  type="button"
                  disabled={!isManager || loading}
                  className={`btn btn-sm ${
                    form.signupStrategy === "members_first"
                      ? "btn-primary"
                      : "btn-outline-secondary text-light"
                  }`}
                  onClick={() => handleStrategySelect("members_first")}
                >
                  Свои первыми
                </button>
                <button
                  type="button"
                  disabled={!isManager || loading}
                  className={`btn btn-sm ${
                    form.signupStrategy === "custom"
                      ? "btn-primary"
                      : "btn-outline-secondary text-light"
                  }`}
                  onClick={() => handleStrategySelect("custom")}
                >
                  Кастом
                </button>
              </div>

              <div className="small text-body-secondary">
                {form.signupStrategy === "fifo" &&
                  "Без приоритетов: кто раньше записался (включая предложенных), тот в основе."}
                {form.signupStrategy === "members_first" &&
                  "Участники группы имеют приоритет над игроками не из группы."}
                {form.signupStrategy === "custom" &&
                  "Гибкие правила распределения в основу, резерв и промоута."}
              </div>
            </div>

            {form.signupStrategy === "custom" && (
              <div className="border border-secondary-subtle rounded-2 p-2 mb-3 d-grid gap-2 bg-dark bg-opacity-50">
                <div className="form-check form-switch m-0">
                  <input
                    id="custom-prioritize-members"
                    type="checkbox"
                    className="form-check-input"
                    disabled={!isManager || loading}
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
                    disabled={!isManager || loading}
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
                    disabled={!isManager || loading}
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
                    disabled={!isManager || loading}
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
                    disabled={!isManager || loading}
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
                    <label className="form-label small mb-1">Промоут из резерва</label>
                    <select
                      className="form-select form-select-sm bg-dark text-light border-secondary"
                      disabled={!isManager || loading}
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
                    <label className="form-label small mb-1">При переполнении</label>
                    <select
                      className="form-select form-select-sm bg-dark text-light border-secondary"
                      disabled={!isManager || loading}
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
              </div>
            )}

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
                  disabled={
                    !isManager || loading || form.signupStrategy === "fifo"
                  }
                  value={form.memberPriorityWindowHours}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      memberPriorityWindowHours: Number(e.target.value),
                    })
                  }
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
                  disabled={!isManager || loading}
                  value={form.signupDeadlineHours}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      signupDeadlineHours: Number(e.target.value),
                    })
                  }
                />
              </div>

              <div className="form-check form-switch pt-2 border-top border-secondary-subtle">
                <input
                  id="setting-auto-reserve"
                  type="checkbox"
                  className="form-check-input"
                  disabled={!isManager || loading}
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
                  disabled={!isManager || loading || !form.auto_reserve}
                  checked={form.auto_reserve && form.auto_promote_from_reserve}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      auto_promote_from_reserve: e.target.checked,
                    })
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
                  disabled={!isManager || loading}
                  checked={form.use_scoreboard}
                  onChange={(e) =>
                    setForm({ ...form, use_scoreboard: e.target.checked })
                  }
                />
                <label
                  htmlFor="setting-use-scoreboard"
                  className="form-check-label small"
                >
                  Использование табло
                </label>
              </div>

              <div className="form-check form-switch pt-2 border-top border-secondary-subtle">
                <input
                  id="setting-update-score-from-actions"
                  type="checkbox"
                  className="form-check-input"
                  disabled={!isManager || loading}
                  checked={form.update_score_from_actions}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      update_score_from_actions: e.target.checked,
                    })
                  }
                />
                <label
                  htmlFor="setting-update-score-from-actions"
                  className="form-check-label small"
                >
                  Обновлять счёт от активностей
                </label>
              </div>

              <div className="form-check form-switch">
                <input
                  id="setting-trueskill-subs"
                  type="checkbox"
                  className="form-check-input"
                  disabled={!isManager || loading}
                  checked={form.trueskill_include_substitutes}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      trueskill_include_substitutes: e.target.checked,
                    })
                  }
                />
                <label
                  htmlFor="setting-trueskill-subs"
                  className="form-check-label small"
                >
                  Учитывать замены при расчёте TrueSkill
                </label>
              </div>
            </div>
          </div>

          <div className="card bg-body-tertiary border border-secondary-subtle rounded-3 p-3">
            <div
              className="small text-uppercase mb-3"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              Видимость публикаций
            </div>
            <div className="form-check form-switch">
              <input
                id="setting-restrict-visibility"
                type="checkbox"
                className="form-check-input"
                disabled={!isManager || loading}
                checked={form.restrict_visibility_to_members}
                onChange={(e) =>
                  setForm({
                    ...form,
                    restrict_visibility_to_members: e.target.checked,
                  })
                }
              />
              <label
                htmlFor="setting-restrict-visibility"
                className="form-check-label small"
              >
                Показывать анонсы и матчи только участникам сообщества
              </label>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving || !isManager || loading}
            className="btn w-100 py-2 text-uppercase"
            style={PRIMARY_BTN_STYLE}
          >
            {saving ? "Сохранение..." : "Сохранить настройки"}
          </button>
        </form>
      </div>
    </SubScreen>
  );
};
