import React, { useEffect, useState } from "react";
import type { UserCommunity } from "../../features/communities/communities.api";
import { isManagerRole } from "../../shared/community-role";
import { SubScreen } from "../../components/SubScreen";
import { getSelectedCommunityId } from "../../features/auth/session-store";
import { buildApiUrl, useSignupSession } from "../../app/providers";
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";

interface ManagementSettingsPageProps {
  community: UserCommunity;
  apiBaseUrl?: string;
  onBack: () => void;
}

interface SettingsFormState {
  is_active: boolean;
  use_scoreboard: boolean;
  auto_reserve: boolean;
}

function resolveAuthToken(): string {
  for (const storage of [window.sessionStorage, window.localStorage]) {
    for (const key of ["squad_session_token", "auth_token", "access_token", "token", "initData"]) {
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

export const ManagementSettingsPage: React.FC<ManagementSettingsPageProps> = ({
  community,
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
    is_active: community.is_active ?? true,
    use_scoreboard: false,
    auto_reserve: true,
  });

  const [presetId, setPresetId] = useState<string | null>(null);
  const [presetRaw, setPresetRaw] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    setForm((prev) => ({
      ...prev,
      is_active: community.is_active ?? true,
    }));
  }, [community.id, community.is_active]);

  useEffect(() => {
    if (!communityId) return;
    let cancelled = false;

    const loadSettings = async () => {
      setLoading(true);
      setError(null);
      try {
        const token = resolveAuthToken();
        const res = await fetch(
          buildApiUrl(effectiveBaseUrl, `/api/communities/${communityId}/presets/default`),
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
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

        setForm((prev) => ({
          ...prev,
          use_scoreboard:
            typeof data.use_scoreboard === "boolean"
              ? data.use_scoreboard
              : Boolean(settingsObj.use_scoreboard),
          auto_reserve:
            typeof settingsObj.auto_reserve === "boolean"
              ? Boolean(settingsObj.auto_reserve)
              : true,
        }));
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Не удалось загрузить настройки");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadSettings();
    return () => {
      cancelled = true;
    };
  }, [effectiveBaseUrl, communityId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!communityId || saving || !isManager) return;
    setSaving(true);
    setError(null);
    setSavedMessage(null);

    const token = resolveAuthToken();
    try {
      const commRes = await fetch(
        buildApiUrl(effectiveBaseUrl, `/api/communities/${communityId}`),
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ is_active: form.is_active }),
        }
      );
      if (!commRes.ok) {
        throw new Error(`Ошибка сохранения статуса сообщества (${commRes.status})`);
      }

      const basePreset = presetRaw ?? {};
      const mergedSettings = {
        ...(typeof basePreset.settings === "object" && basePreset.settings !== null
          ? (basePreset.settings as Record<string, unknown>)
          : {}),
        use_scoreboard: form.use_scoreboard,
        auto_reserve: form.auto_reserve,
      };

      const presetPayload = {
        id: presetId,
        community_id: communityId,
        name: typeof basePreset.name === "string" ? basePreset.name : "Основной пресет",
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
        buildApiUrl(effectiveBaseUrl, `/api/communities/${communityId}/presets/default`),
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(presetPayload),
        }
      );
      if (!presetRes.ok) {
        throw new Error(`Ошибка сохранения настроек игр (${presetRes.status})`);
      }

      const savedPreset = (await presetRes.json()) as Record<string, unknown>;
      if (typeof savedPreset.id === "string") {
        setPresetId(savedPreset.id);
      }
      setPresetRaw({ ...presetPayload, ...savedPreset });
      setSavedMessage("Настройки сообщества и игр успешно сохранены");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить настройки");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SubScreen title="Настройки" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light">
        <div className="small text-body-secondary mb-3">
          Управление настройками сообщества:{" "}
          <span style={{ color: ACCENT_COLOR }}>{community.title}</span>
        </div>

        {!isManager && (
          <div className="alert alert-warning py-2 px-3 small mb-3">
            Изменение настроек доступно только организаторам и администраторам сообщества.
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
              Поведение сообщества и игр
            </div>
            <div className="d-grid gap-3">
              <div className="form-check form-switch">
                <input
                  id="setting-is-active"
                  type="checkbox"
                  className="form-check-input"
                  disabled={!isManager || loading}
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                />
                <label htmlFor="setting-is-active" className="form-check-label small">
                  Сообщество активно (<code>is_active</code>)
                </label>
              </div>

              <div className="form-check form-switch">
                <input
                  id="setting-use-scoreboard"
                  type="checkbox"
                  className="form-check-input"
                  disabled={!isManager || loading}
                  checked={form.use_scoreboard}
                  onChange={(e) => setForm({ ...form, use_scoreboard: e.target.checked })}
                />
                <label htmlFor="setting-use-scoreboard" className="form-check-label small">
                  Использовать табло (<code>use_scoreboard</code>)
                </label>
              </div>

              <div className="form-check form-switch">
                <input
                  id="setting-auto-reserve"
                  type="checkbox"
                  className="form-check-input"
                  disabled={!isManager || loading}
                  checked={form.auto_reserve}
                  onChange={(e) => setForm({ ...form, auto_reserve: e.target.checked })}
                />
                <label htmlFor="setting-auto-reserve" className="form-check-label small">
                  Автоматический резерв (<code>auto_reserve</code>)
                </label>
              </div>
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
