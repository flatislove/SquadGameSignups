export interface PaymentReminderItem {
  id: string;
  remindAt: string;
}

export interface CommunityPresetItem {
  id: string;
  name: string;
  isDefault: boolean;
  description?: string;
  targetChatId?: number | null;
  openSignup?: boolean;
  publishAt?: string;
  venueId?: string;
  slotsCount?: number;
  price?: string;
  startTime?: string;
  endTime?: string;
  organizer?: string;
  paymentDetails?: string;
  paymentReminders?: string[];
}

const WEEKDAY_NAMES_RU = [
  "Понедельник",
  "Вторник",
  "Среда",
  "Четверг",
  "Пятница",
  "Суббота",
  "Воскресенье",
];

export const formatAnnouncementTime = (value?: string | null): string =>
  (value || "").slice(0, 5);

export function resolveWeekdayFromDateInput(dateValue?: string): number | null {
  if (!dateValue) return null;
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) return null;
  return (parsed.getDay() + 6) % 7;
}

export function formatWeekdayLabel(weekday: number | null): string {
  if (weekday === null || weekday < 0 || weekday > 6) return "не определено";
  return `${weekday} (${WEEKDAY_NAMES_RU[weekday]})`;
}

function unwrapJsonObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  if (obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)) {
    return obj.data as Record<string, unknown>;
  }
  return obj;
}

function parsePresetItem(raw: unknown, index: number): CommunityPresetItem | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const settings =
    item.settings && typeof item.settings === "object" && !Array.isArray(item.settings)
      ? (item.settings as Record<string, unknown>)
      : item;

  const rawChat =
    settings.target_chat_id ??
    settings.targetChatId ??
    settings.chat_id ??
    settings.chatId ??
    item.target_chat_id ??
    item.chat_id ??
    null;
  const parsedChat =
    typeof rawChat === "number"
      ? rawChat
      : typeof rawChat === "string" && rawChat.trim()
        ? Number(rawChat.trim())
        : null;

  const rawPublishAt = String(settings.publish_at ?? settings.publishAt ?? "").trim();
  const rawOpenSignup =
    settings.open_signup ?? settings.openSignup ?? item.open_signup ?? undefined;

  const slotsRaw = settings.slots_count ?? settings.slotsCount ?? settings.limit ?? null;
  const parsedSlots =
    typeof slotsRaw === "number"
      ? slotsRaw
      : typeof slotsRaw === "string" && slotsRaw.trim()
        ? Number(slotsRaw.trim())
        : undefined;

  const priceRaw = settings.price ?? settings.fee ?? null;
  const startRaw = settings.start_time ?? settings.startTime ?? settings.start ?? "";
  const endRaw = settings.end_time ?? settings.endTime ?? settings.end ?? "";
  const organizerRaw = settings.organizer ?? "";
  const paymentRaw =
    settings.payment_details ?? settings.paymentDetails ?? settings.payment ?? "";
  const venueRaw = settings.venue_id ?? settings.venueId ?? "";
  const descRaw =
    settings.description ??
    settings.announcement_description ??
    item.description ??
    undefined;

  const rawReminders = Array.isArray(settings.payment_reminders)
    ? settings.payment_reminders
    : Array.isArray(settings.reminders)
      ? settings.reminders
      : Array.isArray(item.reminders)
        ? item.reminders
        : [];

  const paymentReminders = rawReminders
    .map((r) => {
      if (typeof r === "string") {
        return r.trim().slice(0, 16);
      }
      if (!r || typeof r !== "object") return "";
      const rec = r as Record<string, unknown>;
      return String(rec.remind_at ?? rec.remindAt ?? rec.at ?? "")
        .trim()
        .slice(0, 16);
    })
    .filter((at) => Boolean(at));

  return {
    id: String(item.id ?? item.preset_id ?? `preset-${index}`),
    name: String(
      item.name ??
        item.preset_name ??
        settings.preset_name ??
        settings.name ??
        `Пресет #${index + 1}`
    ).trim(),
    isDefault: Boolean(
      item.is_default ??
        item.isDefault ??
        settings.is_default ??
        settings.isDefault ??
        index === 0
    ),
    description: typeof descRaw === "string" ? descRaw : undefined,
    targetChatId:
      parsedChat !== null && Number.isSafeInteger(parsedChat) && parsedChat !== 0
        ? parsedChat
        : null,
    openSignup: typeof rawOpenSignup === "boolean" ? rawOpenSignup : undefined,
    publishAt: rawPublishAt ? rawPublishAt.slice(0, 16) : undefined,
    venueId: typeof venueRaw === "string" ? venueRaw : undefined,
    slotsCount:
      parsedSlots !== undefined && Number.isFinite(parsedSlots) && parsedSlots > 0
        ? parsedSlots
        : undefined,
    price: priceRaw !== null && priceRaw !== undefined ? String(priceRaw) : undefined,
    startTime: typeof startRaw === "string" ? formatAnnouncementTime(startRaw) : undefined,
    endTime: typeof endRaw === "string" ? formatAnnouncementTime(endRaw) : undefined,
    organizer: typeof organizerRaw === "string" ? organizerRaw : undefined,
    paymentDetails: typeof paymentRaw === "string" ? paymentRaw : undefined,
    paymentReminders,
  };
}

export async function fetchCommunityPresets(
  baseUrl: string,
  communityId: string,
  authToken: string
): Promise<CommunityPresetItem[]> {
  const headers: Record<string, string> = {};
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const candidatePaths = [
    `/communities/${communityId}/presets`,
    `/communities/${communityId}/game-presets`,
    `/communities/${communityId}/settings`,
  ];

  for (const path of candidatePaths) {
    const res = await fetch(`${baseUrl}${path}`, { headers });
    if (res.status === 404) {
      continue;
    }
    if (!res.ok) {
      throw new Error(`Не удалось загрузить пресеты (${res.status})`);
    }

    const json = await res.json();
    const root = unwrapJsonObject(json);
    const listCandidate = Array.isArray(json)
      ? json
      : Array.isArray(root.presets)
        ? root.presets
        : Array.isArray(root.items)
          ? root.items
          : Array.isArray(root.game_presets)
            ? root.game_presets
            : [];

    if (listCandidate.length > 0) {
      return listCandidate
        .map((item, idx) => parsePresetItem(item, idx))
        .filter((p): p is CommunityPresetItem => p !== null);
    }

    if (root.settings && typeof root.settings === "object") {
      const single = parsePresetItem(root, 0);
      return single ? [single] : [];
    }
  }

  return [];
}
