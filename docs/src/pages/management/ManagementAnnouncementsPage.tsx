import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { UserCommunity } from "../../features/communities/communities.api";
import { getSessionToken } from "../../features/auth/session-store";
import {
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

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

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

  const form = useAnnouncementForm({
    communityId,
    defaultChatId: community.chat_id,
    authToken,
    effectiveBaseUrl,
    presets,
    onSaved: async () => {
      await Promise.all([
        announcementsQuery.refetch(),
        queryClient.invalidateQueries({
          queryKey: ["match-tracker-games", communityId],
        }),
        queryClient.invalidateQueries({ queryKey: ["signup-group-games"] }),
      ]);
    },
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
    form.beginEdit(item);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <SubScreen title="Анонсы" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light d-grid gap-3">
        {form.error && (
          <div className="alert alert-danger py-2 small mb-0">{form.error}</div>
        )}
        {form.notice && (
          <div className="alert alert-success py-2 small mb-0">{form.notice}</div>
        )}

        <form
          onSubmit={form.submit}
          className="card bg-body-tertiary border border-secondary-subtle rounded-3"
        >
          <div className="card-body d-grid gap-2">
            <div className="d-flex justify-content-between align-items-center">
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
                style={{ fontVariantNumeric: "tabular-nums" }}
                value={form.gameDate ?? ""}
                onChange={(e) => form.setGameDate?.(e.target.value)}
                disabled={form.busy}
              />
            </div>

            {!form.editing && presets.length > 0 && (
              <div>
                <label className="form-label small mb-1">Пресет по умолчанию</label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                  value={form.selectedPresetId || form.defaultPreset?.id || ""}
                  onChange={(e) => form.selectPreset(e.target.value)}
                  disabled={form.busy || presetsQuery.isLoading}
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
                  disabled={form.busy}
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
                  disabled={form.busy}
                />
              </div>
            </div>

            <div className="row g-2">
              <div className="col-6">
                <label className="form-label small mb-1">Начало</label>
                <input
                  type="time"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  value={form.startTime}
                  onChange={(e) => form.setStartTime(e.target.value)}
                  disabled={form.busy}
                />
              </div>
              <div className="col-6">
                <label className="form-label small mb-1">Окончание</label>
                <input
                  type="time"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  value={form.endTime}
                  onChange={(e) => form.setEndTime(e.target.value)}
                  disabled={form.busy}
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
                disabled={form.busy}
              />
            </div>

            <div>
              <label className="form-label small mb-1">Реквизиты оплаты</label>
              <input
                type="text"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                value={form.paymentDetails}
                onChange={(e) => form.setPaymentDetails(e.target.value)}
                disabled={form.busy}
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
                  disabled={form.busy}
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
                  disabled={form.busy}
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
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  value={form.publishAt}
                  onChange={(e) => form.setPublishAt(e.target.value)}
                  disabled={form.busy}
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
                  disabled={form.busy}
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
              disabled={form.busy}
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
                disabled={form.busy}
              />
            </div>

            <button
              disabled={form.busy}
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
              Прошлые анонсы
            </div>
            {announcementsQuery.isLoading ? (
              <div className="small text-body-secondary">Загрузка...</div>
            ) : announcements.length === 0 ? (
              <div className="small text-body-secondary">
                Прошлых анонсов пока нет.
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
                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      className="card bg-dark border-secondary-subtle text-light rounded-3"
                      style={{ cursor: "pointer" }}
                      onClick={() => handleEditAnnouncement(item)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleEditAnnouncement(item);
                        }
                      }}
                    >
                      <div className="card-body py-2 px-3">
                        <div className="d-flex justify-content-between align-items-start gap-2">
                          <div className="fw-semibold">
                            {item.title || "Анонс"}
                          </div>
                          <span
                            className="badge border text-uppercase"
                            style={{
                              ...RUSSO_ONE_STYLE,
                              backgroundColor: ACCENT_COLOR,
                              borderColor: DARK_INK_COLOR,
                              color: DARK_INK_COLOR,
                            }}
                          >
                            {item.status}
                          </span>
                        </div>
                        {desc && (
                          <div className="small text-body-secondary mt-1 text-break">
                            {desc}
                          </div>
                        )}
                        <div
                          className="small text-body-secondary mt-1"
                          style={{ fontVariantNumeric: "tabular-nums" }}
                        >
                          {formatPublishTimestamp(item.publish_at)}
                        </div>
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
