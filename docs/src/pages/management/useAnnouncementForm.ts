import { useEffect, useMemo, useRef, useState } from "react";
import {
  createAnnouncement,
  updateAnnouncement,
  type AnnouncementCreateRequest,
  type AnnouncementPublishMode,
  type AnnouncementResponse,
  type AnnouncementUpdateRequest,
} from "../../features/announcements/announcements.api";
import {
  formatAnnouncementTime,
  type CommunityPresetItem,
  type PaymentReminderItem,
} from "../../features/announcements/announcement-presets";

interface UseAnnouncementFormParams {
  communityId: string;
  defaultChatId?: number | string | null;
  authToken: string;
  effectiveBaseUrl: string;
  presets: CommunityPresetItem[];
  onSaved: (wasEditing: boolean, isScheduled: boolean) => Promise<void>;
}

function toLocalDateInput(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toLocalDateTimeInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed.slice(0, 16);
  }
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  const hours = String(parsed.getHours()).padStart(2, "0");
  const minutes = String(parsed.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function getLocalTodayDateInput(): string {
  return toLocalDateInput(new Date());
}

function resolveNextWeekdayDate(targetWeekday: number): string {
  const now = new Date();
  const currentWeekday = (now.getDay() + 6) % 7;
  const deltaDays = (targetWeekday - currentWeekday + 7) % 7;
  const target = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + deltaDays,
  );
  return toLocalDateInput(target);
}

function extractPresetVenueId(preset: CommunityPresetItem): string {
  const rec = preset as CommunityPresetItem & Record<string, unknown>;
  const raw =
    preset.venueId ??
    rec.default_venue_id ??
    rec.defaultVenueId ??
    rec.venue_id ??
    "";
  return typeof raw === "string" ? raw.trim() : "";
}

function getErrorMessage(cause: unknown, fallback: string): string {
  if (cause && typeof cause === "object") {
    const rec = cause as { detail?: unknown; message?: unknown };
    if (typeof rec.detail === "string" && rec.detail.trim()) {
      return rec.detail.trim();
    }
    if (typeof rec.message === "string" && rec.message.trim()) {
      return rec.message.trim();
    }
  }
  return fallback;
}

export function useAnnouncementForm({
  communityId,
  defaultChatId,
  authToken,
  effectiveBaseUrl,
  presets,
  onSaved,
}: UseAnnouncementFormParams) {
  const defaultPreset = useMemo(
    () => presets.find((p) => p.isDefault) ?? presets[0] ?? null,
    [presets],
  );

  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [venueId, setVenueId] = useState("");
  const [chatId, setChatId] = useState(String(defaultChatId || ""));
  const [description, setDescription] = useState("");

  const [gameDate, setGameDate] = useState<string>(() => getLocalTodayDateInput());
  const [slotsCount, setSlotsCount] = useState("18");
  const [price, setPrice] = useState("200");
  const [startTime, setStartTime] = useState("19:00");
  const [endTime, setEndTime] = useState("22:00");
  const [organizer, setOrganizer] = useState("");
  const [paymentDetails, setPaymentDetails] = useState("");

  const [publishMode, setPublishModeState] = useState<"now" | "scheduled">("now");
  const [publishAt, setPublishAt] = useState("");
  const [reminders, setReminders] = useState<PaymentReminderItem[]>([]);
  const [reminderAt, setReminderAt] = useState("");

  const [editing, setEditing] = useState<AnnouncementResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const appliedKeyRef = useRef<string | null>(null);

  const setPublishMode = (nextMode: "now" | "scheduled") => {
    setPublishModeState(nextMode);
    if (nextMode === "now") {
      setPublishAt("");
    }
  };

  const applyPresetToForm = (preset: CommunityPresetItem) => {
    const presetRecord = preset as CommunityPresetItem & Record<string, unknown>;
    setSelectedPresetId(preset.id);
    setVenueId(extractPresetVenueId(preset));
    if (preset.targetChatId) {
      setChatId(String(preset.targetChatId));
    } else if (defaultChatId) {
      setChatId(String(defaultChatId));
    }
    if (typeof preset.description === "string") {
      setDescription(preset.description);
    }
    if (typeof presetRecord.gameDate === "string" && presetRecord.gameDate) {
      setGameDate(presetRecord.gameDate.slice(0, 10));
    } else if (
      typeof presetRecord.game_date === "string" &&
      presetRecord.game_date
    ) {
      setGameDate(presetRecord.game_date.slice(0, 10));
    } else if (
      typeof preset.gameDayWeekday === "number" &&
      preset.gameDayWeekday >= 0 &&
      preset.gameDayWeekday <= 6
    ) {
      setGameDate(resolveNextWeekdayDate(preset.gameDayWeekday));
    }
    if (preset.slotsCount !== undefined) {
      setSlotsCount(String(preset.slotsCount));
    }
    if (preset.price !== undefined) {
      setPrice(preset.price);
    }
    if (preset.startTime) {
      setStartTime(preset.startTime);
    }
    if (preset.endTime) {
      setEndTime(preset.endTime);
    }
    if (preset.organizer !== undefined) {
      setOrganizer(preset.organizer);
    }
    if (preset.paymentDetails !== undefined) {
      setPaymentDetails(preset.paymentDetails);
    }
    if (typeof preset.publishAt === "string" && preset.publishAt) {
      setPublishAt(toLocalDateTimeInput(preset.publishAt));
      setPublishModeState("scheduled");
    } else {
      setPublishAt("");
      setPublishModeState("now");
    }
    if (preset.paymentReminders) {
      setReminders(
        preset.paymentReminders.map((at, idx) => ({
          id: `preset-rem-${idx}-${Date.now()}`,
          remindAt: toLocalDateTimeInput(at),
        })),
      );
    }
  };

  useEffect(() => {
    appliedKeyRef.current = null;
    setSelectedPresetId("");
    setEditing(null);
    setError(null);
    setNotice(null);
  }, [communityId]);

  useEffect(() => {
    if (defaultChatId) {
      setChatId(String(defaultChatId));
    }
  }, [defaultChatId]);

  useEffect(() => {
    if (editing) return;
    if (!defaultPreset) return;
    const key = `${communityId}:${defaultPreset.id}`;
    if (appliedKeyRef.current === key) return;

    appliedKeyRef.current = key;
    applyPresetToForm(defaultPreset);
  }, [communityId, defaultPreset, editing]);

  const selectPreset = (presetId: string) => {
    const chosen = presets.find((p) => p.id === presetId);
    if (chosen) {
      setError(null);
      setNotice(null);
      applyPresetToForm(chosen);
    }
  };

  const addReminder = () => {
    if (!reminderAt) return;
    setReminders((prev) => [
      ...prev,
      {
        id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        remindAt: reminderAt,
      },
    ]);
    setReminderAt("");
  };

  const removeReminder = (id: string) => {
    setReminders((prev) => prev.filter((item) => item.id !== id));
  };

  const reset = (keepNotice = false) => {
    setEditing(null);
    setReminderAt("");
    setError(null);
    if (!keepNotice) {
      setNotice(null);
    }
    if (defaultPreset) {
      applyPresetToForm(defaultPreset);
    } else {
      setSelectedPresetId("");
      setDescription("");
      setVenueId("");
      setGameDate(getLocalTodayDateInput());
      setSlotsCount("18");
      setPrice("200");
      setStartTime("19:00");
      setEndTime("22:00");
      setOrganizer("");
      setPaymentDetails("");
      setPublishModeState("now");
      setPublishAt("");
      setReminders([]);
    }
  };

  const beginEdit = (item: AnnouncementResponse) => {
    const raw = item as AnnouncementResponse & Record<string, unknown>;
    setError(null);
    setNotice(null);
    setEditing(item);
    setVenueId(item.venue_id || "");
    setChatId(String(item.target_chat_id || defaultChatId || ""));
    setDescription(
      typeof raw.description === "string" ? raw.description : item.body || "",
    );
    setGameDate(
      typeof item.game_date === "string" && item.game_date
        ? item.game_date.slice(0, 10)
        : getLocalTodayDateInput(),
    );
    setSlotsCount(
      item.slots_count !== undefined ? String(item.slots_count) : "18",
    );
    setPrice(
      item.price !== undefined && item.price !== null ? String(item.price) : "",
    );
    setStartTime(formatAnnouncementTime(item.start_time) || "19:00");
    setEndTime(formatAnnouncementTime(item.end_time) || "22:00");
    setOrganizer(item.organizer || "");
    setPaymentDetails(item.payment_details || "");

    const hasSchedule =
      item.publish_mode === "scheduled" ||
      item.status === "scheduled" ||
      Boolean(item.publish_at);
    setPublishModeState(hasSchedule ? "scheduled" : "now");
    setPublishAt(item.publish_at ? toLocalDateTimeInput(item.publish_at) : "");

    const rawReminders = Array.isArray(raw.payment_reminders)
      ? raw.payment_reminders
      : Array.isArray(raw.reminders)
        ? raw.reminders
        : [];
    setReminders(
      rawReminders
        .map((r, idx) => {
          if (typeof r === "string") {
            return {
              id: `edit-rem-${idx}-${Date.now()}`,
              remindAt: toLocalDateTimeInput(r),
            };
          }
          if (!r || typeof r !== "object") return null;
          const rec = r as Record<string, unknown>;
          const atRaw = String(rec.remind_at ?? rec.remindAt ?? rec.at ?? "");
          return {
            id: `edit-rem-${idx}-${Date.now()}`,
            remindAt: atRaw ? toLocalDateTimeInput(atRaw) : "",
          };
        })
        .filter((x): x is PaymentReminderItem => x !== null && Boolean(x.remindAt)),
    );
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);

    if (!authToken.trim()) {
      setError("Отсутствует токен авторизации для сохранения анонса.");
      return;
    }

    const resolvedChatId = Number(chatId || defaultChatId || 0);
    if (!Number.isSafeInteger(resolvedChatId) || !resolvedChatId) {
      setError("У чата сообщества не задан корректный target_chat_id.");
      return;
    }

    if (!gameDate) {
      setError("Выберите дату игры.");
      return;
    }

    if (startTime && endTime && endTime <= startTime) {
      setError("Время окончания должно быть позже времени начала.");
      return;
    }

    if (publishMode === "scheduled") {
      if (!publishAt) {
        setError(
          "Укажите день и время публикации для запланированного анонса.",
        );
        return;
      }
      if (Number.isNaN(new Date(publishAt).getTime())) {
        setError("Указана некорректная дата публикации для анонса.");
        return;
      }
    }

    const parsedSlots = Number(slotsCount);
    if (!Number.isInteger(parsedSlots) || parsedSlots <= 0) {
      setError("Укажите корректный целочисленный лимит игроков.");
      return;
    }

    const normalizedPaymentReminders: { remind_at: string }[] = [];
    for (const r of reminders) {
      if (!r.remindAt) continue;
      const parsedDate = new Date(r.remindAt);
      if (Number.isNaN(parsedDate.getTime())) {
        setError("Одно из напоминаний об оплате содержит некорректную дату.");
        return;
      }
      normalizedPaymentReminders.push({ remind_at: parsedDate.toISOString() });
    }

    setBusy(true);
    try {
      const isScheduled = publishMode === "scheduled";
      const isoPublishAt =
        isScheduled && publishAt ? new Date(publishAt).toISOString() : null;
      const apiPublishMode: AnnouncementPublishMode = isScheduled
        ? "scheduled"
        : "immediate";
      const activePresetId = selectedPresetId || defaultPreset?.id || null;
      const cleanDescription = description.trim();
      const wasEditing = Boolean(editing);

      if (editing) {
        const updatePayload: AnnouncementUpdateRequest = {
          description: cleanDescription || null,
          body: cleanDescription || null,
          target_chat_id: resolvedChatId,
          publish_mode: apiPublishMode,
          publish_at: isoPublishAt,
          venue_id: venueId || null,
          game_date: gameDate,
          start_time: startTime || null,
          end_time: endTime || null,
          slots_count: parsedSlots,
          price: price.trim() || null,
          organizer: organizer.trim() || null,
          payment_details: paymentDetails.trim() || null,
          payment_reminders: normalizedPaymentReminders,
        };
        await updateAnnouncement(
          editing.id,
          updatePayload,
          authToken,
          effectiveBaseUrl,
        );
      } else {
        const createPayload: AnnouncementCreateRequest = {
          community_id: communityId,
          preset_id: activePresetId,
          venue_id: venueId || null,
          description: cleanDescription || null,
          body: cleanDescription || null,
          game_date: gameDate,
          start_time: startTime || null,
          end_time: endTime || null,
          slots_count: parsedSlots,
          price: price.trim() || null,
          organizer: organizer.trim() || null,
          payment_details: paymentDetails.trim() || null,
          publish_mode: apiPublishMode,
          publish_at: isoPublishAt,
          target_chat_id: resolvedChatId,
          payment_reminders: normalizedPaymentReminders,
        };
        await createAnnouncement(createPayload, authToken, effectiveBaseUrl);
      }

      try {
        await onSaved(wasEditing, isScheduled);
      } catch {
        // Сохранение уже прошло; не маскируем его ошибкой рефетча
      }
      reset(true);
      setNotice(
        wasEditing
          ? "Анонс обновлён."
          : isScheduled
            ? "Анонс запланирован."
            : "Анонс создан.",
      );
    } catch (cause) {
      setError(getErrorMessage(cause, "Не удалось сохранить анонс."));
    } finally {
      setBusy(false);
    }
  };

  return {
    defaultPreset,
    selectedPresetId,
    venueId,
    setVenueId,
    description,
    setDescription,
    gameDate,
    setGameDate,
    slotsCount,
    setSlotsCount,
    price,
    setPrice,
    startTime,
    setStartTime,
    endTime,
    setEndTime,
    organizer,
    setOrganizer,
    paymentDetails,
    setPaymentDetails,
    publishMode,
    setPublishMode,
    publishAt,
    setPublishAt,
    reminders,
    reminderAt,
    setReminderAt,
    editing,
    editingId: editing?.id ?? null,
    busy,
    error,
    notice,
    selectPreset,
    addReminder,
    removeReminder,
    reset,
    beginEdit,
    submit,
  };
}
