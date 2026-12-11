import { useEffect, useMemo, useRef, useState } from "react";
import {
  createAnnouncement,
  updateAnnouncement,
  type AnnouncementCreateRequest,
  type AnnouncementResponse,
  type AnnouncementUpdateRequest,
} from "../../features/announcements/announcements.api";
import {
  applyGamePlaceholders,
  formatAnnouncementTime,
  type CommunityPresetItem,
  type ReminderItem,
} from "../../features/announcements/announcement-presets";
import type { GameSummaryItem } from "../../features/match-tracker/match-tracker.api";

interface UseAnnouncementFormParams {
  communityId: string;
  defaultChatId?: number | string | null;
  authToken: string;
  effectiveBaseUrl: string;
  games: GameSummaryItem[];
  presets: CommunityPresetItem[];
  onSaved: (wasEditing: boolean, isScheduled: boolean) => Promise<void>;
}

export function useAnnouncementForm({
  communityId,
  defaultChatId,
  authToken,
  effectiveBaseUrl,
  games,
  presets,
  onSaved,
}: UseAnnouncementFormParams) {
  const defaultPreset = useMemo(
    () => presets.find((p) => p.isDefault) ?? presets[0] ?? null,
    [presets]
  );

  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [gameId, setGameId] = useState("");
  const [venueId, setVenueId] = useState("");
  const [chatId, setChatId] = useState(String(defaultChatId || ""));
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  const [slotsCount, setSlotsCount] = useState("18");
  const [price, setPrice] = useState("200");
  const [startTime, setStartTime] = useState("19:00");
  const [endTime, setEndTime] = useState("22:00");
  const [weekday, setWeekday] = useState("4");
  const [organizer, setOrganizer] = useState("");
  const [paymentDetails, setPaymentDetails] = useState("");

  const [publishAt, setPublishAt] = useState("");
  const [openSignup, setOpenSignup] = useState(true);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [reminderAt, setReminderAt] = useState("");
  const [reminderText, setReminderText] = useState("");

  const [editing, setEditing] = useState<AnnouncementResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const appliedDefaultCommunityRef = useRef<string | null>(null);
  const selectedGame = useMemo(
    () => games.find((game) => game.id === gameId),
    [games, gameId]
  );

  const applyPresetToForm = (
    preset: CommunityPresetItem,
    targetGame?: GameSummaryItem
  ) => {
    setSelectedPresetId(preset.id);
    if (preset.gameId && games.some((g) => g.id === preset.gameId)) {
      setGameId(preset.gameId);
    }
    if (preset.venueId) {
      setVenueId(preset.venueId);
    }
    if (preset.targetChatId) {
      setChatId(String(preset.targetChatId));
    } else if (defaultChatId) {
      setChatId(String(defaultChatId));
    }
    if (typeof preset.title === "string") {
      setTitle(applyGamePlaceholders(preset.title, targetGame));
    }
    if (typeof preset.body === "string") {
      setBody(applyGamePlaceholders(preset.body, targetGame));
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
    if (preset.weekday !== undefined) {
      setWeekday(preset.weekday);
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
    if (preset.reminders) {
      setReminders(
        preset.reminders.map((r, idx) => ({
          id: `preset-rem-${idx}-${Date.now()}`,
          remindAt: r.remindAt,
          text: applyGamePlaceholders(r.text, targetGame),
        }))
      );
    }
  };

  useEffect(() => {
    appliedDefaultCommunityRef.current = null;
    setSelectedPresetId("");
  }, [communityId]);

  useEffect(() => {
    if (!gameId && games.length) {
      const preferredId =
        defaultPreset?.gameId && games.some((g) => g.id === defaultPreset.gameId)
          ? defaultPreset.gameId
          : games[0].id;
      setGameId(preferredId);
    }
  }, [defaultPreset, gameId, games]);

  useEffect(() => {
    if (defaultChatId && !chatId) {
      setChatId(String(defaultChatId));
    }
  }, [chatId, defaultChatId]);

  useEffect(() => {
    if (editing) return;
    if (!defaultPreset) return;
    if (appliedDefaultCommunityRef.current === communityId) return;

    appliedDefaultCommunityRef.current = communityId;
    const initialGame =
      (defaultPreset.gameId && games.find((g) => g.id === defaultPreset.gameId)) ||
      games.find((g) => g.id === gameId) ||
      games[0];
    applyPresetToForm(defaultPreset, initialGame);
  }, [communityId, defaultPreset, editing, gameId, games]);

  const selectGame = (nextId: string) => {
    setGameId(nextId);
    const nextGame = games.find((g) => g.id === nextId);
    const activePreset =
      presets.find((p) => p.id === selectedPresetId) ?? defaultPreset;
    if (activePreset?.title) {
      setTitle(applyGamePlaceholders(activePreset.title, nextGame));
    } else if (!title.trim() && nextGame?.title) {
      setTitle(nextGame.title);
    }
    if (activePreset?.body) {
      setBody(applyGamePlaceholders(activePreset.body, nextGame));
    }
  };

  const selectPreset = (presetId: string) => {
    const chosen = presets.find((p) => p.id === presetId);
    if (chosen) {
      applyPresetToForm(chosen, selectedGame);
    }
  };

  const addReminder = () => {
    const trimmedText = reminderText.trim();
    if (!reminderAt && !trimmedText) return;
    setReminders((prev) => [
      ...prev,
      {
        id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        remindAt: reminderAt,
        text: trimmedText || "Напоминание об игре",
      },
    ]);
    setReminderAt("");
    setReminderText("");
  };

  const removeReminder = (id: string) => {
    setReminders((prev) => prev.filter((item) => item.id !== id));
  };

  const reset = () => {
    setEditing(null);
    setReminderAt("");
    setReminderText("");
    if (defaultPreset) {
      applyPresetToForm(defaultPreset, selectedGame ?? games[0]);
    } else {
      setTitle("");
      setBody("");
      setVenueId("");
      setSlotsCount("18");
      setPrice("200");
      setStartTime("19:00");
      setEndTime("22:00");
      setWeekday("4");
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
    setGameId(item.game_id || "");
    setVenueId(item.venue_id || "");
    setChatId(String(item.target_chat_id || defaultChatId || ""));
    setTitle(item.title || "");
    setBody(item.body || "");
    setSlotsCount(item.slots_count !== undefined ? String(item.slots_count) : "18");
    setPrice(item.price !== undefined && item.price !== null ? String(item.price) : "");
    setStartTime(formatAnnouncementTime(item.start_time) || "19:00");
    setEndTime(formatAnnouncementTime(item.end_time) || "22:00");
    setWeekday(
      raw.weekday !== undefined && raw.weekday !== null ? String(raw.weekday) : ""
    );
    setOrganizer(item.organizer || "");
    setPaymentDetails(item.payment_details || "");
    setPublishAt(item.publish_at ? item.publish_at.slice(0, 16) : "");

    const rawReminders = Array.isArray(raw.reminders) ? raw.reminders : [];
    setReminders(
      rawReminders
        .map((r, idx) => {
          if (!r || typeof r !== "object") return null;
          const rec = r as Record<string, unknown>;
          const atRaw = String(rec.remind_at ?? rec.remindAt ?? "");
          return {
            id: `edit-rem-${idx}-${Date.now()}`,
            remindAt: atRaw ? atRaw.slice(0, 16) : "",
            text: String(rec.text ?? rec.message ?? ""),
          };
        })
        .filter((x): x is ReminderItem => x !== null)
    );
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const parsedChat = Number(chatId);
    if (!Number.isSafeInteger(parsedChat) || !parsedChat) {
      setError("Укажите корректный target_chat_id.");
      return;
    }

    const parsedSlots = Number(slotsCount);
    if (!Number.isFinite(parsedSlots) || parsedSlots <= 0) {
      setError("Укажите корректный лимит игроков.");
      return;
    }

    const parsedWeekday = weekday.trim() === "" ? null : Number(weekday.trim());
    if (
      parsedWeekday !== null &&
      (!Number.isInteger(parsedWeekday) || parsedWeekday < 0 || parsedWeekday > 6)
    ) {
      setError("День недели должен быть в диапазоне 0–6 или пустым.");
      return;
    }

    setBusy(true);
    try {
      const isoPublishAt = publishAt ? new Date(publishAt).toISOString() : null;
      const publishMode = isoPublishAt ? "scheduled" : "immediate";
      const resolvedTitle = title.trim() || selectedGame?.title || "Анонс игры";
      const activePresetId = selectedPresetId || defaultPreset?.id || null;
      const normalizedReminders = reminders.map((r) => ({
        remind_at: r.remindAt ? new Date(r.remindAt).toISOString() : null,
        text: r.text,
      }));

      if (editing) {
        const updatePayload: AnnouncementUpdateRequest & Record<string, unknown> = {
          title: resolvedTitle,
          body,
          target_chat_id: parsedChat,
          publish_mode: publishMode,
          publish_at: isoPublishAt,
          venue_id: venueId || null,
          start_time: startTime || null,
          end_time: endTime || null,
          slots_count: parsedSlots,
          price: price.trim() || null,
          organizer: organizer.trim() || null,
          payment_details: paymentDetails.trim() || null,
          weekday: parsedWeekday,
          reminders: normalizedReminders,
        };
        await updateAnnouncement(editing.id, updatePayload, authToken, effectiveBaseUrl);
      } else {
        const createPayload: AnnouncementCreateRequest & Record<string, unknown> = {
          community_id: communityId,
          game_id: gameId || null,
          preset_id: activePresetId,
          venue_id: venueId || null,
          title: resolvedTitle,
          body,
          start_time: startTime || null,
          end_time: endTime || null,
          slots_count: parsedSlots,
          price: price.trim() || null,
          organizer: organizer.trim() || null,
          payment_details: paymentDetails.trim() || null,
          weekday: parsedWeekday,
          open_signup: openSignup,
          publish_mode: publishMode,
          publish_at: isoPublishAt,
          target_chat_id: parsedChat,
          reminders: normalizedReminders,
        };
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
    gameId,
    venueId,
    setVenueId,
    chatId,
    setChatId,
    title,
    setTitle,
    body,
    setBody,
    slotsCount,
    setSlotsCount,
    price,
    setPrice,
    startTime,
    setStartTime,
    endTime,
    setEndTime,
    weekday,
    setWeekday,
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
    reminderText,
    setReminderText,
    editing,
    busy,
    error,
    notice,
    selectPreset,
    selectGame,
    addReminder,
    removeReminder,
    reset,
    beginEdit,
    submit,
  };
}
