import React, { useEffect, useState } from "react";
import type { UserCommunity } from "../../features/communities/communities.api";
import { fetchVenues, type Venue } from "../../features/venues/venues.api";
import { SubScreen } from "../../components/SubScreen";

export type AnnouncementPublishMode = "immediate" | "scheduled";

export interface CreateAnnouncementPayload {
  community_id: string;
  title: string;
  body: string;
  venue_id: string | null;
  venue_name: string | null;
  venue_map_link: string | null;
  game_date: string;
  start_time: string;
  end_time: string;
  slots_count: number;
  price: number | null;
  organizer: string;
  payment_details: string;
  publish_mode: AnnouncementPublishMode;
  publish_at: string | null;
  target_chat_ids: number[];
}

interface ManagementAnnouncementsPageProps {
  community: UserCommunity;
  token?: string;
  venues?: Venue[];
  onCreateAnnouncement?: (payload: CreateAnnouncementPayload) => Promise<void> | void;
  onBack: () => void;
}

function resolveAuthToken(explicitToken?: string): string {
  if (explicitToken && explicitToken.trim()) {
    return explicitToken.trim();
  }

  for (const storage of [window.sessionStorage, window.localStorage]) {
    for (const key of ["squad_session_token", "auth_token", "access_token", "token", "initData"]) {
      try {
        const val = storage.getItem(key);
        if (val && val.trim()) {
          return val.trim();
        }
      } catch {
        // Ignore storage access errors
      }
    }
  }

  const tgInitData = (
    window as unknown as {
      Telegram?: { WebApp?: { initData?: string } };
    }
  ).Telegram?.WebApp?.initData;

  if (tgInitData && tgInitData.trim()) {
    return tgInitData.trim();
  }

  return "";
}

function extractDefaultChatIds(community: UserCommunity): number[] {
  const raw = community as unknown as Record<string, unknown>;
  const ids: number[] = [];

  if (Array.isArray(raw.target_chat_ids)) {
    for (const v of raw.target_chat_ids) {
      const num = typeof v === "number" ? v : Number(v);
      if (Number.isSafeInteger(num) && num !== 0 && !ids.includes(num)) {
        ids.push(num);
      }
    }
  }

  const singleChat = raw.chat_id ?? raw.telegram_chat_id ?? raw.tg_chat_id;
  if (singleChat != null) {
    const num = typeof singleChat === "number" ? singleChat : Number(singleChat);
    if (Number.isSafeInteger(num) && num !== 0 && !ids.includes(num)) {
      ids.push(num);
    }
  }

  return ids;
}

function getDefaultGameDate(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10);
}

function normalizeTimeValue(raw: unknown, fallback: string): string {
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  return raw.slice(0, 5);
}

function readNonEmptyString(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

function readPositiveNumberString(raw: unknown): string | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? String(raw) : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim().replace(",", ".");
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? trimmed : null;
  }
  return null;
}

function readSlotsString(raw: unknown): string | null {
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw > 0 ? String(raw) : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    const parsed = Number(trimmed);
    return Number.isInteger(parsed) && parsed > 0 ? trimmed : null;
  }
  return null;
}

export const ManagementAnnouncementsPage: React.FC<ManagementAnnouncementsPageProps> = ({
  community,
  token,
  venues,
  onCreateAnnouncement,
  onBack,
}) => {
  const communityId = String(community.id);
  const defaultChatIds = extractDefaultChatIds(community);

  const [venueOptions, setVenueOptions] = useState<Venue[]>(() => venues ?? []);
  const [loadingVenues, setLoadingVenues] = useState<boolean>(false);
  const [venuesError, setVenuesError] = useState<string | null>(null);

  const [venueId, setVenueId] = useState<string>(() => venues?.[0]?.id ?? "");
  const [gameDate, setGameDate] = useState<string>(() => getDefaultGameDate());
  const [startTime, setStartTime] = useState<string>("19:00");
  const [endTime, setEndTime] = useState<string>("22:00");
  const [slotsCount, setSlotsCount] = useState<string>("18");
  const [priceInput, setPriceInput] = useState<string>("");
  const [organizer, setOrganizer] = useState<string>("");
  const [paymentDetails, setPaymentDetails] = useState<string>("");
  const [publishMode, setPublishMode] = useState<AnnouncementPublishMode>("immediate");
  const [publishAtLocal, setPublishAtLocal] = useState<string>("");

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const loadVenuesAndPreset = async () => {
      setVenuesError(null);
      const authToken = resolveAuthToken(token);

      if (venues && venues.length > 0) {
        const activeList = venues.filter((v) => v.is_active !== false);
        const listToUse = activeList.length > 0 ? activeList : venues;
        setVenueOptions(listToUse);
        setVenueId((prev) =>
          listToUse.some((v) => v.id === prev) ? prev : (listToUse[0]?.id ?? ""),
        );
      } else if (!authToken) {
        setVenuesError("Не найден токен авторизации для загрузки площадок.");
      } else {
        setLoadingVenues(true);
        try {
          const fetched = await fetchVenues(communityId, authToken);
          if (!active) return;
          const activeList = fetched.filter((v) => v.is_active !== false);
          const listToUse = activeList.length > 0 ? activeList : fetched;
          setVenueOptions(listToUse);
          setVenueId((prev) =>
            listToUse.some((v) => v.id === prev) ? prev : (listToUse[0]?.id ?? ""),
          );
        } catch (err) {
          if (!active) return;
          setVenuesError(
            err instanceof Error ? err.message : "Не удалось загрузить площадки.",
          );
        } finally {
          if (active) setLoadingVenues(false);
        }
      }

      if (!communityId) return;
      try {
        const res = await fetch(`/api/communities/${communityId}/presets/default`, {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
        });
        if (!res.ok || !active) return;
        const preset = (await res.json()) as Record<string, unknown>;
        if (!active) return;

        setStartTime((prev) => normalizeTimeValue(preset.default_start_time, prev));
        setEndTime((prev) => normalizeTimeValue(preset.default_end_time, prev));

        const nextSlots = readSlotsString(preset.default_player_limit);
        if (nextSlots !== null) {
          setSlotsCount(nextSlots);
        }

        const nextPrice = readPositiveNumberString(preset.default_entry_fee);
        if (nextPrice !== null) {
          setPriceInput((prev) => prev || nextPrice);
        }

        const nextOrganizer = readNonEmptyString(preset.organizer_name);
        if (nextOrganizer !== null) {
          setOrganizer((prev) => prev || nextOrganizer);
        }

        const nextPayment = readNonEmptyString(preset.payment_details);
        if (nextPayment !== null) {
          setPaymentDetails((prev) => prev || nextPayment);
        }

        const nextVenueId = readNonEmptyString(preset.default_venue_id);
        if (nextVenueId !== null) {
          setVenueId((prev) => prev || nextVenueId);
        }
      } catch {
        // Ignore preset fetch failure and keep defaults
      }
    };

    void loadVenuesAndPreset();
    return () => {
      active = false;
    };
  }, [communityId, token, venues]);

  const selectedVenue = venueOptions.find((v) => v.id === venueId) ?? null;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!gameDate) {
      setErrorMessage("Укажите дату игры.");
      return;
    }

    if (!startTime || !endTime) {
      setErrorMessage("Укажите время начала и окончания игры.");
      return;
    }

    if (endTime <= startTime) {
      setErrorMessage("Время окончания должно быть позже времени начала.");
      return;
    }

    const parsedSlots = Number(slotsCount);
    if (!Number.isInteger(parsedSlots) || parsedSlots < 1 || parsedSlots > 100) {
      setErrorMessage("Укажите корректное количество слотов (от 1 до 100).");
      return;
    }

    if (venueOptions.length > 0 && !venueId) {
      setErrorMessage("Выберите площадку.");
      return;
    }

    let parsedPrice: number | null = null;
    const trimmedPrice = priceInput.trim().replace(",", ".");
    if (trimmedPrice !== "") {
      const numPrice = Number(trimmedPrice);
      if (!Number.isFinite(numPrice) || numPrice < 0) {
        setErrorMessage("Укажите корректную стоимость (неотрицательное число).");
        return;
      }
      parsedPrice = numPrice;
    }

    const trimmedOrganizer = organizer.trim();
    if (!trimmedOrganizer) {
      setErrorMessage("Укажите организатора.");
      return;
    }

    const trimmedPayment = paymentDetails.trim();
    if (!trimmedPayment) {
      setErrorMessage("Укажите реквизиты для оплаты.");
      return;
    }

    let publishAtIso: string | null = null;
    if (publishMode === "scheduled") {
      if (!publishAtLocal) {
        setErrorMessage("Укажите дату и время для публикации по расписанию.");
        return;
      }
      const parsedDate = new Date(publishAtLocal);
      if (Number.isNaN(parsedDate.getTime())) {
        setErrorMessage("Некорректная дата публикации.");
        return;
      }
      publishAtIso = parsedDate.toISOString();
    }

    const derivedTitle = `${gameDate} (${startTime}–${endTime})`;
    const derivedBody = [
      selectedVenue ? `Площадка: ${selectedVenue.name}` : null,
      selectedVenue?.map_link ? `Карта: ${selectedVenue.map_link}` : null,
      `Слотов: ${parsedSlots}`,
      parsedPrice !== null ? `Стоимость: ${parsedPrice}` : null,
      `Организатор: ${trimmedOrganizer}`,
      `Реквизиты: ${trimmedPayment}`,
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n");

    const payload: CreateAnnouncementPayload = {
      community_id: communityId,
      title: derivedTitle,
      body: derivedBody,
      venue_id: selectedVenue ? selectedVenue.id : null,
      venue_name: selectedVenue ? selectedVenue.name : null,
      venue_map_link: selectedVenue ? selectedVenue.map_link : null,
      game_date: gameDate,
      start_time: startTime,
      end_time: endTime,
      slots_count: parsedSlots,
      price: parsedPrice,
      organizer: trimmedOrganizer,
      payment_details: trimmedPayment,
      publish_mode: publishMode,
      publish_at: publishAtIso,
      target_chat_ids: defaultChatIds,
    };

    try {
      setSubmitting(true);
      if (onCreateAnnouncement) {
        await onCreateAnnouncement(payload);
      }
      setSuccessMessage(
        publishMode === "scheduled"
          ? "Анонс запланирован к публикации."
          : "Анонс создан и отправлен на публикацию.",
      );
      setPriceInput("");
      setPaymentDetails("");
      if (publishMode === "scheduled") {
        setPublishAtLocal("");
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Не удалось создать анонс.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SubScreen title="Анонсы" onBack={onBack}>
      <div data-bs-theme="dark">
        <form
          onSubmit={handleSubmit}
          className="card bg-body-tertiary text-light border border-secondary-subtle shadow-sm p-3"
          noValidate
        >
          <h6 className="mb-3 text-info">Новый анонс</h6>

          {errorMessage && (
            <div className="alert alert-danger py-2 px-3 mb-3" role="alert">
              {errorMessage}
            </div>
          )}

          {venuesError && (
            <div className="alert alert-warning py-2 px-3 mb-3" role="alert">
              {venuesError}
            </div>
          )}

          {successMessage && (
            <div className="alert alert-success py-2 px-3 mb-3" role="status">
              {successMessage}
            </div>
          )}

          <div className="row g-3 mb-3">
            <div className="col-12 col-sm-4">
              <label htmlFor="announcement-game-date" className="form-label">
                Дата игры
              </label>
              <input
                id="announcement-game-date"
                type="date"
                className="form-control bg-dark text-light border-secondary-subtle"
                value={gameDate}
                onChange={(e) => setGameDate(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="col-6 col-sm-4">
              <label htmlFor="announcement-start-time" className="form-label">
                Время начала
              </label>
              <input
                id="announcement-start-time"
                type="time"
                className="form-control bg-dark text-light border-secondary-subtle"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="col-6 col-sm-4">
              <label htmlFor="announcement-end-time" className="form-label">
                Время окончания
              </label>
              <input
                id="announcement-end-time"
                type="time"
                className="form-control bg-dark text-light border-secondary-subtle"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="row g-3 mb-3">
            <div className="col-12 col-sm-4">
              <label htmlFor="announcement-slots" className="form-label">
                Количество слотов
              </label>
              <input
                id="announcement-slots"
                type="number"
                min={1}
                max={100}
                className="form-control bg-dark text-light border-secondary-subtle"
                value={slotsCount}
                onChange={(e) => setSlotsCount(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="col-12 col-sm-8">
              <label htmlFor="announcement-venue" className="form-label">
                Площадка
              </label>
              <select
                id="announcement-venue"
                className="form-select bg-dark text-light border-secondary-subtle"
                value={venueId}
                onChange={(e) => setVenueId(e.target.value)}
                disabled={submitting || loadingVenues || venueOptions.length === 0}
              >
                {loadingVenues ? (
                  <option value="">Загрузка площадок...</option>
                ) : venueOptions.length === 0 ? (
                  <option value="">Нет доступных площадок</option>
                ) : (
                  venueOptions.map((venue) => (
                    <option key={venue.id} value={venue.id}>
                      {venue.name}
                    </option>
                  ))
                )}
              </select>
              {selectedVenue?.map_link && (
                <div className="form-text">
                  <a
                    href={selectedVenue.map_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link-info text-decoration-none"
                  >
                    Открыть на карте
                  </a>
                </div>
              )}
            </div>
          </div>

          <div className="row g-3 mb-3">
            <div className="col-12 col-sm-5">
              <label htmlFor="announcement-price" className="form-label">
                Стоимость
              </label>
              <input
                id="announcement-price"
                type="text"
                inputMode="decimal"
                className="form-control bg-dark text-light border-secondary-subtle"
                placeholder="Например: 2500"
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="col-12 col-sm-7">
              <label htmlFor="announcement-organizer" className="form-label">
                Организатор
              </label>
              <input
                id="announcement-organizer"
                type="text"
                className="form-control bg-dark text-light border-secondary-subtle"
                placeholder="Имя или @username организатора"
                value={organizer}
                onChange={(e) => setOrganizer(e.target.value)}
                maxLength={120}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="mb-3">
            <label htmlFor="announcement-payment-details" className="form-label">
              Реквизиты
            </label>
            <input
              id="announcement-payment-details"
              type="text"
              className="form-control bg-dark text-light border-secondary-subtle"
              placeholder="Номер карты / Kaspi / телефон получателя"
              value={paymentDetails}
              onChange={(e) => setPaymentDetails(e.target.value)}
              maxLength={256}
              disabled={submitting}
            />
          </div>

          <div className="row g-3 mb-3">
            <div className="col-12 col-sm-6">
              <label htmlFor="announcement-publish-mode" className="form-label">
                Публикация
              </label>
              <select
                id="announcement-publish-mode"
                className="form-select bg-dark text-light border-secondary-subtle"
                value={publishMode}
                onChange={(e) =>
                  setPublishMode(e.target.value as AnnouncementPublishMode)
                }
                disabled={submitting}
              >
                <option value="immediate">Опубликовать сейчас</option>
                <option value="scheduled">По расписанию</option>
              </select>
            </div>

            {publishMode === "scheduled" && (
              <div className="col-12 col-sm-6">
                <label htmlFor="announcement-publish-at" className="form-label">
                  Дата и время публикации
                </label>
                <input
                  id="announcement-publish-at"
                  type="datetime-local"
                  className="form-control bg-dark text-light border-secondary-subtle"
                  value={publishAtLocal}
                  onChange={(e) => setPublishAtLocal(e.target.value)}
                  disabled={submitting}
                />
              </div>
            )}
          </div>

          <div className="d-flex justify-content-end">
            <button
              type="submit"
              className="btn btn-info text-dark fw-semibold"
              disabled={submitting}
            >
              {submitting ? "Сохранение..." : "Создать анонс"}
            </button>
          </div>
        </form>
      </div>
    </SubScreen>
  );
};
