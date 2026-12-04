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
  extractGroupSettingsObject,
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

export async function fetchDefaultGroupSettings() {
  if (typeof settingsGateway?.getDefaultGroupSettings === "function") {
    return settingsGateway.getDefaultGroupSettings();
  }
  if (typeof apiRequest !== "function") return null;
  return apiRequest("/api/groups/settings/defaults", { method: "GET" });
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

export async function fetchGroupAnnouncementsSource(chatId) {
  if (typeof settingsGateway?.listGames === "function") {
    return settingsGateway.listGames(chatId);
  }
  if (typeof apiRequest !== "function") return [];
  return apiRequest("/api/games", {
    method: "GET",
    query: chatId !== null && chatId !== undefined ? { chat_id: chatId } : undefined,
  });
}

function unwrapSettings(res) {
  if (!res || typeof res !== "object") return null;
  if (res.settings && typeof res.settings === "object" && !Array.isArray(res.settings)) {
    return { ...res, ...res.settings };
  }
  if (res.group?.settings && typeof res.group.settings === "object" && !Array.isArray(res.group.settings)) {
    return { ...res, ...res.group.settings };
  }
  return res;
}

export function applyGroupDefaultsToTarget(target, rawSettings = {}, overwriteExisting = false) {
  if (!target || !rawSettings || typeof rawSettings !== "object") return;
  const settingsObj = unwrapSettings(rawSettings);
  if (!settingsObj) return;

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
  if ((overwriteExisting || !target.organizerName) && orgVal !== "") {
    target.organizerName = String(orgVal);
  }
  if ((overwriteExisting || !target.organizerRequisites) && reqVal !== "") {
    target.organizerRequisites = String(reqVal);
  }

  const rawReminders = Array.isArray(settingsObj.payment_reminders)
    ? settingsObj.payment_reminders
    : Array.isArray(settingsObj.reminders)
      ? settingsObj.reminders
      : Array.isArray(settingsObj.default_reminders)
        ? settingsObj.default_reminders
        : null;

  if (overwriteExisting) {
    target.reminders = rawReminders ? normalizeReminders(rawReminders) : [];
  }

  target._syncSelectedVenue?.();
}

export async function loadGroupDefaultsForTarget(target, explicitChatId = undefined, overwriteExisting = false) {
  const chatId =
    explicitChatId !== undefined
      ? resolveChatId(explicitChatId)
      : resolveChatId(target._activeChatId);

  const localSettings = extractGroupSettingsObject(store.getState() || {});
  if (Object.keys(localSettings).length > 0) {
    target.applyGroupDefaults(localSettings, overwriteExisting);
  }

  if (chatId === null) return;

  try {
    const [globalRes, groupRes] = await Promise.allSettled([
      fetchDefaultGroupSettings(),
      fetchGroupSettings(chatId),
    ]);
    if (!target._isMounted?.()) return;

    const globalSettings =
      globalRes.status === "fulfilled" ? unwrapSettings(globalRes.value) : null;
    if (globalSettings) {
      target.applyGroupDefaults(globalSettings, false);
    }

    const groupSettings =
      groupRes.status === "fulfilled" ? unwrapSettings(groupRes.value) : null;
    if (groupSettings) {
      target.applyGroupDefaults(groupSettings, overwriteExisting);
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
    target.announcementsList = mapAnnouncementItems(store.getState() || {}, target.venues);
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
    if (!target.venueId && !target.editingId && target.venues.length > 0) {
      target.venueId = String(target.venues[0].id);
    }
    target.announcementsList = mapAnnouncementItems(store.getState() || {}, target.venues);
    target._syncSelectedVenue?.();
  } catch (err) {
    if (!target._isMounted?.()) return;
    console.warn("Failed to load venues for announcement:", err);
  }
}

export async function loadAnnouncementsForTarget(target, explicitChatId = undefined) {
  const chatId =
    explicitChatId !== undefined
      ? resolveChatId(explicitChatId)
      : resolveChatId(target._activeChatId);

  const currentState = store.getState() || {};
  target.announcementsList = mapAnnouncementItems(currentState, target.venues);

  if (chatId === null) return;

  try {
    const res = await fetchGroupAnnouncementsSource(chatId);
    if (!target._isMounted?.()) return;

    const gamesList = Array.isArray(res)
      ? res
      : Array.isArray(res?.games)
        ? res.games
        : Array.isArray(res?.items)
          ? res.items
          : [];

    if (gamesList.length > 0) {
      const latestState = store.getState() || {};
      if (typeof store?.setState === "function") {
        store.setState({ games: gamesList });
      }
      target.announcementsList = mapAnnouncementItems(
        { ...latestState, games: gamesList },
        target.venues
      );
    } else {
      target.announcementsList = mapAnnouncementItems(store.getState() || {}, target.venues);
    }
  } catch (err) {
    if (!target._isMounted?.()) return;
    console.warn("Failed to load announcements/games list:", err);
  }
}