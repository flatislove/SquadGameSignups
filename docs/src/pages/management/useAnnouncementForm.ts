import { useEffect, useMemo, useRef, useState } from "react";
import {
  createAnnouncement,
  updateAnnouncement,
  type AnnouncementCreateRequest,
  type AnnouncementResponse,
  type AnnouncementUpdateRequest,
} from "../../features/announcements/announcements.api";
import {
  formatAnnouncementTime,
  resolveWeekdayFromDateInput,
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
    [presets]
  );

  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [venueId, setVenueId] = useState("");
  const [chatId, setChatId] = useState(String(defaultChatId || ""));
  const [description, setDescription] = useState("");

  const [slotsCount, setSlotsCount] = useState("18");
  const [price, setPrice] = useState("200");
  const [startTime, setStartTime] = useState("19:00");
  const [endTime, setEndTime] = useState("22:00");
  const [organizer, setOrganizer] = useState("");
  const [paymentDetails, setPaymentDetails] = useState("");

  const [publishAt, setPublishAt] = useState("");
  const [openSignup, setOpenSignup] = useState(true);
  const [reminders, setReminders] = useState<PaymentReminderItem[]>([]);
  const [reminderAt, setReminderAt] = useState("");

  const [editing, setEditing] = useState<AnnouncementResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const appliedDefaultCommunityRef = useRef<string | null>(null);

  const computedWeekday = useMemo(() => {
    const sourceDate = publishAt || reminders[0]?.remindAt || "";
    return resolveWeekdayFromDateInput(sourceDate);
  }, [publishAt, reminders]);

  const applyPresetToForm = (preset: CommunityPresetItem) => {
    setSelectedPresetId(preset.id);
    if (preset.venueId) {
      setVenueId(preset.venueId);
    }
    if (preset.targetChatId) {
      setChatId(String(preset.targetChatId));
    } else if (defaultChatId) {
      setChatId(String(defaultChatId));
    }
    if (typeof preset.description === "string") {
      setDescription(preset.description);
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
    if (typeof preset.openSignup === "boolean") {
      setOpenSignup(preset.openSignup);
    }
    if (typeof preset.publishAt === "string") {
      setPublishAt(preset.publishAt);
    }
    if (preset.paymentReminders) {
      setReminders(
        preset.paymentReminders.map((at, idx) => ({
          id: `preset-rem-${idx}-${Date.now()}`,
          remindAt: at,
        }))
      );
    }
  };

  useEffect(() => {
    appliedDefaultCommunityRef.current = null;
    setSelectedPresetId("");
  }, [communityId]);

  useEffect(() => {
    if (defaultChatId) {
      setChatId(String(defaultChatId));
    }
  }, [defaultChatId]);

  useEffect(() => {
    if (editing) return;
    if (!defaultPreset) return;
    if (appliedDefaultCommunityRef.current === communityId) return;

    appliedDefaultCommunityRef.current = communityId;
    applyPresetToForm(defaultPreset);
  }, [communityId, defaultPreset, editing]);

  const selectPreset = (presetId: string) => {
    const chosen = presets.find((p) => p.id === presetId);
    if (chosen) {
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

  const reset = () => {
    setEditing(null);
    setReminderAt("");
    if (defaultPreset) {
      applyPresetToForm(defaultPreset);
    } else {
      setDescription("");
      setVenueId("");
      setSlotsCount("18");
      setPrice("200");
      setStartTime("19:00");
      setEndTime("22:00");
      setOrganizer("");
      setPaymentDetails("");
      setPublishAt("");
      setOpenSignup(true);
      setReminders([]);
    }
  };

  const beginEdit = (item: AnnouncementResponse) => {
    const raw = item as AnnouncementResponse & Record<string, unknown>;
    setEditing(item);
    setVenueId(item.venue_id || "");
    setChatId(String(item.target_chat_id || defaultChatId || ""));
    setDescription(typeof raw.description === "string" ? raw.description : "");
    setSlotsCount(item.slots_count !== undefined ? String(item.slots_count) : "18");
    setPrice(item.price !== undefined && item.price !== null ? String(item.price) : "");
    setStartTime(formatAnnouncementTime(item.start_time) || "19:00");
    setEndTime(formatAnnouncementTime(item.end_time) || "22:00");
    setOrganizer(item.organizer || "");
    setPaymentDetails(item.payment_details || "");
    setPublishAt(item.publish_at ? item.publish_at.slice(0, 16) : "");

    const rawReminders = Array.isArray(raw.payment_reminders)
      ? raw.payment_reminders
      : Array.isArray(raw.reminders)
        ? raw.reminders
        : [];
    setReminders(
      rawReminders
        .map((r, idx) => {
          if (typeof r === "string") {
            return { id: `edit-rem-${idx}-${Date.now()}`, remindAt: r.slice(0, 16) };
          }
          if (!r || typeof r !== "object") return null;
          const rec = r as Record<string, unknown>;
          const atRaw = String(rec.remind_at ?? rec.remindAt ?? rec.at ?? "");
          return {
            id: `edit-rem-${idx}-${Date.now()}`,
            remindAt: atRaw ? atRaw.slice(0, 16) : "",
          };
        })
        .filter((x): x is PaymentReminderItem => x !== null && Boolean(x.remindAt))
    );
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const resolvedChatId = Number(chatId || defaultChatId || 0);
    if (!Number.isSafeInteger(resolvedChatId) || !resolvedChatId) {
      setError("У чата сообщества не задан корректный target_chat_id.");
      return;
    }

    const parsedSlots = Number(slotsCount);
    if (!Number.isFinite(parsedSlots) || parsedSlots <= 0) {
      setError("Укажите корректный лимит игроков.");
      return;
    }

    setBusy(true);
    try {
      const isoPublishAt = publishAt ? new Date(publishAt).toISOString() : null;
      const publishMode = isoPublishAt ? "scheduled" : "immediate";
      const activePresetId = selectedPresetId || defaultPreset?.id || null;
      const cleanDescription = description.trim();
      const normalizedPaymentReminders = reminders
        .filter((r) => Boolean(r.remindAt))
        .map((r) => ({
          remind_at: new Date(r.remindAt).toISOString(),
        }));

      if (editing) {
        const updatePayload = {
          description: cleanDescription || null,
          target_chat_id: resolvedChatId,
          publish_mode: publishMode,
          publish_at: isoPublishAt,
          venue_id: venueId || null,
          start_time: startTime || null,
          end_time: endTime || null,
          slots_count: parsedSlots,
          price: price.trim() || null,
          organizer: organizer.trim() || null,
          payment_details: paymentDetails.trim() || null,
          weekday: computedWeekday,
          payment_reminders: normalizedPaymentReminders,
        } as unknown as AnnouncementUpdateRequest;
        await updateAnnouncement(editing.id, updatePayload, authToken, effectiveBaseUrl);
      } else {
        const createPayload = {
          community_id: communityId,
          preset_id: activePresetId,
          venue_id: venueId || null,
          description: cleanDescription || null,
          start_time: startTime || null,
          end_time: endTime || null,
          slots_count: parsedSlots,
          price: price.trim() || null,
          organizer: organizer.trim() || null,
          payment_details: paymentDetails.trim() || null,
          weekday: computedWeekday,
          open_signup: openSignup,
          publish_mode: publishMode,
          publish_at: isoPublishAt,
          target_chat_id: resolvedChatId,
          payment_reminders: normalizedPaymentReminders,
        } as unknown as AnnouncementCreateRequest;
        await createAnnouncement(createPayload, authToken, effectiveBaseUrl);
      }

      const wasEditing = Boolean(editing);
      await onSaved(wasEditing, Boolean(isoPublishAt));
      reset();
      setNotice(
        wasEditing
          ? "Анонс обновлён."
          : isoPublishAt
            ? "Анонс запланирован."
            : "Анонс создан."
      );
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Не удалось сохранить анонс."
      );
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
    slotsCount,
    setSlotsCount,
    price,
    setPrice,
    startTime,
    setStartTime,
    endTime,
    setEndTime,
    computedWeekday,
    organizer,
    setOrganizer,
    paymentDetails,
    setPaymentDetails,
    publishAt,
    setPublishAt,
    openSignup,
    setOpenSignup,
    reminders,
    reminderAt,
    setReminderAt,
    editing,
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
