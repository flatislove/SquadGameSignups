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
import { fetchVenues, type Venue } from "../../features/venues/venues.api";
import { apiRequest, createIdempotencyKey, type ProblemDetails } from "../../shared/api/http-client";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";

interface SettingsDataPageProps {
  community: UserCommunity;
  onBack: () => void;
}

interface PresetFormState {
  name: string;
  default_venue_id: string;
  default_start_time: string;
  default_end_time: string;
  default_entry_fee: string;
  default_player_limit: string;
  organizer_name: string;
  payment_details: string;
  is_default: boolean;
}

interface PreservedPresetMeta {
  game_day_weekday: number | null;
  use_scoreboard: boolean;
  extraSettings: Record<string, unknown>;
}

const INITIAL_FORM: PresetFormState = {
  name: "Основной пресет",
  default_venue_id: "",
  default_start_time: "19:00",
  default_end_time: "22:00",
  default_entry_fee: "0",
  default_player_limit: "18",
  organizer_name: "",
  payment_details: "",
  is_default: true,
};

const INITIAL_META: PreservedPresetMeta = {
  game_day_weekday: null,
  use_scoreboard: false,
  extraSettings: {},
};

const EditIcon: React.FC = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
  </svg>
);

const DeleteIcon: React.FC = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    <path d="M10 11v6" />
    <path d="M14 11v6" />
    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
  </svg>
);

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

function resolveVenueName(
  venueId: string | null | undefined,
  venuesById: Map<string, Venue>,
  allVenues: Venue[],
): string {
  if (!venueId) return "Не выбрана";
  const normalizedId = venueId.trim().toLowerCase();
  const direct = venuesById.get(venueId) ?? venuesById.get(normalizedId);
  if (direct?.name) return direct.name;

  const fallback = allVenues.find((v) => {
    const candidate = v as Venue & {
      venue_id?: string | null;
      uuid?: string | null;
    };
    return (
      String(v.id ?? "").toLowerCase() === normalizedId ||
      String(candidate.venue_id ?? "").toLowerCase() === normalizedId ||
      String(candidate.uuid ?? "").toLowerCase() === normalizedId
    );
  });

  return fallback?.name ?? "Не выбрана";
}

async function fetchCommunityPresetsList(
  communityId: string,
  token: string,
): Promise<CommunityPreset[]> {
  try {
    const items = await apiRequest<CommunityPreset[] | { items?: CommunityPreset[] }>(
      `/communities/${encodeURIComponent(communityId.trim())}/presets`,
      { method: "GET", token },
    );
    if (Array.isArray(items)) return items;
    if (items && Array.isArray(items.items)) return items.items;
  } catch (err: unknown) {
    const status =
      err && typeof err === "object" && "status" in err
        ? (err as { status?: number }).status
        : undefined;
    if (status !== 404 && status !== 405) {
      throw err;
    }
  }

  const singleDefault = await fetchDefaultCommunityPreset(communityId, token);
  return singleDefault ? [singleDefault] : [];
}

async function saveCommunityPresetItem(
  communityId: string,
  presetId: string | null,
  payload: UpsertCommunityPresetRequest,
  token: string,
): Promise<CommunityPreset> {
  if (presetId) {
    try {
      return await apiRequest<CommunityPreset>(
        `/communities/${encodeURIComponent(communityId.trim())}/presets/${encodeURIComponent(presetId)}`,
        {
          method: "PATCH",
          body: payload,
          token,
          idempotencyKey: createIdempotencyKey(),
        },
      );
    } catch (err: unknown) {
      const status =
        err && typeof err === "object" && "status" in err
          ? (err as { status?: number }).status
          : undefined;
      if (status !== 404 && status !== 405) {
        throw err;
      }
    }
  }

  if (!presetId && payload.is_default === false) {
    try {
      return await apiRequest<CommunityPreset>(
        `/communities/${encodeURIComponent(communityId.trim())}/presets`,
        {
          method: "POST",
          body: payload,
          token,
          idempotencyKey: createIdempotencyKey(),
        },
      );
    } catch (err: unknown) {
      const status =
        err && typeof err === "object" && "status" in err
          ? (err as { status?: number }).status
          : undefined;
      if (status !== 404 && status !== 405) {
        throw err;
      }
    }
  }

  return upsertDefaultCommunityPreset(communityId, payload, token);
}

async function deleteCommunityPresetItem(
  communityId: string,
  presetId: string,
  token: string,
): Promise<void> {
  await apiRequest<void>(
    `/communities/${encodeURIComponent(communityId.trim())}/presets/${encodeURIComponent(presetId)}`,
    {
      method: "DELETE",
      token,
    },
  );
}

export const SettingsDataPage: React.FC<SettingsDataPageProps> = ({
  community,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const token = getSessionToken();
  const communityId = String(community.id || getSelectedCommunityId() || "");
  const isManager = isManagerRole(community.role);
  const presetsQueryKey = ["community-presets", communityId] as const;
  const defaultPresetQueryKey = ["community-default-preset", communityId] as const;
  const venuesQueryKey = ["venues", communityId] as const;

  const [form, setForm] = useState<PresetFormState>(INITIAL_FORM);
  const [meta, setMeta] = useState<PreservedPresetMeta>(INITIAL_META);
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ProblemDetails | null>(null);
  const initializedForCommunityRef = useRef<string | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const applyPresetToForm = (data: CommunityPreset) => {
    const settingsObj =
      data.settings && typeof data.settings === "object"
        ? (data.settings as Record<string, unknown>)
        : {};
    const { use_scoreboard: _ignoredUseScoreboard, ...restSettings } = settingsObj;

    setConfirmDeleteId(null);
    setEditingPresetId(typeof data.id === "string" && data.id ? data.id : null);
    setMeta({
      game_day_weekday:
        typeof data.game_day_weekday === "number" ? data.game_day_weekday : null,
      use_scoreboard:
        typeof data.use_scoreboard === "boolean"
          ? data.use_scoreboard
          : Boolean(settingsObj.use_scoreboard),
      extraSettings: restSettings,
    });
    setForm({
      name: typeof data.name === "string" && data.name.trim() ? data.name.trim() : "Основной пресет",
      default_venue_id:
        typeof data.default_venue_id === "string" && data.default_venue_id
          ? data.default_venue_id
          : "",
      default_start_time: normalizeTimeInput(data.default_start_time, "19:00"),
      default_end_time: normalizeTimeInput(data.default_end_time, "22:00"),
      default_entry_fee: String(data.default_entry_fee ?? 0),
      default_player_limit: String(data.default_player_limit ?? 18),
      organizer_name: typeof data.organizer_name === "string" ? data.organizer_name : "",
      payment_details: typeof data.payment_details === "string" ? data.payment_details : "",
      is_default: Boolean(data.is_default),
    });
  };

  const startNewPresetForm = () => {
    setEditingPresetId(null);
    setConfirmDeleteId(null);
    setMeta(INITIAL_META);
    setForm({
      ...INITIAL_FORM,
      name: "",
      is_default: false,
    });
    setSavedMessage(null);
    setActionError(null);
  };

  useEffect(() => {
    initializedForCommunityRef.current = null;
    setForm(INITIAL_FORM);
    setMeta(INITIAL_META);
    setEditingPresetId(null);
    setConfirmDeleteId(null);
    setSavedMessage(null);
    setActionError(null);
  }, [communityId]);

  const presetsQuery = useQuery<CommunityPreset[], ProblemDetails>({
    queryKey: presetsQueryKey,
    enabled: Boolean(communityId && token),
    queryFn: () => fetchCommunityPresetsList(communityId, token!),
  });

  const venuesQuery = useQuery<Venue[], ProblemDetails>({
    queryKey: venuesQueryKey,
    enabled: Boolean(communityId && token),
    queryFn: () => fetchVenues(communityId, token!),
  });

  useEffect(() => {
    const items = presetsQuery.data;
    if (!items || items.length === 0) return;
    if (initializedForCommunityRef.current === communityId) return;
    initializedForCommunityRef.current = communityId;
    const primary = items.find((item) => item.is_default) ?? items[0];
    applyPresetToForm(primary);
  }, [presetsQuery.data, communityId]);

  const saveMutation = useMutation<CommunityPreset, ProblemDetails, UpsertCommunityPresetRequest>({
    mutationFn: (payload) =>
      saveCommunityPresetItem(communityId, editingPresetId, payload, token!),
    onSuccess: async (saved) => {
      setActionError(null);
      initializedForCommunityRef.current = communityId;
      applyPresetToForm(saved);
      await queryClient.invalidateQueries({ queryKey: presetsQueryKey });
      if (saved.is_default) {
        queryClient.setQueryData(defaultPresetQueryKey, saved);
        await queryClient.invalidateQueries({ queryKey: defaultPresetQueryKey });
      }
      setSavedMessage(
        editingPresetId ? "Конфигурация обновлена" : "Конфигурация сохранена",
      );
    },
    onError: (err) => {
      setSavedMessage(null);
      setActionError(err);
    },
  });

  const deleteMutation = useMutation<void, ProblemDetails, string>({
    mutationFn: (presetIdToDelete) =>
      deleteCommunityPresetItem(communityId, presetIdToDelete, token!),
    onSuccess: async (_, deletedId) => {
      setActionError(null);
      if (confirmDeleteId === deletedId) {
        setConfirmDeleteId(null);
      }
      if (editingPresetId === deletedId) {
        startNewPresetForm();
      }
      await queryClient.invalidateQueries({ queryKey: presetsQueryKey });
      await queryClient.invalidateQueries({ queryKey: defaultPresetQueryKey });
      setSavedMessage("Конфигурация удалена");
    },
    onError: (err) => {
      setSavedMessage(null);
      setActionError(err);
    },
  });

  const requestDelete = (presetId: string) => {
    if (!token || !isManager) return;
    setSavedMessage(null);
    setActionError(null);
    setConfirmDeleteId((prev) => (prev === presetId ? null : presetId));
  };

  const cancelDelete = () => {
    setConfirmDeleteId(null);
  };

  const confirmDelete = (presetId: string) => {
    if (!token || !isManager) return;
    setSavedMessage(null);
    setActionError(null);
    deleteMutation.mutate(presetId);
  };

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

    const payload: UpsertCommunityPresetRequest = {
      id: editingPresetId,
      community_id: communityId,
      name: form.name.trim() || "Основной пресет",
      default_player_limit: playerLimit,
      default_entry_fee: entryFee,
      default_start_time: startTime,
      default_end_time: endTime,
      default_venue_id: form.default_venue_id.trim() || null,
      game_day_weekday: meta.game_day_weekday,
      organizer_name: form.organizer_name.trim(),
      payment_details: form.payment_details.trim(),
      use_scoreboard: meta.use_scoreboard,
      settings: {
        ...meta.extraSettings,
        use_scoreboard: meta.use_scoreboard,
      },
      is_default: form.is_default,
    };

    saveMutation.mutate(payload);
  };

  const allVenues = venuesQuery.data ?? [];
  const venues = allVenues.filter((venue) => venue.is_active !== false);
  const venuesById = new Map<string, Venue>();
  for (const v of allVenues) {
    if (v.id) {
      venuesById.set(v.id, v);
      venuesById.set(v.id.toLowerCase(), v);
    }
    const extra = v as Venue & { venue_id?: string | null; uuid?: string | null };
    if (extra.venue_id) {
      venuesById.set(extra.venue_id, v);
      venuesById.set(extra.venue_id.toLowerCase(), v);
    }
    if (extra.uuid) {
      venuesById.set(extra.uuid, v);
      venuesById.set(extra.uuid.toLowerCase(), v);
    }
  }
  const presets = presetsQuery.data ?? [];
  const loadError = presetsQuery.error ?? null;
  const displayError = actionError ?? loadError;

  return (
    <SubScreen title="Предустановки" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light">
        <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
          <div className="small text-body-secondary">
            Сообщество:{" "}
            <span style={{ color: ACCENT_COLOR }}>{community.title}</span>
          </div>
          {isManager && editingPresetId && (
            <button
              type="button"
              className="btn btn-sm text-uppercase"
              style={PRIMARY_BTN_STYLE}
              onClick={startNewPresetForm}
            >
              + Новая конфигурация
            </button>
          )}
        </div>

        {!token && (
          <div className="alert alert-warning py-2 px-3 small mb-3" role="alert">
            Сессия не найдена. Вернитесь на экран входа.
          </div>
        )}

        {token && presetsQuery.isLoading && (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-3">
            <span
              className="spinner-border spinner-border-sm"
              style={{ color: ACCENT_COLOR }}
            />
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
                className="btn btn-sm text-uppercase mt-2"
                style={PRIMARY_BTN_STYLE}
                onClick={() => void presetsQuery.refetch()}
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
          <div className="card bg-body-tertiary border border-secondary-subtle rounded-3 p-3">
            <div className="d-grid gap-2">
              <div>
                <label className="form-label small mb-1">Название пресета</label>
                <input
                  type="text"
                  maxLength={120}
                  placeholder="Например: Вечерний волейбол"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  disabled={!isManager || saveMutation.isPending || !token}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>

              <div>
                <label className="form-label small mb-1">Площадка</label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                  disabled={!isManager || saveMutation.isPending || !token || venuesQuery.isLoading}
                  value={form.default_venue_id}
                  onChange={(e) => setForm({ ...form, default_venue_id: e.target.value })}
                >
                  <option value="">Не выбрана</option>
                  {venues.map((venue) => (
                    <option key={venue.id} value={venue.id}>
                      {venue.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small mb-1">Время начала</label>
                  <input
                    type="time"
                    className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                    disabled={!isManager || saveMutation.isPending || !token}
                    value={form.default_start_time}
                    onChange={(e) => setForm({ ...form, default_start_time: e.target.value })}
                  />
                </div>
                <div className="col-6">
                  <label className="form-label small mb-1">Время окончания</label>
                  <input
                    type="time"
                    className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                    disabled={!isManager || saveMutation.isPending || !token}
                    value={form.default_end_time}
                    onChange={(e) => setForm({ ...form, default_end_time: e.target.value })}
                  />
                </div>
              </div>

              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small mb-1">Стоимость</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                    disabled={!isManager || saveMutation.isPending || !token}
                    value={form.default_entry_fee}
                    onChange={(e) => setForm({ ...form, default_entry_fee: e.target.value })}
                  />
                </div>
                <div className="col-6">
                  <label className="form-label small mb-1">Лимит игроков</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                    disabled={!isManager || saveMutation.isPending || !token}
                    value={form.default_player_limit}
                    onChange={(e) => setForm({ ...form, default_player_limit: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <label className="form-label small mb-1">Организатор</label>
                <input
                  type="text"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  disabled={!isManager || saveMutation.isPending || !token}
                  value={form.organizer_name}
                  onChange={(e) => setForm({ ...form, organizer_name: e.target.value })}
                />
              </div>

              <div>
                <label className="form-label small mb-1">Реквизиты</label>
                <input
                  type="text"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  disabled={!isManager || saveMutation.isPending || !token}
                  value={form.payment_details}
                  onChange={(e) => setForm({ ...form, payment_details: e.target.value })}
                />
              </div>

              <div className="form-check form-switch pt-1 d-flex align-items-center gap-2 ps-5">
                <input
                  id="preset-is-default"
                  type="checkbox"
                  role="switch"
                  className="form-check-input ms-0"
                  style={{
                    width: "2.4em",
                    height: "1.25em",
                    cursor: isManager && token && !saveMutation.isPending ? "pointer" : "default",
                    backgroundColor: form.is_default ? ACCENT_COLOR : "#2b3035",
                    borderColor: form.is_default ? DARK_INK_COLOR : "#6c757d",
                  }}
                  disabled={!isManager || saveMutation.isPending || !token}
                  checked={form.is_default}
                  onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
                />
                <label
                  htmlFor="preset-is-default"
                  className="form-check-label small"
                  style={{ cursor: isManager && token && !saveMutation.isPending ? "pointer" : "default" }}
                >
                  Использовать по умолчанию
                </label>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={saveMutation.isPending || !isManager || !token}
            className="btn w-100 py-2 text-uppercase"
            style={PRIMARY_BTN_STYLE}
          >
            {saveMutation.isPending
              ? "Сохранение..."
              : editingPresetId
                ? "Обновить конфигурацию"
                : "Сохранить конфигурацию"}
          </button>
        </form>

        <div className="mt-4">
          <div
            className="small text-uppercase text-body-secondary mb-2"
            style={{ ...RUSSO_ONE_STYLE, fontVariantNumeric: "tabular-nums" }}
          >
            Сохранённые конфигурации ({presets.length})
          </div>

          {presets.length === 0 ? (
            <div className="card bg-body-tertiary border border-secondary-subtle rounded-3 p-3 small text-body-secondary">
              Конфигураций пока нет. Заполните форму выше и сохраните первую предустановку.
            </div>
          ) : (
            <div className="d-grid gap-2">
              {presets.map((preset) => {
                const venueName = resolveVenueName(
                  preset.default_venue_id,
                  venuesById,
                  allVenues,
                );
                const startFormatted = normalizeTimeInput(preset.default_start_time, "19:00");
                const endFormatted = normalizeTimeInput(preset.default_end_time, "22:00");
                const isSelected = editingPresetId === preset.id;
                const isConfirmingDelete = confirmDeleteId === preset.id;
                const isDeletingThis =
                  deleteMutation.isPending && deleteMutation.variables === preset.id;

                return (
                  <div
                    key={preset.id}
                    className={`card bg-body-tertiary rounded-3 p-3 ${
                      isSelected ? "border-info" : "border-secondary-subtle"
                    }`}
                  >
                    <div className="d-flex align-items-start justify-content-between gap-2">
                      <div>
                        <div className="d-flex align-items-center gap-2">
                          <span className="text-uppercase" style={RUSSO_ONE_STYLE}>
                            {preset.name || "Без названия"}
                          </span>
                          {preset.is_default && (
                            <span
                              className="badge border text-uppercase"
                              style={{
                                ...RUSSO_ONE_STYLE,
                                backgroundColor: ACCENT_COLOR,
                                borderColor: DARK_INK_COLOR,
                                color: DARK_INK_COLOR,
                              }}
                            >
                              По умолчанию
                            </span>
                          )}
                        </div>
                        <div
                          className="small text-body-secondary mt-1"
                          style={{ fontVariantNumeric: "tabular-nums" }}
                        >
                          Площадка: {venueName} · Время начала: {startFormatted} · Время окончания: {endFormatted} · Стоимость: {preset.default_entry_fee} · Лимит игроков: {preset.default_player_limit}
                        </div>
                        {(preset.organizer_name || preset.payment_details) && (
                          <div className="small text-body-secondary">
                            {preset.organizer_name ? `Организатор: ${preset.organizer_name}` : ""}
                            {preset.organizer_name && preset.payment_details ? " · " : ""}
                            {preset.payment_details ? `Реквизиты: ${preset.payment_details}` : ""}
                          </div>
                        )}
                      </div>

                      {isManager && (
                        <div className="d-flex gap-1 flex-shrink-0">
                          <button
                            type="button"
                            className="btn btn-sm d-inline-flex align-items-center justify-content-center p-2"
                            style={{
                              backgroundColor: ACCENT_COLOR,
                              borderColor: ACCENT_COLOR,
                              color: DARK_INK_COLOR,
                            }}
                            title="Редактировать"
                            aria-label="Редактировать"
                            disabled={saveMutation.isPending || deleteMutation.isPending}
                            onClick={() => {
                              setSavedMessage(null);
                              setActionError(null);
                              applyPresetToForm(preset);
                            }}
                          >
                            <EditIcon />
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger d-inline-flex align-items-center justify-content-center p-2"
                            title="Удалить"
                            aria-label="Удалить"
                            aria-expanded={isConfirmingDelete}
                            disabled={saveMutation.isPending || deleteMutation.isPending}
                            onClick={() => requestDelete(preset.id)}
                          >
                            <DeleteIcon />
                          </button>
                        </div>
                      )}
                    </div>

                    {isManager && isConfirmingDelete && (
                      <div
                        role="group"
                        aria-label={`Подтверждение удаления конфигурации ${preset.name || "Без названия"}`}
                        className="mt-2 pt-2 border-top border-secondary-subtle d-flex align-items-center justify-content-between gap-2 flex-wrap"
                      >
                        <span className="small text-warning">
                          Подтвердите удаление конфигурации «{preset.name || "Без названия"}»?
                        </span>
                        <div className="d-flex gap-2">
                          <button
                            type="button"
                            className="btn btn-sm btn-danger text-uppercase"
                            style={RUSSO_ONE_STYLE}
                            disabled={saveMutation.isPending || deleteMutation.isPending}
                            onClick={() => confirmDelete(preset.id)}
                          >
                            {isDeletingThis ? "Удаление..." : "Подтвердить"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary text-uppercase"
                            style={RUSSO_ONE_STYLE}
                            disabled={saveMutation.isPending || deleteMutation.isPending}
                            onClick={cancelDelete}
                          >
                            Отмена
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </SubScreen>
  );
};
