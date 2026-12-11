import React, { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { UserCommunity } from "../../features/communities/communities.api";
import { getSessionToken } from "../../features/auth/session-store";
import {
  fetchCommunityAnnouncements,
  type AnnouncementResponse,
} from "../../features/announcements/announcements.api";
import {
  fetchCommunityPresets,
  formatAnnouncementTime,
  type CommunityPresetItem,
} from "../../features/announcements/announcement-presets";
import {
  fetchCommunityGames,
  type GameSummaryItem,
} from "../../features/match-tracker/match-tracker.api";
import { fetchVenues, type Venue } from "../../features/venues/venues.api";
import { SubScreen } from "../../components/SubScreen";
import { buildApiUrl, useSignupSession } from "../../app/providers";
import { AnnouncementRemindersSection } from "./AnnouncementRemindersSection";
import { useAnnouncementForm } from "./useAnnouncementForm";

interface Props {
  community: UserCommunity;
  token?: string;
  apiBaseUrl?: string;
  onBack: () => void;
}

const tokenOf = (token?: string) => token?.trim() || getSessionToken() || "";

export const ManagementAnnouncementsPage: React.FC<Props> = ({
  community,
  token,
  apiBaseUrl,
  onBack,
}) => {
  const { apiBaseUrl: sessionApiBaseUrl } = useSignupSession();
  const effectiveBaseUrl = buildApiUrl(
    apiBaseUrl || sessionApiBaseUrl,
    ""
  ).replace(/\/+$/, "");
  const communityId = String(community.id);
  const authToken = tokenOf(token);

  const gamesQuery = useQuery<GameSummaryItem[], Error>({
    queryKey: ["management-games", communityId, effectiveBaseUrl],
    queryFn: () => fetchCommunityGames(communityId),
    enabled: Boolean(communityId),
    refetchOnMount: "always",
  });

  const venuesQuery = useQuery<Venue[], Error>({
    queryKey: ["venues", communityId, effectiveBaseUrl],
    queryFn: () => fetchVenues(communityId, authToken),
    enabled: Boolean(communityId && authToken),
    refetchOnMount: "always",
  });

  const announcementsQuery = useQuery<AnnouncementResponse[], Error>({
    queryKey: ["announcements", communityId, effectiveBaseUrl],
    queryFn: () => fetchCommunityAnnouncements(communityId, authToken, effectiveBaseUrl),
    enabled: Boolean(communityId && authToken),
    refetchOnMount: "always",
  });

  const presetsQuery = useQuery<CommunityPresetItem[], Error>({
    queryKey: ["community-game-presets", communityId, effectiveBaseUrl],
    queryFn: () => fetchCommunityPresets(effectiveBaseUrl, communityId, authToken),
    enabled: Boolean(communityId),
    refetchOnMount: "always",
  });

  const games = useMemo(() => gamesQuery.data ?? [], [gamesQuery.data]);
  const venues = useMemo(() => venuesQuery.data ?? [], [venuesQuery.data]);
  const presets = useMemo(() => presetsQuery.data ?? [], [presetsQuery.data]);
  const announcements = announcementsQuery.data ?? [];

  const form = useAnnouncementForm({
    communityId,
    defaultChatId: community.chat_id,
    authToken,
    effectiveBaseUrl,
    games,
    presets,
    onSaved: async () => {
      await Promise.all([announcementsQuery.refetch(), gamesQuery.refetch()]);
    },
  });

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
          className="card bg-body-tertiary border-secondary-subtle"
        >
          <div className="card-body d-grid gap-2">
            <div className="d-flex justify-content-between align-items-center">
              <span className="small text-uppercase text-body-secondary fw-semibold">
                {form.editing ? "Редактировать анонс" : "Новый анонс"}
              </span>
              {form.editing && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  onClick={form.reset}
                >
                  Отмена
                </button>
              )}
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

            {!form.editing && (
              <div>
                <label className="form-label small mb-1">Игра</label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                  value={form.gameId}
                  onChange={(e) => form.selectGame(e.target.value)}
                  disabled={form.busy || gamesQuery.isLoading}
                >
                  <option value="">— выберите игру —</option>
                  {games.map((game) => (
                    <option key={game.id} value={game.id}>
                      {game.title} · {game.game_date}{" "}
                      {formatAnnouncementTime(game.start_time)}
                    </option>
                  ))}
                </select>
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

            <div>
              <label className="form-label small mb-1">Заголовок</label>
              <input
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                placeholder="Заголовок анонса"
                value={form.title}
                onChange={(e) => form.setTitle(e.target.value)}
                disabled={form.busy}
              />
            </div>

            <div>
              <label className="form-label small mb-1">Текст анонса</label>
              <textarea
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                rows={4}
                placeholder="Текст анонса"
                value={form.body}
                onChange={(e) => form.setBody(e.target.value)}
                disabled={form.busy}
              />
            </div>

            <div className="row g-2">
              <div className="col-6">
                <label className="form-label small mb-1">Лимит игроков</label>
                <input
                  type="number"
                  min={1}
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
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
                  value={form.endTime}
                  onChange={(e) => form.setEndTime(e.target.value)}
                  disabled={form.busy}
                />
              </div>
            </div>

            <div>
              <label className="form-label small mb-1">
                День недели (0–6, необязательно)
              </label>
              <input
                type="number"
                min={0}
                max={6}
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                placeholder="0–6"
                value={form.weekday}
                onChange={(e) => form.setWeekday(e.target.value)}
                disabled={form.busy}
              />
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
              <label className="form-label small mb-1">
                ID чата (target_chat_id)
              </label>
              <input
                type="number"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                placeholder="-100..."
                value={form.chatId}
                onChange={(e) => form.setChatId(e.target.value)}
                disabled={form.busy}
              />
            </div>

            <div>
              <label className="form-label small mb-1">
                Дата и время публикации
              </label>
              <input
                type="datetime-local"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                value={form.publishAt}
                onChange={(e) => form.setPublishAt(e.target.value)}
                disabled={form.busy}
              />
            </div>

            {!form.editing && (
              <div className="form-check form-switch my-1">
                <input
                  id="announcement-open-signup"
                  type="checkbox"
                  className="form-check-input"
                  checked={form.openSignup}
                  onChange={(e) => form.setOpenSignup(e.target.checked)}
                  disabled={form.busy}
                />
                <label
                  htmlFor="announcement-open-signup"
                  className="form-check-label small"
                >
                  Открыть запись на игру после публикации
                </label>
              </div>
            )}

            <AnnouncementRemindersSection
              reminders={form.reminders}
              reminderAt={form.reminderAt}
              reminderText={form.reminderText}
              disabled={form.busy}
              onReminderAtChange={form.setReminderAt}
              onReminderTextChange={form.setReminderText}
              onAddReminder={form.addReminder}
              onRemoveReminder={form.removeReminder}
            />

            <button
              disabled={form.busy}
              className="btn btn-info text-dark fw-semibold mt-1"
            >
              {form.busy
                ? "Сохранение..."
                : form.editing
                  ? "Сохранить и обновить Telegram"
                  : "Создать анонс"}
            </button>
          </div>
        </form>

        <section className="card bg-body-tertiary border-secondary-subtle">
          <div className="card-body">
            <div className="small text-uppercase text-body-secondary fw-semibold mb-2">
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
                {announcements.map((item) => (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    className="card bg-dark border-secondary-subtle text-light"
                    style={{ cursor: "pointer" }}
                    onClick={() => form.beginEdit(item)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        form.beginEdit(item);
                      }
                    }}
                  >
                    <div className="card-body py-2 px-3">
                      <div className="d-flex justify-content-between align-items-start gap-2">
                        <div className="fw-semibold">{item.title || "Анонс"}</div>
                        <span className="badge text-bg-secondary">
                          {item.status}
                        </span>
                      </div>
                      {item.body && (
                        <div className="small text-body-secondary mt-1 text-break">
                          {item.body}
                        </div>
                      )}
                      <div className="small text-body-secondary mt-1">
                        chat {item.target_chat_id ?? "—"}
                        {item.publish_at
                          ? ` · ${new Date(item.publish_at).toLocaleString("ru-RU")}`
                          : ""}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </SubScreen>
  );
};
