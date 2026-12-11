import React, { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { UserCommunity } from "../../features/communities/communities.api";
import { isManagerRole } from "../../shared/community-role";
import { SubScreen } from "../../components/SubScreen";
import { getSelectedCommunityId, getSessionToken } from "../../features/auth/session-store";
import {
  fetchDefaultCommunityPreset,
  upsertDefaultCommunityPreset,
  type CommunityPreset,
  type UpsertCommunityPresetRequest,
} from "../../features/presets/presets.api";
import type { ProblemDetails } from "../../shared/api/http-client";

interface SettingsDataPageProps {
  community: UserCommunity;
  onBack: () => void;
}

interface PresetFormState {
  default_player_limit: string;
  default_entry_fee: string;
  default_start_time: string;
  default_end_time: string;
  game_day_weekday: string;
  organizer_name: string;
  payment_details: string;
}

interface PreservedPresetMeta {
  name: string;
  use_scoreboard: boolean;
  extraSettings: Record<string, unknown>;
}

const INITIAL_FORM: PresetFormState = {
  default_player_limit: "18",
  default_entry_fee: "0",
  default_start_time: "19:00",
  default_end_time: "22:00",
  game_day_weekday: "",
  organizer_name: "",
  payment_details: "",
};

const INITIAL_META: PreservedPresetMeta = {
  name: "Основной пресет",
  use_scoreboard: false,
  extraSettings: {},
};

function normalizeTimeInput(val: unknown, fallback: string): string {
  if (typeof val !== "string" || !val.trim()) return fallback;
  return val.trim().slice(0, 5);
}

function parseTimeToMinutes(hhmm: string): number {
  const [hoursStr, minutesStr] = hhmm.split(":");
  const hours = Number(hoursStr);
  const minutes = Number(minutesStr ?? "0");
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return -1;
  return hours * 60 + minutes;
}

function parseEntryFee(rawValue: string): number {
  const normalized = rawValue.trim().replace(",", ".");
  if (!normalized) return 0;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100) / 100;
}

export const SettingsDataPage: React.FC<SettingsDataPageProps> = ({
  community,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const token = getSessionToken();
  const communityId = String(community.id || getSelectedCommunityId() || "");
  const isManager = isManagerRole(community.role);
  const queryKey = ["community-default-preset", communityId] as const;

  const [form, setForm] = useState<PresetFormState>(INITIAL_FORM);
  const [meta, setMeta] = useState<PreservedPresetMeta>(INITIAL_META);
  const [presetId, setPresetId] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ProblemDetails | null>(null);
  const initializedForCommunityRef = useRef<string | null>(null);

  const applyPresetToState = (data: CommunityPreset) => {
    const settingsObj =
      data.settings && typeof data.settings === "object"
        ? (data.settings as Record<string, unknown>)
        : {};
    const { use_scoreboard: _ignoredUseScoreboard, ...restSettings } = settingsObj;

    setPresetId(typeof data.id === "string" && data.id ? data.id : null);
    setMeta({
      name: typeof data.name === "string" && data.name.trim() ? data.name : "Основной пресет",
      use_scoreboard:
        typeof data.use_scoreboard === "boolean"
          ? data.use_scoreboard
          : Boolean(settingsObj.use_scoreboard),
      extraSettings: restSettings,
    });
    setForm({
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
    });
  };

  useEffect(() => {
    initializedForCommunityRef.current = null;
    setForm(INITIAL_FORM);
    setMeta(INITIAL_META);
    setPresetId(null);
    setSavedMessage(null);
    setActionError(null);
  }, [communityId]);

  const presetQuery = useQuery<CommunityPreset | null, ProblemDetails>({
    queryKey,
    enabled: Boolean(communityId && token),
    queryFn: () => fetchDefaultCommunityPreset(communityId, token!),
  });

  useEffect(() => {
    if (!presetQuery.data) return;
    if (initializedForCommunityRef.current === communityId) return;
    initializedForCommunityRef.current = communityId;
    applyPresetToState(presetQuery.data);
  }, [presetQuery.data, communityId]);

  const saveMutation = useMutation<CommunityPreset, ProblemDetails, UpsertCommunityPresetRequest>({
    mutationFn: (payload) => upsertDefaultCommunityPreset(communityId, payload, token!),
    onSuccess: async (saved) => {
      setActionError(null);
      initializedForCommunityRef.current = communityId;
      applyPresetToState(saved);
      queryClient.setQueryData(queryKey, saved);
      setSavedMessage("Предустановки сохранены");
    },
    onError: (err) => {
      setSavedMessage(null);
      setActionError(err);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!communityId || !token || saveMutation.isPending || !isManager) return;
    setSavedMessage(null);
    setActionError(null);

    const startTime = normalizeTimeInput(form.default_start_time, "19:00");
    const endTime = normalizeTimeInput(form.default_end_time, "22:00");
    if (parseTimeToMinutes(endTime) <= parseTimeToMinutes(startTime)) {
      setActionError({
        title: "Некорректный интервал времени",
        status: 422,
        detail: "Время окончания должно быть позже времени начала.",
      });
      return;
    }

    const parsedLimit = Number(form.default_player_limit);
    const playerLimit = Number.isFinite(parsedLimit)
      ? Math.max(1, Math.min(100, Math.trunc(parsedLimit)))
      : 18;
    const entryFee = parseEntryFee(form.default_entry_fee);

    const weekdayTrimmed = form.game_day_weekday.trim();
    let weekday: number | null = null;
    if (weekdayTrimmed !== "") {
      const parsedWeekday = Number(weekdayTrimmed);
      if (Number.isFinite(parsedWeekday)) {
        weekday = Math.max(0, Math.min(6, Math.trunc(parsedWeekday)));
      }
    }

    const payload: UpsertCommunityPresetRequest = {
      id: presetId,
      community_id: communityId,
      name: meta.name,
      default_player_limit: playerLimit,
      default_entry_fee: entryFee,
      default_start_time: startTime,
      default_end_time: endTime,
      game_day_weekday: weekday,
      organizer_name: form.organizer_name.trim(),
      payment_details: form.payment_details.trim(),
      use_scoreboard: meta.use_scoreboard,
      settings: {
        ...meta.extraSettings,
        use_scoreboard: meta.use_scoreboard,
      },
      is_default: true,
    };

    saveMutation.mutate(payload);
  };

  const loadError = presetQuery.error ?? null;
  const displayError = actionError ?? loadError;

  return (
    <SubScreen title="Предустановки" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light">
        <div className="small text-body-secondary mb-3">
          Сообщество: <span className="text-info fw-semibold">{community.title}</span>
        </div>

        {!token && (
          <div className="alert alert-warning py-2 px-3 small mb-3" role="alert">
            Сессия не найдена. Вернитесь на экран входа.
          </div>
        )}

        {token && presetQuery.isLoading && (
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

        {displayError && (
          <div className="alert alert-danger py-2 px-3 small mb-3" role="alert">
            <div className="fw-semibold">{displayError.title}</div>
            {displayError.detail && <div className="mt-1">{displayError.detail}</div>}
            {loadError && !actionError && (
              <button
                type="button"
                className="btn btn-sm btn-outline-danger mt-2"
                onClick={() => void presetQuery.refetch()}
              >
                Повторить
              </button>
            )}
          </div>
        )}

        {savedMessage && (
          <div className="alert alert-success py-2 px-3 small mb-3">
            {savedMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="d-grid gap-3">
          <div className="card bg-body-tertiary border-secondary-subtle p-3">
            <div className="d-grid gap-2">
              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small mb-1">Лимит игроков</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    className="form-control form-control-sm"
                    disabled={!isManager || saveMutation.isPending || !token}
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
                    disabled={!isManager || saveMutation.isPending || !token}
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
                    disabled={!isManager || saveMutation.isPending || !token}
                    value={form.default_start_time}
                    onChange={(e) => setForm({ ...form, default_start_time: e.target.value })}
                  />
                </div>
                <div className="col-6">
                  <label className="form-label small mb-1">Окончание</label>
                  <input
                    type="time"
                    className="form-control form-control-sm"
                    disabled={!isManager || saveMutation.isPending || !token}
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
                  disabled={!isManager || saveMutation.isPending || !token}
                  value={form.game_day_weekday}
                  onChange={(e) => setForm({ ...form, game_day_weekday: e.target.value })}
                />
              </div>

              <div>
                <label className="form-label small mb-1">Организатор</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  disabled={!isManager || saveMutation.isPending || !token}
                  value={form.organizer_name}
                  onChange={(e) => setForm({ ...form, organizer_name: e.target.value })}
                />
              </div>

              <div>
                <label className="form-label small mb-1">Реквизиты оплаты</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  disabled={!isManager || saveMutation.isPending || !token}
                  value={form.payment_details}
                  onChange={(e) => setForm({ ...form, payment_details: e.target.value })}
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={saveMutation.isPending || !isManager || !token}
            className="btn btn-info text-dark fw-semibold py-2"
          >
            {saveMutation.isPending ? "Сохранение..." : "Сохранить пресет"}
          </button>
        </form>
      </div>
    </SubScreen>
  );
};
