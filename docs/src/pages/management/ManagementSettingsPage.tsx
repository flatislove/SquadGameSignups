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

interface SettingsFormState {
  memberPriorityEnabled: boolean;
  memberPriorityWindowHours: number;
  signupDeadlineHours: number;
  auto_reserve: boolean;
  auto_promote_from_reserve: boolean;
  use_scoreboard: boolean;
  scoreboard_device_id: string;
  scoreboard_endpoint: string;
  update_score_from_actions: boolean;
  trueskill_include_substitutes: boolean;
  restrict_visibility_to_members: boolean;
}

const BOARD_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;

function normalizeBoardIdInput(raw: string): string {
  const candidate = raw.trim();
  return BOARD_ID_RE.test(candidate) ? candidate : "";
}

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
  deviceId: string,
  endpoint: string,
  notify = true
): void {
  if (typeof window === "undefined" || !targetCommunityId) return;
  const storageKey = `community_settings_${targetCommunityId}`;
  try {
    const raw = window.localStorage.getItem(storageKey);
    const prev = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const changed =
      prev.scoreboardEnabled !== useScoreboard ||
      prev.scoreboardDeviceId !== deviceId ||
      prev.scoreboardEndpoint !== endpoint;
    const next = {
      ...prev,
      scoreboardEnabled: useScoreboard,
      scoreboardDeviceId: deviceId,
      scoreboardEndpoint: endpoint,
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
    memberPriorityEnabled: true,
    memberPriorityWindowHours: 24,
    signupDeadlineHours: 2,
    auto_reserve: true,
    auto_promote_from_reserve: true,
    use_scoreboard: false,
    scoreboard_device_id: "",
    scoreboard_endpoint: "",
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
          typeof settingsObj.use_scoreboard === "boolean"
            ? settingsObj.use_scoreboard
            : Boolean(data.use_scoreboard);
        const loadedDeviceId =
          typeof settingsObj.scoreboard_device_id === "string"
            ? settingsObj.scoreboard_device_id.trim()
            : "";
        const loadedEndpoint =
          typeof settingsObj.scoreboard_endpoint === "string"
            ? settingsObj.scoreboard_endpoint.trim()
            : "";

        syncScoreboardLocalStorage(
          communityId,
          loadedUseScoreboard,
          loadedDeviceId,
          loadedEndpoint,
          false
        );

        setForm({
          memberPriorityEnabled:
            typeof settingsObj.member_priority_enabled === "boolean"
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
          scoreboard_device_id: loadedDeviceId,
          scoreboard_endpoint: loadedEndpoint,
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

    const rawDeviceId = form.scoreboard_device_id.trim();
    const normalizedDeviceId = normalizeBoardIdInput(rawDeviceId);
    if (rawDeviceId && !normalizedDeviceId) {
      setError(
        "ID устройства / табло может содержать только латиницу, цифры, '_' и '-' (до 32 символов)."
      );
      return;
    }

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
      const trimmedEndpoint = form.scoreboard_endpoint.trim();

      const mergedSettings = {
        ...(typeof basePreset.settings === "object" &&
        basePreset.settings !== null
          ? (basePreset.settings as Record<string, unknown>)
          : {}),
        member_priority_enabled: form.memberPriorityEnabled,
        member_priority_window_hours: form.memberPriorityWindowHours,
        signup_deadline_hours: form.signupDeadlineHours,
        auto_reserve: form.auto_reserve,
        auto_promote_from_reserve: effectiveAutoPromote,
        use_scoreboard: form.use_scoreboard,
        scoreboard_device_id: normalizedDeviceId,
        scoreboard_endpoint: trimmedEndpoint,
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
      setForm((prev) => ({
        ...prev,
        scoreboard_device_id: normalizedDeviceId,
        scoreboard_endpoint: trimmedEndpoint,
      }));
      setPresetRaw({ ...presetPayload, ...savedPreset });
      syncScoreboardLocalStorage(
        communityId,
        form.use_scoreboard,
        normalizedDeviceId,
        trimmedEndpoint,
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
            <div className="d-grid gap-3">
              <div className="form-check form-switch m-0 d-flex justify-content-between align-items-center ps-0">
                <label
                  htmlFor="memberPrioritySwitch"
                  className="form-check-label small fw-medium pe-2"
                >
                  Приоритет записи участникам группы
                </label>
                <input
                  id="memberPrioritySwitch"
                  className="form-check-input ms-0 flex-shrink-0"
                  type="checkbox"
                  role="switch"
                  disabled={!isManager || loading}
                  checked={form.memberPriorityEnabled}
                  onChange={(e) =>
                    setForm({ ...form, memberPriorityEnabled: e.target.checked })
                  }
                />
              </div>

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
                    !isManager || loading || !form.memberPriorityEnabled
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
                  Использование табло (синк через бэкенд)
                </label>
              </div>

              <div>
                <label
                  htmlFor="setting-scoreboard-device-id"
                  className="form-label small"
                >
                  ID устройства / доски табло
                </label>
                <input
                  id="setting-scoreboard-device-id"
                  type="text"
                  className="form-control form-control-sm bg-dark text-light border-secondary"
                  placeholder="Например: main или court-1"
                  disabled={!isManager || loading}
                  value={form.scoreboard_device_id}
                  onChange={(e) =>
                    setForm({ ...form, scoreboard_device_id: e.target.value })
                  }
                />
              </div>

              <div>
                <label
                  htmlFor="setting-scoreboard-endpoint"
                  className="form-label small"
                >
                  Устаревший адрес подключения (не используется при серверном синке)
                </label>
                <input
                  id="setting-scoreboard-endpoint"
                  type="text"
                  className="form-control form-control-sm bg-dark text-light border-secondary"
                  placeholder="Опционально для совместимости"
                  disabled={!isManager || loading}
                  value={form.scoreboard_endpoint}
                  onChange={(e) =>
                    setForm({ ...form, scoreboard_endpoint: e.target.value })
                  }
                />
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
