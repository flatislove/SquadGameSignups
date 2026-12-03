import { store } from "../../../../app/store.js";

export const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

export function toValidChatId(value) {
  if (value === undefined || value === null || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) && num !== 0 ? Math.trunc(num) : null;
}

export function resolveChatId(fallbackChatId = null) {
  const fromFallback = toValidChatId(fallbackChatId);
  if (fromFallback !== null) return fromFallback;

  const alpineChatId =
    typeof window !== "undefined" ? toValidChatId(window.Alpine?.store?.("app")?.chatId) : null;
  if (alpineChatId !== null) return alpineChatId;

  const fromState = toValidChatId(store.getState()?.chatId);
  if (fromState !== null) return fromState;

  try {
    const saved = localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY);
    const fromStorage = toValidChatId(saved);
    if (fromStorage !== null) return fromStorage;
  } catch {
    // игнорируем недоступность localStorage
  }

  return null;
}

export function toNonNegativeNumber(value, fallback = 0) {
  if (value === "" || value === null || value === undefined) return fallback;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

export function toPositiveInt(value, fallback = 18) {
  if (value === "" || value === null || value === undefined) return fallback;
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : fallback;
}

export function formatDateIso(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function resolveDateValue(rawDate) {
  if (!rawDate) return "";
  if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
    return formatDateIso(rawDate);
  }
  const str = String(rawDate).trim();
  const isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];

  const dmyMatch = str.match(/^(\d{2})[./](\d{2})[./](\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  }

  const weekdayMap = {
    sun: 0,
    sunday: 0,
    вс: 0,
    воскресенье: 0,
    mon: 1,
    monday: 1,
    пн: 1,
    понедельник: 1,
    tue: 2,
    tuesday: 2,
    вт: 2,
    вторник: 2,
    wed: 3,
    wednesday: 3,
    ср: 3,
    среда: 3,
    thu: 4,
    thursday: 4,
    чт: 4,
    четверг: 4,
    fri: 5,
    friday: 5,
    пт: 5,
    пятница: 5,
    sat: 6,
    saturday: 6,
    сб: 6,
    суббота: 6,
  };

  let targetDow = null;
  if (typeof rawDate === "number" && Number.isInteger(rawDate)) {
    targetDow = ((rawDate % 7) + 7) % 7;
  } else if (/^[0-6]$/.test(str.toLowerCase())) {
    targetDow = Number(str);
  } else if (str.toLowerCase() in weekdayMap) {
    targetDow = weekdayMap[str.toLowerCase()];
  }

  if (targetDow !== null) {
    const now = new Date();
    const currentDow = now.getDay();
    const diff = (targetDow - currentDow + 7) % 7;
    const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
    return formatDateIso(candidate);
  }

  return str;
}

export function normalizeTimeValue(value) {
  if (!value) return "";
  const str = String(value).trim();
  const match = str.match(/^(\d{2}:\d{2})/);
  return match ? match[1] : str;
}

export function normalizeReminders(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((rem) => rem && typeof rem === "object")
    .map((rem, idx) => ({
      id: rem?.id ?? `rem_${Date.now()}_${idx}`,
      day: resolveDateValue(rem?.day ?? rem?.date ?? ""),
      time: normalizeTimeValue(rem?.time ?? ""),
    }))
    .filter((rem) => rem.day || rem.time);
}

export function normalizeVenuesList(list, chatId = null) {
  if (!Array.isArray(list)) return [];
  const selectedChatStr = chatId !== null && chatId !== undefined ? String(chatId) : "";
  const filtered = selectedChatStr
    ? list.filter((v) => {
        const vChat = v?.chat_id ?? v?.chatId ?? v?.group_id;
        return vChat === undefined || vChat === null || String(vChat) === selectedChatStr;
      })
    : list;

  return filtered.map((v, idx) => ({
    id: String(v?.id ?? v?.venue_id ?? idx),
    name: String(v?.name || v?.title || `Площадка #${idx + 1}`),
  }));
}

export function pickFirst(sources, keys, fallback = "") {
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    for (const key of keys) {
      if (src[key] !== undefined && src[key] !== null && src[key] !== "") {
        return src[key];
      }
    }
  }
  return fallback;
}

export function extractGroupSettingsObject(state = {}) {
  const safeState = state && typeof state === "object" ? state : {};
  const candidates = [
    safeState.group?.settings,
    safeState.group?.group_settings,
    safeState.groupConfig?.settings,
    safeState.group_config?.settings,
    safeState.settings,
    safeState.group,
    safeState.groupConfig,
  ];
  const merged = {};
  for (const cand of candidates) {
    if (cand && typeof cand === "object" && !Array.isArray(cand)) {
      Object.assign(merged, cand);
    }
  }
  if (merged.settings && typeof merged.settings === "object" && !Array.isArray(merged.settings)) {
    Object.assign(merged, merged.settings);
  }
  return merged;
}

export function normalizeAnnouncementStatus(rawStatus, publishAt = null) {
  const s = String(rawStatus || "").trim().toLowerCase();
  if (s === "closed" || s === "finished" || s === "archived") return "closed";
  if (s === "scheduled") return "scheduled";
  if (s === "draft") return "draft";
  if (s === "published" || s === "open" || s === "active") return "published";
  if (publishAt) return "scheduled";
  return "published";
}

export function buildAnnouncementInitialValues(draft, state) {
  const safeDraft = draft && typeof draft === "object" ? draft : {};
  const safeState = state && typeof state === "object" ? state : {};
  const dAnn =
    safeDraft.announcements && typeof safeDraft.announcements === "object"
      ? safeDraft.announcements
      : {};
  const sAnn =
    safeState.announcements && typeof safeState.announcements === "object"
      ? safeState.announcements
      : {};
  const gSettings = extractGroupSettingsObject(safeState);

  const rawDate = pickFirst(
    [dAnn, sAnn, gSettings],
    ["date", "game_date", "default_date", "day", "default_day", "weekday", "game_day"],
    ""
  );
  const rawVenue = pickFirst(
    [dAnn, sAnn, gSettings, safeState],
    ["venueId", "venue_id", "default_venue_id", "venue", "venue_name"],
    ""
  );

  const rawReminders = Array.isArray(dAnn.reminders)
    ? dAnn.reminders
    : Array.isArray(sAnn.reminders)
      ? sAnn.reminders
      : [];

  const rawPublishAt = pickFirst(
    [dAnn, sAnn, gSettings],
    ["publishAt", "publish_at", "scheduled_at", "publishDateTime"],
    ""
  );
  let publishDate = resolveDateValue(
    pickFirst([dAnn, sAnn, gSettings], ["publishDate", "publish_date", "publish_day"], "")
  );
  let publishTime = normalizeTimeValue(
    pickFirst([dAnn, sAnn, gSettings], ["publishTime", "publish_time"], "")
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

  const publishModeRaw = pickFirst(
    [dAnn, sAnn, gSettings],
    ["publishMode", "publish_mode"],
    publishDate || publishTime ? "scheduled" : "immediate"
  );
  const publishMode = publishModeRaw === "scheduled" ? "scheduled" : "immediate";

  return {
    editingId: dAnn.editingId ?? sAnn.editingId ?? null,
    date: resolveDateValue(rawDate),
    startTime: normalizeTimeValue(
      pickFirst(
        [dAnn, sAnn, gSettings],
        ["startTime", "start_time", "default_start_time", "time_start"],
        ""
      )
    ),
    endTime: normalizeTimeValue(
      pickFirst(
        [dAnn, sAnn, gSettings],
        ["endTime", "end_time", "default_end_time", "time_end"],
        ""
      )
    ),
    venueId:
      rawVenue !== undefined && rawVenue !== null && rawVenue !== ""
        ? String(rawVenue)
        : "",
    price: toNonNegativeNumber(
      pickFirst(
        [dAnn, sAnn, gSettings],
        ["price", "entry_fee", "basePrice", "base_price", "default_price", "cost"],
        0
      ),
      0
    ),
    spotsLimit: toPositiveInt(
      pickFirst(
        [dAnn, sAnn, gSettings],
        [
          "spotsLimit",
          "player_limit",
          "spotsCount",
          "spots_count",
          "max_players",
          "default_spots",
        ],
        18
      ),
      18
    ),
    organizerName: String(
      pickFirst(
        [dAnn, sAnn, gSettings],
        [
          "organizerName",
          "organizer_name",
          "organizer",
          "default_organizer",
          "organizer_title",
        ],
        ""
      ) ?? ""
    ),
    organizerRequisites: String(
      pickFirst(
        [dAnn, sAnn, gSettings],
        [
          "organizerRequisites",
          "payment_details",
          "requisites",
          "default_requisites",
          "card_details",
        ],
        ""
      ) ?? ""
    ),
    reminders: normalizeReminders(rawReminders),
    publishMode,
    publishDate,
    publishTime,
  };
}