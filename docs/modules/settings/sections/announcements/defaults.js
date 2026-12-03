import { apiRequest } from "../../../../shared/api/client.js";
import { settingsGateway } from "../../gateway.js";
import { store } from "../../../../app/store.js";
import {
  resolveChatId,
  toNonNegativeNumber,
  toPositiveInt,
  resolveDateValue,
  normalizeTimeValue,
  normalizeReminders,
  normalizeVenuesList,
  pickFirst,
} from "./helpers.js";
import { mapAnnouncementItems } from "./list.js";

export async function fetchGroupSettings(chatId) {
  if (typeof settingsGateway?.getGroupSettings === "function") {
    return settingsGateway.getGroupSettings(chatId);
  }
  if (typeof apiRequest !== "function") return null;
  return apiRequest(`/api/groups/${encodeURIComponent(String(chatId))}/settings`, {
    method: "GET",
  });
}

export async function fetchGroupVenues(chatId) {
  if (typeof settingsGateway?.listVenues === "function") {
    return settingsGateway.listVenues(chatId);
  }
  if (typeof apiRequest !== "function") return [];
  return apiRequest(`/api/groups/venues?chat_id=${encodeURIComponent(String(chatId))}`, {
    method: "GET",
  });
}

export function applyGroupDefaultsToTarget(target, rawSettings = {}, overwriteExisting = false) {
  if (!target || !rawSettings || typeof rawSettings !== "object") return;
  const settingsObj =
    rawSettings.settings &&
    typeof rawSettings.settings === "object" &&
    !Array.isArray(rawSettings.settings)
      ? { ...rawSettings, ...rawSettings.settings }
      : rawSettings;

  const dateVal = resolveDateValue(
    pickFirst(
      [settingsObj],
      ["date", "game_date", "default_date", "day", "default_day", "weekday", "game_day"],
      ""
    )
  );
  const startVal = pickFirst(
    [settingsObj],
    ["start_time", "startTime", "default_start_time", "time_start"],
    ""
  );
  const endVal = pickFirst(
    [settingsObj],
    ["end_time", "endTime", "default_end_time", "time_end"],
    ""
  );
  const venueVal = pickFirst(
    [settingsObj],
    ["venue_id", "venueId", "default_venue_id", "venue", "venue_name"],
    ""
  );
  const priceVal = pickFirst(
    [settingsObj],
    ["base_price", "basePrice", "entry_fee", "price", "default_price", "cost"],
    null
  );
  const spotsVal = pickFirst(
    [settingsObj],
    [
      "spots_count",
      "spotsCount",
      "player_limit",
      "spotsLimit",
      "max_players",
      "default_spots",
    ],
    null
  );
  const orgVal = pickFirst(
    [settingsObj],
    [
      "organizer",
      "organizer_name",
      "organizerName",
      "default_organizer",
      "organizer_title",
    ],
    ""
  );
  const reqVal = pickFirst(
    [settingsObj],
    [
      "requisites",
      "payment_details",
      "organizerRequisites",
      "default_requisites",
      "card_details",
    ],
    ""
  );

  if ((overwriteExisting || !target.date) && dateVal) {
    target.date = dateVal;
  }
  if ((overwriteExisting || !target.startTime) && startVal) {
    target.startTime = normalizeTimeValue(startVal);
  }
  if ((overwriteExisting || !target.endTime) && endVal) {
    target.endTime = normalizeTimeValue(endVal);
  }
  if ((overwriteExisting || !target.venueId) && venueVal !== "" && venueVal !== null) {
    target.venueId = String(venueVal);
  }
  if (
    (overwriteExisting || target.price === 0 || target.price === "" || target.price == null) &&
    priceVal !== null &&
    priceVal !== ""
  ) {
    target.price = toNonNegativeNumber(priceVal, 0);
  }
  if (
    (overwriteExisting ||
      target.spotsLimit === 18 ||
      target.spotsLimit === "" ||
      target.spotsLimit == null) &&
    spotsVal !== null &&
    spotsVal !== ""
  ) {
    target.spotsLimit = toPositiveInt(spotsVal, 18);
  }
  if ((overwriteExisting || !target.organizerName) && orgVal) {
    target.organizerName = String(orgVal);
  }
  if ((overwriteExisting || !target.organizerRequisites) && reqVal) {
    target.organizerRequisites = String(reqVal);
  }

  if (overwriteExisting && Array.isArray(settingsObj.payment_reminders)) {
    target.reminders = normalizeReminders(settingsObj.payment_reminders);
  }

  target._syncSelectedVenue?.();
}

export async function loadGroupDefaultsForTarget(target, explicitChatId = undefined, overwriteExisting = false) {
  const chatId =
    explicitChatId !== undefined
      ? resolveChatId(explicitChatId)
      : resolveChatId(target._activeChatId);
  if (chatId === null) return;

  try {
    const res = await fetchGroupSettings(chatId);
    if (!target._isMounted?.()) return;
    const rawSettings =
      res?.settings && typeof res.settings === "object"
        ? res.settings
        : res && typeof res === "object"
          ? res
          : null;
    if (rawSettings) {
      target.applyGroupDefaults(rawSettings, overwriteExisting);
    }
  } catch (err) {
    if (!target._isMounted?.()) return;
    console.warn("Failed to load group settings for announcement:", err);
  }
}

export async function loadVenuesForTarget(target, explicitChatId = undefined) {
  const chatId =
    explicitChatId !== undefined
      ? resolveChatId(explicitChatId)
      : resolveChatId(target._activeChatId);
  target._activeChatId = chatId;

  if (chatId === null) {
    target.venues = normalizeVenuesList(store.getState()?.venues, chatId);
    target._syncSelectedVenue?.();
    return;
  }

  try {
    const res = await fetchGroupVenues(chatId);
    if (!target._isMounted?.()) return;
    const list = Array.isArray(res)
      ? res
      : Array.isArray(res?.venues)
        ? res.venues
        : [];
    target.venues = normalizeVenuesList(list, chatId);
    target.announcementsList = mapAnnouncementItems(store.getState() || {}, target.venues);
    target._syncSelectedVenue?.();
  } catch (err) {
    if (!target._isMounted?.()) return;
    console.warn("Failed to load venues for announcement:", err);
  }
}