import React, { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { UserCommunity } from "../../features/communities/communities.api";
import { isManagerRole } from "../../shared/community-role";
import { SubScreen } from "../../components/SubScreen";
import {
  getSelectedCommunityId,
  getSessionToken,
} from "../../features/auth/session-store";
import type {
  CommunityPreset,
  UpsertCommunityPresetRequest,
} from "../../features/presets/presets.api";
import { fetchVenues, type Venue } from "../../features/venues/venues.api";
import type { ProblemDetails } from "../../shared/api/http-client";
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";
import {
  INITIAL_FORM,
  INITIAL_META,
  buildVenuesLookup,
  deleteCommunityPresetItem,
  fetchCommunityPresetsList,
  normalizeTimeInput,
  parseEntryFee,
  parseTimeToMinutes,
  saveCommunityPresetItem,
  type PreservedPresetMeta,
  type PresetFormState,
} from "./presets.helpers";
import { PresetFormCard } from "./PresetFormCard";
import { PresetListCard } from "./PresetListCard";

interface SettingsDataPageProps {
  community: UserCommunity;
  apiBaseUrl?: string;
  onBack: () => void;
}

type PresetFormWithExtras = PresetFormState & {
  game_day_weekday?: number | null;
  use_scoreboard?: boolean;
};

export const SettingsDataPage: React.FC<SettingsDataPageProps> = ({
  community,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const token = getSessionToken();
  const communityId = String(community.id || getSelectedCommunityId() || "");
  const isManager = isManagerRole(community.role);
  const presetsQueryKey = ["community-presets", communityId] as const;
  const defaultPresetQueryKey = [
    "community-default-preset",
    communityId,
  ] as const;
  const venuesQueryKey = ["venues", communityId] as const;

  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [form, setForm] = useState<PresetFormWithExtras>({
    ...INITIAL_FORM,
    game_day_weekday: INITIAL_META.game_day_weekday,
    use_scoreboard: INITIAL_META.use_scoreboard,
  });
  const [meta, setMeta] = useState<PreservedPresetMeta>(INITIAL_META);
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ProblemDetails | null>(null);
  const initializedForCommunityRef = useRef<string | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const applyPresetToState = (data: CommunityPreset) => {
    const settingsObj =
      data.settings && typeof data.settings === "object"
        ? (data.settings as Record<string, unknown>)
        : {};
    const {
      use_scoreboard: _ignoredUseScoreboard,
      game_day_weekday: _ignoredWeekday,
      ...restSettings
    } = settingsObj;

    const rawWeekday = data.game_day_weekday ?? settingsObj.game_day_weekday;
    const weekday =
      typeof rawWeekday === "number" &&
      Number.isInteger(rawWeekday) &&
      rawWeekday >= 0 &&
      rawWeekday <= 6
        ? rawWeekday
        : null;
    const useScoreboard =
      typeof data.use_scoreboard === "boolean"
        ? data.use_scoreboard
        : Boolean(settingsObj.use_scoreboard);

    setConfirmDeleteId(null);
    setEditingPresetId(typeof data.id === "string" && data.id ? data.id : null);
    setMeta({
      game_day_weekday: weekday,
      use_scoreboard: useScoreboard,
      extraSettings: restSettings,
    });
    setForm({
      name:
        typeof data.name === "string" && data.name.trim()
          ? data.name.trim()
          : "Основной пресет",
      default_venue_id:
        typeof data.default_venue_id === "string" && data.default_venue_id
          ? data.default_venue_id
          : "",
      game_day_weekday: weekday,
      default_start_time: normalizeTimeInput(data.default_start_time, "19:00"),
      default_end_time: normalizeTimeInput(data.default_end_time, "22:00"),
      default_entry_fee: String(data.default_entry_fee ?? 0),
      default_player_limit: String(data.default_player_limit ?? 18),
      organizer_name:
        typeof data.organizer_name === "string" ? data.organizer_name : "",
      payment_details:
        typeof data.payment_details === "string" ? data.payment_details : "",
      use_scoreboard: useScoreboard,
      is_default: Boolean(data.is_default),
    });
  };

  const resetNewPresetState = () => {
    setEditingPresetId(null);
    setConfirmDeleteId(null);
    setMeta(INITIAL_META);
    setForm({
      ...INITIAL_FORM,
      name: "",
      game_day_weekday: INITIAL_META.game_day_weekday,
      use_scoreboard: INITIAL_META.use_scoreboard,
      is_default: false,
    });
  };

  const openAddModal = () => {
    if (!isManager) return;
    resetNewPresetState();
    setSavedMessage(null);
    setActionError(null);
    setIsFormModalOpen(true);
  };

  const openEditModal = (preset: CommunityPreset) => {
    if (!isManager) return;
    setSavedMessage(null);
    setActionError(null);
    applyPresetToState(preset);
    setIsFormModalOpen(true);
  };

  useEffect(() => {
    initializedForCommunityRef.current = null;
    setIsFormModalOpen(false);
    setForm({
      ...INITIAL_FORM,
      game_day_weekday: INITIAL_META.game_day_weekday,
      use_scoreboard: INITIAL_META.use_scoreboard,
    });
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
    applyPresetToState(primary);
  }, [presetsQuery.data, communityId]);

  const saveMutation = useMutation<
    CommunityPreset,
    ProblemDetails,
    UpsertCommunityPresetRequest
  >({
    mutationFn: (payload) =>
      saveCommunityPresetItem(communityId, editingPresetId, payload, token!),
    onSuccess: async (saved) => {
      setActionError(null);
      initializedForCommunityRef.current = communityId;
      applyPresetToState(saved);
      setIsFormModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: presetsQueryKey });
      if (saved.is_default) {
        queryClient.setQueryData(defaultPresetQueryKey, saved);
        await queryClient.invalidateQueries({ queryKey: defaultPresetQueryKey });
      }
      setSavedMessage(
        editingPresetId ? "Конфигурация обновлена" : "Конфигурация сохранена"
      );
    },
    onError: (err) => {
      setSavedMessage(null);
      setActionError(err);
    },
  });

  const isSavingPreset = saveMutation.isPending;

  const closeFormModal = () => {
    if (isSavingPreset) return;
    setActionError(null);
    setIsFormModalOpen(false);
  };

  useEffect(() => {
    if (!isFormModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSavingPreset) {
        setActionError(null);
        setIsFormModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isFormModalOpen, isSavingPreset]);

  const deleteMutation = useMutation<void, ProblemDetails, string>({
    mutationFn: (presetIdToDelete) =>
      deleteCommunityPresetItem(communityId, presetIdToDelete, token!),
    onSuccess: async (_, deletedId) => {
      setActionError(null);
      if (confirmDeleteId === deletedId) {
        setConfirmDeleteId(null);
      }
      if (editingPresetId === deletedId) {
        resetNewPresetState();
        setIsFormModalOpen(false);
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
    const nextWeekday =
      form.game_day_weekday !== undefined
        ? form.game_day_weekday
        : meta.game_day_weekday;
    const nextUseScoreboard =
      form.use_scoreboard !== undefined
        ? Boolean(form.use_scoreboard)
        : meta.use_scoreboard;

    const payload: UpsertCommunityPresetRequest = {
      id: editingPresetId,
      community_id: communityId,
      name: form.name.trim() || "Основной пресет",
      default_player_limit: playerLimit,
      default_entry_fee: entryFee,
      default_start_time: startTime,
      default_end_time: endTime,
      default_venue_id: form.default_venue_id.trim() || null,
      game_day_weekday: nextWeekday,
      organizer_name: form.organizer_name.trim(),
      payment_details: form.payment_details.trim(),
      use_scoreboard: nextUseScoreboard,
      settings: {
        ...meta.extraSettings,
        use_scoreboard: nextUseScoreboard,
      },
      is_default: form.is_default,
    };

    saveMutation.mutate(payload);
  };

  const allVenues = venuesQuery.data ?? [];
  const venues = allVenues.filter((venue) => venue.is_active !== false);
  const venuesById = buildVenuesLookup(allVenues);
  const presets = presetsQuery.data ?? [];
  const loadError = presetsQuery.error ?? null;
  const displayError = actionError ?? loadError;
  const isBusy = saveMutation.isPending || deleteMutation.isPending;
  const deletingPresetId = deleteMutation.isPending
    ? (deleteMutation.variables ?? null)
    : null;

  return (
    <SubScreen title="Предустановки" onBack={onBack}>
      <div
        data-bs-theme="dark"
        className="text-light"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
          <h2
            className="h6 text-uppercase m-0 text-light"
            style={RUSSO_ONE_STYLE}
          >
            Предустановки
          </h2>
          {isManager && (
            <button
              type="button"
              className="btn btn-sm text-uppercase"
              style={PRIMARY_BTN_STYLE}
              disabled={isBusy || !token}
              onClick={openAddModal}
            >
              Добавить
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
            Редактирование предустановок доступно только организатору и
            администратору сообщества.
          </div>
        )}

        {displayError && !isFormModalOpen && (
          <div className="alert alert-danger py-2 px-3 small mb-3" role="alert">
            <div className="fw-semibold">{displayError.title}</div>
            {displayError.detail && (
              <div className="mt-1">{displayError.detail}</div>
            )}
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

        <PresetListCard
          presets={presets}
          venuesById={venuesById}
          allVenues={allVenues}
          editingPresetId={editingPresetId}
          confirmDeleteId={confirmDeleteId}
          deletingPresetId={deletingPresetId}
          isManager={isManager}
          isBusy={isBusy}
          onSelectEdit={openEditModal}
          onRequestDelete={(presetId) => {
            if (!token || !isManager) return;
            setSavedMessage(null);
            setActionError(null);
            setConfirmDeleteId((prev) => (prev === presetId ? null : presetId));
          }}
          onConfirmDelete={(presetId) => {
            if (!token || !isManager) return;
            setSavedMessage(null);
            setActionError(null);
            deleteMutation.mutate(presetId);
          }}
          onCancelDelete={() => setConfirmDeleteId(null)}
        />

        {isFormModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="presetFormModalTitle"
            className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3 overflow-auto"
            style={{ backgroundColor: "rgba(0, 0, 0, 0.72)", zIndex: 1050 }}
            onClick={closeFormModal}
          >
            <div
              className="w-100 my-auto"
              style={{ maxWidth: "560px" }}
              onClick={(e) => e.stopPropagation()}
            >
              {actionError && (
                <div
                  className="alert alert-danger py-2 px-3 small mb-3"
                  role="alert"
                >
                  <div className="fw-semibold">{actionError.title}</div>
                  {actionError.detail && (
                    <div className="mt-1">{actionError.detail}</div>
                  )}
                </div>
              )}

              <PresetFormCard
                form={form}
                venues={venues}
                venuesLoading={venuesQuery.isLoading}
                isManager={isManager}
                hasToken={Boolean(token)}
                isSaving={saveMutation.isPending}
                isEditing={Boolean(editingPresetId)}
                onChange={setForm}
                onSubmit={handleSubmit}
                onClose={closeFormModal}
              />
            </div>
          </div>
        )}
      </div>
    </SubScreen>
  );
};
