import React, { useEffect, useState } from "react";
import type { UserCommunity } from "../../features/communities/communities.api";
import { isManagerRole } from "../../shared/community-role";
import { SubScreen } from "../../components/SubScreen";
import { getSelectedCommunityId } from "../../features/auth/session-store";

interface SettingsDataPageProps {
  community: UserCommunity;
  onBack: () => void;
}

interface PresetFormState {
  name: string;
  default_player_limit: string;
  default_entry_fee: string;
  default_start_time: string;
  default_end_time: string;
  game_day_weekday: string;
  organizer_name: string;
  payment_details: string;
  use_scoreboard: boolean;
}

const INITIAL_FORM: PresetFormState = {
  name: "Основной пресет",
  default_player_limit: "18",
  default_entry_fee: "0",
  default_start_time: "19:00",
  default_end_time: "22:00",
  game_day_weekday: "",
  organizer_name: "",
  payment_details: "",
  use_scoreboard: false,
};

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

function normalizeTimeInput(val: unknown, fallback: string): string {
  if (typeof val !== "string" || !val.trim()) return fallback;
  return val.slice(0, 5);
}

export const SettingsDataPage: React.FC<SettingsDataPageProps> = ({
  community,
  onBack,
}) => {
  const communityId = String(community.id || getSelectedCommunityId() || "");
  const isManager = isManagerRole(community.role);
  const [form, setForm] = useState<PresetFormState>(INITIAL_FORM);
  const [presetId, setPresetId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!communityId) return;
    let cancelled = false;

    const loadPreset = async () => {
      setLoading(true);
      setError(null);
      try {
        const token = resolveAuthToken();
        const res = await fetch(`/api/communities/${communityId}/presets/default`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) {
          if (res.status === 404) return;
          throw new Error(`Ошибка загрузки пресета (${res.status})`);
        }
        const data = (await res.json()) as Record<string, unknown>;
        if (cancelled) return;
        const settingsObj =
          data.settings && typeof data.settings === "object"
            ? (data.settings as Record<string, unknown>)
            : {};
        setPresetId(typeof data.id === "string" ? data.id : null);
        setForm({
          name: typeof data.name === "string" && data.name.trim() ? data.name : "Основной пресет",
          default_player_limit: String(data.default_player_limit ?? 18),
          default_entry_fee: String(data.default_entry_fee ?? 0),
          default_start_time: normalizeTimeInput(data.default_start_time, "19:00"),
          default_end_time: normalizeTimeInput(data.default_end_time, "22:00"),
          game_day_weekday:
            data.game_day_weekday === null || data.game_day_weekday === undefined
              ? ""
              : String(data.game_day_weekday),
          organizer_name: typeof data.organizer_name === "string" ? data.organizer_name : "",
          payment_details: typeof data.payment_details === "string" ? data.payment_details : "",
          use_scoreboard:
            typeof data.use_scoreboard === "boolean"
              ? data.use_scoreboard
              : Boolean(settingsObj.use_scoreboard),
        });
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Не удалось загрузить пресет");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadPreset();
    return () => {
      cancelled = true;
    };
  }, [communityId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!communityId || saving) return;
    setSaving(true);
    setError(null);
    setSavedMessage(null);

    const playerLimit = Math.max(1, Math.min(100, Number(form.default_player_limit) || 18));
    const entryFee = Math.max(0, Number(form.default_entry_fee) || 0);
    const weekday =
      form.game_day_weekday.trim() === ""
        ? null
        : Math.max(0, Math.min(6, Number(form.game_day_weekday)));

    const payload = {
      id: presetId,
      community_id: communityId,
      name: form.name.trim() || "Основной пресет",
      default_player_limit: playerLimit,
      default_entry_fee: entryFee,
      default_start_time: form.default_start_time || "19:00",
      default_end_time: form.default_end_time || "22:00",
      game_day_weekday: Number.isNaN(weekday as number) ? null : weekday,
      organizer_name: form.organizer_name.trim(),
      payment_details: form.payment_details.trim(),
      use_scoreboard: form.use_scoreboard,
      settings: { use_scoreboard: form.use_scoreboard },
      is_default: true,
    };

    try {
      const token = resolveAuthToken();
      const res = await fetch(`/api/communities/${communityId}/presets/default`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(`Ошибка сохранения пресета (${res.status})`);
      }
      const saved = (await res.json()) as Record<string, unknown>;
      if (typeof saved.id === "string") {
        setPresetId(saved.id);
      }
      setSavedMessage("Предустановки сохранены");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить пресет");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SubScreen title="Предустановки" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light">
        <div className="small text-body-secondary mb-3">
          Сообщество: <span className="text-info fw-semibold">{community.title}</span>
        </div>

        {loading && (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-3">
            <span className="spinner-border spinner-border-sm text-info" />
            <span className="small">Загрузка предустановок...</span>
          </div>
        )}

        {!isManager && (
          <div className="alert alert-warning py-2 px-3 small mb-3">
            Редактирование предустановок доступно только организатору и администратору сообщества.
          </div>
        )}

        {error && (
          <div className="alert alert-danger py-2 px-3 small">
            {error}
          </div>
        )}

        {savedMessage && (
          <div className="alert alert-success py-2 px-3 small">
            {savedMessage}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="d-grid gap-3">
          <div className="card bg-body-tertiary border-secondary-subtle p-3">
            <div className="d-grid gap-2">
              <div>
                <label className="form-label small mb-1">Название пресета</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  disabled={!isManager}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>

              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small mb-1">Лимит игроков</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    className="form-control form-control-sm"
                    disabled={!isManager}
                    value={form.default_player_limit}
                    onChange={(e) => setForm({ ...form, default_player_limit: e.target.value })}
                  />
                </div>
                <div className="col-6">
                  <label className="form-label small mb-1">Взнос</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className="form-control form-control-sm"
                    disabled={!isManager}
                    value={form.default_entry_fee}
                    onChange={(e) => setForm({ ...form, default_entry_fee: e.target.value })}
                  />
                </div>
              </div>

              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small mb-1">Начало</label>
                  <input
                    type="time"
                    className="form-control form-control-sm"
                    disabled={!isManager}
                    value={form.default_start_time}
                    onChange={(e) => setForm({ ...form, default_start_time: e.target.value })}
                  />
                </div>
                <div className="col-6">
                  <label className="form-label small mb-1">Окончание</label>
                  <input
                    type="time"
                    className="form-control form-control-sm"
                    disabled={!isManager}
                    value={form.default_end_time}
                    onChange={(e) => setForm({ ...form, default_end_time: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <label className="form-label small mb-1">День недели (0–6, необязательно)</label>
                <input
                  type="number"
                  min={0}
                  max={6}
                  placeholder="Не задан"
                  className="form-control form-control-sm"
                  disabled={!isManager}
                  value={form.game_day_weekday}
                  onChange={(e) => setForm({ ...form, game_day_weekday: e.target.value })}
                />
              </div>

              <div>
                <label className="form-label small mb-1">Организатор</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  disabled={!isManager}
                  value={form.organizer_name}
                  onChange={(e) => setForm({ ...form, organizer_name: e.target.value })}
                />
              </div>

              <div>
                <label className="form-label small mb-1">Реквизиты оплаты</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  disabled={!isManager}
                  value={form.payment_details}
                  onChange={(e) => setForm({ ...form, payment_details: e.target.value })}
                />
              </div>

              <div className="form-check mt-1">
                <input
                  id="preset-use-scoreboard"
                  type="checkbox"
                  className="form-check-input"
                  disabled={!isManager}
                  checked={form.use_scoreboard}
                  onChange={(e) => setForm({ ...form, use_scoreboard: e.target.checked })}
                />
                <label htmlFor="preset-use-scoreboard" className="form-check-label small">
                  Использовать табло (`use_scoreboard`)
                </label>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving || !isManager}
            className="btn btn-info text-dark fw-semibold py-2"
          >
            {saving ? "Сохранение..." : "Сохранить пресет"}
          </button>
        </form>
      </div>
    </SubScreen>
  );
};
