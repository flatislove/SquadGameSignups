import type { GameSummaryItem } from "../match-tracker/match-tracker.api";

export interface ReminderItem {
  id: string;
  remindAt: string;
  text: string;
}

export interface CommunityPresetItem {
  id: string;
  name: string;
  isDefault: boolean;
  title?: string;
  body?: string;
  targetChatId?: number | null;
  openSignup?: boolean;
  publishAt?: string;
  gameId?: string;
  venueId?: string;
  slotsCount?: number;
  price?: string;
  startTime?: string;
  endTime?: string;
  weekday?: string;
  organizer?: string;
  paymentDetails?: string;
  reminders?: Array<{ remindAt: string; text: string }>;
}

export const formatAnnouncementTime = (value?: string | null): string =>
  (value || "").slice(0, 5);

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
  const weekdayRaw =
    settings.weekday ?? settings.day_of_week ?? settings.dayOfWeek ?? "";
  const organizerRaw = settings.organizer ?? "";
  const paymentRaw =
    settings.payment_details ?? settings.paymentDetails ?? settings.payment ?? "";
  const venueRaw = settings.venue_id ?? settings.venueId ?? "";

  const rawReminders = Array.isArray(settings.reminders)
    ? settings.reminders
    : Array.isArray(item.reminders)
      ? item.reminders
      : [];

  const reminders = rawReminders
    .map((r) => {
      if (!r || typeof r !== "object") return null;
      const rec = r as Record<string, unknown>;
      const at = String(rec.remind_at ?? rec.remindAt ?? rec.at ?? "").slice(0, 16);
      const txt = String(rec.text ?? rec.message ?? rec.title ?? "").trim();
      if (!at && !txt) return null;
      return { remindAt: at, text: txt };
    })
    .filter((x): x is { remindAt: string; text: string } => x !== null);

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
      item.is_default ?? item.isDefault ?? settings.is_default ?? settings.isDefault ?? index === 0
    ),
    title:
      typeof (settings.title ?? settings.announcement_title ?? item.title) === "string"
        ? String(settings.title ?? settings.announcement_title ?? item.title)
        : undefined,
    body:
      typeof (settings.body ?? settings.announcement_body ?? settings.text ?? item.body) === "string"
        ? String(settings.body ?? settings.announcement_body ?? settings.text ?? item.body)
        : undefined,
    targetChatId:
      parsedChat !== null && Number.isSafeInteger(parsedChat) && parsedChat !== 0
        ? parsedChat
        : null,
    openSignup: typeof rawOpenSignup === "boolean" ? rawOpenSignup : undefined,
    publishAt: rawPublishAt ? rawPublishAt.slice(0, 16) : undefined,
    gameId:
      typeof (settings.game_id ?? settings.gameId ?? item.game_id) === "string"
        ? String(settings.game_id ?? settings.gameId ?? item.game_id)
        : undefined,
    venueId: typeof venueRaw === "string" ? venueRaw : undefined,
    slotsCount:
      parsedSlots !== undefined && Number.isFinite(parsedSlots) && parsedSlots > 0
        ? parsedSlots
        : undefined,
    price: priceRaw !== null && priceRaw !== undefined ? String(priceRaw) : undefined,
    startTime: typeof startRaw === "string" ? formatAnnouncementTime(startRaw) : undefined,
    endTime: typeof endRaw === "string" ? formatAnnouncementTime(endRaw) : undefined,
    weekday:
      weekdayRaw !== null && weekdayRaw !== undefined && String(weekdayRaw) !== ""
        ? String(weekdayRaw)
        : undefined,
    organizer: typeof organizerRaw === "string" ? organizerRaw : undefined,
    paymentDetails: typeof paymentRaw === "string" ? paymentRaw : undefined,
    reminders,
  };
}

export function applyGamePlaceholders(template: string, game?: GameSummaryItem): string {
  if (!template) return "";
  if (!game) return template;
  return template
    .replace(/\{title\}/gi, game.title || "")
    .replace(/\{game_title\}/gi, game.title || "")
    .replace(/\{date\}/gi, game.game_date || "")
    .replace(/\{game_date\}/gi, game.game_date || "")
    .replace(/\{time\}/gi, formatAnnouncementTime(game.start_time))
    .replace(/\{start_time\}/gi, formatAnnouncementTime(game.start_time));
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
