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
  publishAt?: string;
  venueId?: string;
  gameDayWeekday?: number | null;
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
  const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue.trim());
  const parsed = isoDateMatch
    ? new Date(
        Number(isoDateMatch[1]),
        Number(isoDateMatch[2]) - 1,
        Number(isoDateMatch[3])
      )
    : new Date(dateValue);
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
    item.target_chat_id ??
    item.chat_id ??
    settings.target_chat_id ??
    settings.targetChatId ??
    settings.chat_id ??
    settings.chatId ??
    null;
  const parsedChat =
    typeof rawChat === "number"
      ? rawChat
      : typeof rawChat === "string" && rawChat.trim()
        ? Number(rawChat.trim())
        : null;

  const rawPublishAt = String(
    item.publish_at ?? settings.publish_at ?? settings.publishAt ?? ""
  ).trim();

  const weekdayRaw =
    item.game_day_weekday ??
    settings.game_day_weekday ??
    settings.gameDayWeekday ??
    null;
  const parsedWeekday =
    typeof weekdayRaw === "number" &&
    Number.isInteger(weekdayRaw) &&
    weekdayRaw >= 0 &&
    weekdayRaw <= 6
      ? weekdayRaw
      : typeof weekdayRaw === "string" && weekdayRaw.trim() !== ""
        ? (() => {
            const n = Number(weekdayRaw.trim());
            return Number.isInteger(n) && n >= 0 && n <= 6 ? n : null;
          })()
        : null;

  const slotsRaw =
    item.default_player_limit ??
    settings.default_player_limit ??
    settings.slots_count ??
    settings.slotsCount ??
    settings.limit ??
    null;
  const parsedSlots =
    typeof slotsRaw === "number"
      ? slotsRaw
      : typeof slotsRaw === "string" && slotsRaw.trim()
        ? Number(slotsRaw.trim())
        : undefined;

  const priceRaw =
    item.default_entry_fee ??
    settings.default_entry_fee ??
    settings.price ??
    settings.fee ??
    null;
  const trimmedPrice =
    priceRaw !== null && priceRaw !== undefined ? String(priceRaw).trim() : "";

  const startRaw =
    item.default_start_time ??
    settings.default_start_time ??
    settings.start_time ??
    settings.startTime ??
    settings.start ??
    "";
  const endRaw =
    item.default_end_time ??
    settings.default_end_time ??
    settings.end_time ??
    settings.endTime ??
    settings.end ??
    "";
  const organizerRaw =
    item.organizer_name ?? settings.organizer_name ?? settings.organizer ?? "";
  const paymentRaw =
    item.payment_details ??
    settings.payment_details ??
    settings.paymentDetails ??
    settings.payment ??
    "";
  const venueRaw =
    item.default_venue_id ??
    settings.default_venue_id ??
    settings.venue_id ??
    settings.venueId ??
    "";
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

  const cleanVenue = typeof venueRaw === "string" ? venueRaw.trim() : "";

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
      parsedChat !== null &&
      Number.isFinite(parsedChat) &&
      Number.isSafeInteger(parsedChat) &&
      parsedChat !== 0
        ? parsedChat
        : null,
    publishAt: rawPublishAt ? rawPublishAt.slice(0, 16) : undefined,
    venueId: cleanVenue || undefined,
    gameDayWeekday: parsedWeekday,
    slotsCount:
      parsedSlots !== undefined && Number.isFinite(parsedSlots) && parsedSlots > 0
        ? parsedSlots
        : undefined,
    price: trimmedPrice || undefined,
    startTime:
      typeof startRaw === "string" ? formatAnnouncementTime(startRaw) : undefined,
    endTime:
      typeof endRaw === "string" ? formatAnnouncementTime(endRaw) : undefined,
    organizer: typeof organizerRaw === "string" ? organizerRaw : undefined,
    paymentDetails: typeof paymentRaw === "string" ? paymentRaw : undefined,
    paymentReminders,
  };
}

function parsePresetsPayload(json: unknown): CommunityPresetItem[] {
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

  if (root && typeof root === "object" && Object.keys(root).length > 0) {
    const single = parsePresetItem(root, 0);
    return single ? [single] : [];
  }

  return [];
}

function buildPresetsEndpoint(
  baseUrl: string,
  communityId: string,
  suffix: string
): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, "");
  const encodedId = encodeURIComponent(communityId.trim());
  const path = `/communities/${encodedId}${suffix}`;
  const hasApiInBase = /\/api$/i.test(cleanBase);
  const normalizedPath = hasApiInBase ? path : `/api${path}`;
  return cleanBase ? `${cleanBase}${normalizedPath}` : normalizedPath;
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

  const listRes = await fetch(
    buildPresetsEndpoint(baseUrl, communityId, "/presets"),
    { headers }
  );
  if (listRes.ok) {
    return parsePresetsPayload(await listRes.json());
  }
  if (listRes.status !== 404 && listRes.status !== 405) {
    throw new Error(`Не удалось загрузить пресеты (${listRes.status})`);
  }

  const res = await fetch(
    buildPresetsEndpoint(baseUrl, communityId, "/presets/default"),
    { headers }
  );
  if (res.status === 404) {
    return [];
  }
  if (!res.ok) {
    throw new Error(`Не удалось загрузить пресеты (${res.status})`);
  }

  return parsePresetsPayload(await res.json());
}
