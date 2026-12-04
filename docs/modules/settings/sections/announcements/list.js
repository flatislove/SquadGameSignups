import {
  toNonNegativeNumber,
  toPositiveInt,
  resolveDateValue,
  normalizeTimeValue,
  normalizeReminders,
  pickFirst,
} from "./helpers.js";

export const STATUS_LABELS = {
  published: "Опубликован",
  open: "Опубликован",
  scheduled: "Запланирован",
  draft: "Черновик",
  closed: "Закрыт",
};

export function normalizeAnnouncementStatus(rawStatus, publishAt = null) {
  const s = String(rawStatus || "").trim().toLowerCase();
  if (s === "closed" || s === "finished" || s === "archived") return "closed";
  if (s === "scheduled") return "scheduled";
  if (s === "draft") return "draft";
  if (s === "published" || s === "open" || s === "active") return "published";
  if (publishAt) return "scheduled";
  return "published";
}

export function formatDateIso(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function mapAnnouncementItems(state = {}, venues = []) {
  const safeState = state && typeof state === "object" ? state : {};
  const rawItems = [];

  if (Array.isArray(safeState.announcementsList)) {
    rawItems.push(...safeState.announcementsList);
  } else if (Array.isArray(safeState.announcements?.items)) {
    rawItems.push(...safeState.announcements.items);
  } else if (Array.isArray(safeState.announcements)) {
    rawItems.push(...safeState.announcements);
  }

  if (Array.isArray(safeState.games)) {
    rawItems.push(...safeState.games);
  }

  const venueMap = new Map(
    (Array.isArray(venues) ? venues : []).map((v) => [String(v.id), v.name])
  );

  const seen = new Set();
  const result = [];

  for (let i = 0; i < rawItems.length; i += 1) {
    const rawEntry = rawItems[i];
    if (!rawEntry || typeof rawEntry !== "object") continue;

    const item =
      rawEntry.game && typeof rawEntry.game === "object"
        ? { ...rawEntry, ...rawEntry.game }
        : rawEntry;
    const annNested =
      item.announcement && typeof item.announcement === "object" ? item.announcement : {};

    const id = String(
      item.id ??
        item.game_id ??
        item.announcement_id ??
        annNested.id ??
        `ann_${i}`
    );
    if (seen.has(id)) continue;
    seen.add(id);

    const date = resolveDateValue(
      pickFirst([item, annNested], ["date", "game_date", "day"], "")
    );
    const startTime = normalizeTimeValue(
      pickFirst([item, annNested], ["startTime", "start_time", "time_start"], "")
    );
    const endTime = normalizeTimeValue(
      pickFirst([item, annNested], ["endTime", "end_time", "time_end"], "")
    );
    const venueRaw = pickFirst(
      [item, annNested],
      ["venueId", "venue_id", "venue_name", "venue"],
      ""
    );
    const venueId =
      venueRaw && typeof venueRaw === "object"
        ? String(venueRaw.id ?? venueRaw.venue_id ?? "")
        : String(venueRaw || "");
    const venueName =
      venueMap.get(venueId) ||
      (typeof venueRaw === "object" && venueRaw?.name) ||
      (venueId && !/^\d+$/.test(venueId) ? venueId : "") ||
      "Без площадки";

    const price = toNonNegativeNumber(
      pickFirst([item, annNested], ["price", "entry_fee", "base_price", "cost"], 0),
      0
    );
    const spotsLimit = toPositiveInt(
      pickFirst([item, annNested], ["spotsLimit", "player_limit", "spots_count", "max_players"], 18),
      18
    );
    const organizerName = String(
      pickFirst([item, annNested], ["organizerName", "organizer_name", "organizer"], "") ?? ""
    );
    const organizerRequisites = String(
      pickFirst([item, annNested], ["organizerRequisites", "payment_details", "requisites"], "") ?? ""
    );

    const rawPublishAt = pickFirst(
      [annNested, item],
      ["publishAt", "publish_at", "scheduled_at"],
      ""
    );
    let publishDate = resolveDateValue(
      pickFirst([annNested, item], ["publishDate", "publish_date"], "")
    );
    let publishTime = normalizeTimeValue(
      pickFirst([annNested, item], ["publishTime", "publish_time"], "")
    );
    if (rawPublishAt && (!publishDate || !publishTime)) {
      const dt = new Date(rawPublishAt);
      if (!Number.isNaN(dt.getTime())) {
        if (!publishDate) publishDate = formatDateIso(dt);
        if (!publishTime) {
          publishTime = `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
        }
      }
    }

    const status = normalizeAnnouncementStatus(
      pickFirst([annNested, item], ["status", "announcement_status", "state"], ""),
      rawPublishAt
    );
    const publishMode =
      status === "scheduled" || publishDate || publishTime ? "scheduled" : "immediate";

    const rawReminders = Array.isArray(annNested.payment_reminders)
      ? annNested.payment_reminders
      : Array.isArray(item.reminders)
        ? item.reminders
        : Array.isArray(item.payment_reminders)
          ? item.payment_reminders
          : [];
    const reminders = normalizeReminders(rawReminders);

    const timeRange =
      startTime && endTime ? `${startTime}–${endTime}` : startTime || "";
    const title = [date || "Без даты", timeRange].filter(Boolean).join(" · ");
    const metaParts = [venueName, `${price} тг`, `до ${spotsLimit} мест`];
    if (status === "scheduled" && (publishDate || publishTime)) {
      metaParts.push(`публ.: ${[publishDate, publishTime].filter(Boolean).join(" ")}`);
    }

    result.push({
      id,
      raw: item,
      title,
      metaText: metaParts.join(" · "),
      status,
      statusLabel: STATUS_LABELS[status] || status,
      date,
      startTime,
      endTime,
      venueId,
      price,
      spotsLimit,
      organizerName,
      organizerRequisites,
      reminders,
      publishMode,
      publishDate,
      publishTime,
    });
  }

  return result;
}