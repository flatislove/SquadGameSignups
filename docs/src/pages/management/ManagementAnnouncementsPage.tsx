import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { UserCommunity } from "../../features/communities/communities.api";
import { getSessionToken } from "../../features/auth/session-store";
import {
  deleteAnnouncement,
  fetchCommunityAnnouncements,
  type AnnouncementResponse,
} from "../../features/announcements/announcements.api";
import {
  fetchCommunityPresets,
  type CommunityPresetItem,
} from "../../features/announcements/announcement-presets";
import { fetchVenues, type Venue } from "../../features/venues/venues.api";
import { SubScreen } from "../../components/SubScreen";
import { buildApiUrl, useSignupSession } from "../../app/providers";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";
import { AnnouncementRemindersSection } from "./AnnouncementRemindersSection";
import { useAnnouncementForm } from "./useAnnouncementForm";

interface Props {
  community: UserCommunity;
  token?: string;
  apiBaseUrl?: string;
  onBack: () => void;
}

const tokenOf = (token?: string) => token?.trim() || getSessionToken() || "";

function formatPublishTimestamp(raw?: string | null): string {
  if (!raw) {
    return "Без даты публикации";
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return raw;
  }
  return parsed.toLocaleString("ru-RU");
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object") {
    const rec = err as { detail?: unknown; message?: unknown };
    if (typeof rec.detail === "string" && rec.detail.trim()) {
      return rec.detail.trim();
    }
    if (typeof rec.message === "string" && rec.message.trim()) {
      return rec.message.trim();
    }
  }
  return fallback;
}

export const ManagementAnnouncementsPage: React.FC<Props> = ({
  community,
  token,
  apiBaseUrl,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const { apiBaseUrl: sessionApiBaseUrl } = useSignupSession();
  const effectiveBaseUrl = buildApiUrl(
    apiBaseUrl || sessionApiBaseUrl,
    ""
  ).replace(/\/+$/, "");
  const communityId = String(community.id);
  const authToken = tokenOf(token);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setConfirmDeleteId(null);
    setDeletingId(null);
    setActionError(null);
  }, [communityId]);

  const venuesQuery = useQuery<Venue[], Error>({
    queryKey: ["venues", communityId, effectiveBaseUrl],
    queryFn: () => fetchVenues(communityId, authToken),
    enabled: Boolean(communityId && authToken),
    refetchOnMount: "always",
  });

  const announcementsQuery = useQuery<AnnouncementResponse[], Error>({
    queryKey: ["announcements", communityId, effectiveBaseUrl],
    queryFn: () =>
      fetchCommunityAnnouncements(communityId, authToken, effectiveBaseUrl),
    enabled: Boolean(communityId && authToken),
    refetchOnMount: "always",
  });

  const presetsQuery = useQuery<CommunityPresetItem[], Error>({
    queryKey: ["community-game-presets", communityId, effectiveBaseUrl],
    queryFn: () => fetchCommunityPresets(effectiveBaseUrl, communityId, authToken),
    enabled: Boolean(communityId && authToken),
    refetchOnMount: "always",
  });

  const venues = useMemo(() => venuesQuery.data ?? [], [venuesQuery.data]);
  const presets = useMemo(() => presetsQuery.data ?? [], [presetsQuery.data]);
  const announcements = announcementsQuery.data ?? [];

  const refreshRelatedQueries = async () => {
    await Promise.all([
      announcementsQuery.refetch(),
      queryClient.invalidateQueries({
        queryKey: ["match-tracker-games", communityId],
      }),
      queryClient.invalidateQueries({ queryKey: ["signup-group-games"] }),
    ]);
  };

  const form = useAnnouncementForm({
    communityId,
    defaultChatId: community.chat_id,
    authToken,
    effectiveBaseUrl,
    presets,
    onSaved: refreshRelatedQueries,
  });

  const [publishOption, setPublishOption] = useState<"now" | "scheduled">(() =>
    form.publishAt ? "scheduled" : "now"
  );

  useEffect(() => {
    if (form.publishMode === "scheduled" || Boolean(form.publishAt)) {
      setPublishOption("scheduled");
    } else {
      setPublishOption("now");
    }
  }, [form.editing, form.publishMode, form.publishAt]);

  const handlePublishModeChange = (nextMode: "now" | "scheduled") => {
    setPublishOption(nextMode);
    if (typeof form.setPublishMode === "function") {
      form.setPublishMode(nextMode);
    }
    if (nextMode === "now") {
      form.setPublishAt("");
    } else if (!form.publishAt) {
      const now = new Date();
      now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
      form.setPublishAt(now.toISOString().slice(0, 16));
    }
  };

  const handleEditAnnouncement = (item: AnnouncementResponse) => {
    setActionError(null);
    setConfirmDeleteId(null);
    form.beginEdit(item);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDeleteAnnouncement = async (item: AnnouncementResponse) => {
    if (!item.id || deletingId) return;
    setActionError(null);
    setDeletingId(item.id);
    try {
      await deleteAnnouncement(item.id, authToken, effectiveBaseUrl);
      if (confirmDeleteId === item.id) {
        setConfirmDeleteId(null);
      }
      const editingRecord =
        form.editing && typeof form.editing === "object"
          ? (form.editing as { id?: unknown })
          : undefined;
      if (editingRecord?.id === item.id) {
        form.reset();
      }
      await refreshRelatedQueries();
    } catch (err: unknown) {
      setActionError(
        getErrorMessage(err, "Не удалось удалить анонс. Попробуйте ещё раз.")
      );
    } finally {
      setDeletingId((prev) => (prev === item.id ? null : prev));
    }
  };

  const combinedError = actionError || form.error;
  const isBusy = form.busy || Boolean(deletingId);

  return (
    <SubScreen title="Анонсы" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light d-grid gap-3">
        {combinedError && (
          <div className="alert alert-danger py-2 small mb-0" role="alert">
            {combinedError}
          </div>
        )}
        {form.notice && (
          <div className="alert alert-success py-2 small mb-0">
            {form.notice}
          </div>
        )}

        <form
          onSubmit={form.submit}
          className="card bg-body-tertiary border border-secondary-subtle rounded-3"
        >
          <div className="card-body d-grid gap-2">
            <div className="d-flex justify-content-between align-items-center gap-2">
              <span
                className="small text-uppercase text-body-secondary"
                style={RUSSO_ONE_STYLE}
              >
                {form.editing ? "Редактировать анонс" : "Новый анонс"}
              </span>
              {form.editing && (
                <button
                  type="button"
                  className="btn btn-sm text-uppercase"
                  style={PRIMARY_BTN_STYLE}
                  onClick={() => form.reset()}
                  disabled={isBusy}
                >
                  Отмена
                </button>
              )}
            </div>

            <div>
              <label className="form-label small mb-1">Дата игры</label>
              <input
                type="date"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                style={{ fontVariantNumeric: "tabular-nums", colorScheme: "dark" }}
                value={form.gameDate ?? ""}
                onChange={(e) => form.setGameDate?.(e.target.value)}
                disabled={isBusy}
              />
            </div>

            {!form.editing && presets.length > 0 && (
              <div>
                <label className="form-label small mb-1">
                  Пресет по умолчанию
                </label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                  value={form.selectedPresetId || form.defaultPreset?.id || ""}
                  onChange={(e) => form.selectPreset(e.target.value)}
                  disabled={isBusy || presetsQuery.isLoading}
                >
                  {presets.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                      {preset.isDefault ? " (по умолчанию)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="row g-2">
              <div className="col-6">
                <label className="form-label small mb-1">Лимит игроков</label>
                <input
                  type="number"
                  min={1}
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  value={form.slotsCount}
                  onChange={(e) => form.setSlotsCount(e.target.value)}
                  disabled={isBusy}
                />
              </div>
              <div className="col-6">
                <label className="form-label small mb-1">Взнос</label>
                <input
                  type="text"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  value={form.price}
                  onChange={(e) => form.setPrice(e.target.value)}
                  disabled={isBusy}
                />
              </div>
            </div>

            <div className="row g-2">
              <div className="col-6">
                <label className="form-label small mb-1">Начало</label>
                <input
                  type="time"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums", colorScheme: "dark" }}
                  value={form.startTime}
                  onChange={(e) => form.setStartTime(e.target.value)}
                  disabled={isBusy}
                />
              </div>
              <div className="col-6">
                <label className="form-label small mb-1">Окончание</label>
                <input
                  type="time"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums", colorScheme: "dark" }}
                  value={form.endTime}
                  onChange={(e) => form.setEndTime(e.target.value)}
                  disabled={isBusy}
                />
              </div>
            </div>

            <div>
              <label className="form-label small mb-1">Организатор</label>
              <input
                type="text"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                value={form.organizer}
                onChange={(e) => form.setOrganizer(e.target.value)}
                disabled={isBusy}
              />
            </div>

            <div>
              <label className="form-label small mb-1">Реквизиты оплаты</label>
              <input
                type="text"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                value={form.paymentDetails}
                onChange={(e) => form.setPaymentDetails(e.target.value)}
                disabled={isBusy}
              />
            </div>

            <div>
              <label className="form-label small mb-1">Публикация</label>
              <div className="btn-group w-100" role="group">
                <button
                  type="button"
                  className="btn btn-sm text-uppercase"
                  style={
                    publishOption === "now"
                      ? PRIMARY_BTN_STYLE
                      : {
                          ...RUSSO_ONE_STYLE,
                          backgroundColor: "#1e2024",
                          borderColor: ACCENT_COLOR,
                          color: ACCENT_COLOR,
                        }
                  }
                  onClick={() => handlePublishModeChange("now")}
                  disabled={isBusy}
                >
                  Сейчас
                </button>
                <button
                  type="button"
                  className="btn btn-sm text-uppercase"
                  style={
                    publishOption === "scheduled"
                      ? PRIMARY_BTN_STYLE
                      : {
                          ...RUSSO_ONE_STYLE,
                          backgroundColor: "#1e2024",
                          borderColor: ACCENT_COLOR,
                          color: ACCENT_COLOR,
                        }
                  }
                  onClick={() => handlePublishModeChange("scheduled")}
                  disabled={isBusy}
                >
                  Запланировать
                </button>
              </div>
            </div>

            {publishOption === "scheduled" && (
              <div>
                <label className="form-label small mb-1">
                  День и время публикации
                </label>
                <input
                  type="datetime-local"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums", colorScheme: "dark" }}
                  value={form.publishAt}
                  onChange={(e) => form.setPublishAt(e.target.value)}
                  disabled={isBusy}
                />
              </div>
            )}

            {venues.length > 0 && (
              <div>
                <label className="form-label small mb-1">Площадка</label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                  value={form.venueId}
                  onChange={(e) => form.setVenueId(e.target.value)}
                  disabled={isBusy}
                >
                  <option value="">— не выбрана —</option>
                  {venues.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <AnnouncementRemindersSection
              reminders={form.reminders}
              reminderAt={form.reminderAt}
              disabled={isBusy}
              onReminderAtChange={form.setReminderAt}
              onAddReminder={form.addReminder}
              onRemoveReminder={form.removeReminder}
            />

            <div>
              <label className="form-label small mb-1">
                Описание (необязательно)
              </label>
              <textarea
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                rows={3}
                placeholder="Дополнительное описание..."
                value={form.description}
                onChange={(e) => form.setDescription(e.target.value)}
                disabled={isBusy}
              />
            </div>

            <button
              type="submit"
              disabled={isBusy || !authToken}
              className="btn w-100 py-2 text-uppercase mt-1"
              style={PRIMARY_BTN_STYLE}
            >
              {form.busy
                ? "Сохранение..."
                : form.editing
                  ? "Сохранить и обновить Telegram"
                  : "Создать анонс"}
            </button>
          </div>
        </form>

        <section className="card bg-body-tertiary border border-secondary-subtle rounded-3">
          <div className="card-body">
            <div
              className="small text-uppercase text-body-secondary mb-2"
              style={RUSSO_ONE_STYLE}
            >
              Список анонсов
            </div>
            {announcementsQuery.isLoading ? (
              <div className="small text-body-secondary">Загрузка...</div>
            ) : announcements.length === 0 ? (
              <div className="small text-body-secondary">
                Анонсов пока нет.
              </div>
            ) : (
              <div className="d-grid gap-2">
                {announcements.map((item) => {
                  const raw = item as AnnouncementResponse &
                    Record<string, unknown>;
                  const desc =
                    typeof raw.description === "string"
                      ? raw.description
                      : item.body || "";
                  const isConfirmingDelete = confirmDeleteId === item.id;
                  const isDeletingThis = deletingId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="card bg-dark border-secondary-subtle text-light rounded-3"
                    >
                      <div className="card-body py-2 px-3">
                        <div className="d-flex justify-content-between align-items-start gap-2">
                          <div className="fw-semibold min-w-0 text-truncate">
                            {item.title || "Анонс"}
                          </div>
                          {item.status && (
                            <span
                              className="badge border text-uppercase flex-shrink-0"
                              style={{
                                ...RUSSO_ONE_STYLE,
                                backgroundColor: ACCENT_COLOR,
                                borderColor: DARK_INK_COLOR,
                                color: DARK_INK_COLOR,
                              }}
                            >
                              {item.status}
                            </span>
                          )}
                        </div>
                        {desc && (
                          <div className="small text-body-secondary mt-1 text-break">
                            {desc}
                          </div>
                        )}
                        <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-2">
                          <div
                            className="small text-body-secondary"
                            style={{ fontVariantNumeric: "tabular-nums" }}
                          >
                            {formatPublishTimestamp(item.publish_at)}
                          </div>
                          <div className="d-flex gap-2">
                            <button
                              type="button"
                              className="btn btn-sm d-inline-flex align-items-center justify-content-center p-0"
                              style={{
                                ...PRIMARY_BTN_STYLE,
                                width: "32px",
                                height: "32px",
                              }}
                              disabled={isBusy}
                              aria-label="Редактировать анонс"
                              title="Редактировать анонс"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleEditAnnouncement(item);
                              }}
                            >
                              <svg
                                xmlns="http://www.w3.org/2000/svg"
                                width="14"
                                height="14"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                style={{ color: DARK_INK_COLOR }}
                                aria-hidden="true"
                              >
                                <path d="M12 20h9" />
                                <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                              </svg>
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger d-inline-flex align-items-center justify-content-center p-0"
                              style={{ width: "32px", height: "32px" }}
                              disabled={isBusy}
                              aria-label="Удалить анонс"
                              aria-expanded={isConfirmingDelete}
                              title="Удалить анонс"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActionError(null);
                                setConfirmDeleteId((prev) =>
                                  prev === item.id ? null : item.id,
                                );
                              }}
                            >
                              {isDeletingThis ? (
                                <span
                                  className="spinner-border spinner-border-sm"
                                  role="status"
                                  aria-hidden="true"
                                />
                              ) : (
                                <svg
                                  xmlns="http://www.w3.org/2000/svg"
                                  width="14"
                                  height="14"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <path d="M3 6h18" />
                                  <path d="M8 6V4h8v2" />
                                  <path d="M19 6l-1 14H6L5 6" />
                                  <line x1="10" y1="11" x2="10" y2="17" />
                                  <line x1="14" y1="11" x2="14" y2="17" />
                                </svg>
                              )}
                            </button>
                          </div>
                        </div>

                        {isConfirmingDelete && (
                          <div
                            role="group"
                            aria-label={`Подтверждение удаления анонса ${item.title || "Анонс"}`}
                            className="mt-2 pt-2 border-top border-secondary-subtle d-flex align-items-center justify-content-between gap-2 flex-wrap"
                          >
                            <span className="small text-warning">
                              Удалить анонс «{item.title || "Анонс"}»?
                            </span>
                            <div className="d-flex gap-2">
                              <button
                                type="button"
                                className="btn btn-sm btn-danger text-uppercase"
                                style={RUSSO_ONE_STYLE}
                                disabled={isBusy}
                                onClick={() => void handleDeleteAnnouncement(item)}
                              >
                                {isDeletingThis ? "Удаление..." : "Подтвердить"}
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-secondary text-uppercase"
                                style={RUSSO_ONE_STYLE}
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Отмена
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </SubScreen>
  );
};
