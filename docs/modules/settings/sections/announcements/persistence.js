import { apiRequest } from "../../../../shared/api/client.js";
import { settingsGateway } from "../../gateway.js";
import { store } from "../../../../app/store.js";
import {
  resolveChatId,
  toNonNegativeNumber,
  toPositiveInt,
  resolveDateValue,
  normalizeTimeValue,
} from "./helpers.js";
import { mapAnnouncementItems } from "./list.js";

function isMethodNotAllowedError(err) {
  const msg = String(err?.message || "").toLowerCase();
  return msg.includes("405") || msg.includes("method not allowed");
}

async function saveGameRecord(gameId, gamePayload) {
  if (gameId) {
    if (typeof settingsGateway?.updateGame === "function") {
      return settingsGateway.updateGame(gameId, gamePayload);
    }
    const encodedId = encodeURIComponent(String(gameId));
    try {
      return await apiRequest(`/api/games/${encodedId}`, {
        method: "PATCH",
        body: gamePayload,
      });
    } catch (err) {
      if (!isMethodNotAllowedError(err)) throw err;
      return apiRequest(`/api/games/${encodedId}`, {
        method: "PUT",
        body: gamePayload,
      });
    }
  }

  if (typeof settingsGateway?.createGame === "function") {
    return settingsGateway.createGame(gamePayload);
  }
  return apiRequest("/api/games", {
    method: "POST",
    body: gamePayload,
  });
}

async function saveAnnouncementRecord(gameId, annBody, isEdit) {
  if (isEdit && typeof settingsGateway?.updateAnnouncement === "function") {
    return settingsGateway.updateAnnouncement(gameId, annBody);
  }
  if (typeof settingsGateway?.saveAnnouncement === "function") {
    return settingsGateway.saveAnnouncement(gameId, annBody);
  }

  const encodedId = encodeURIComponent(String(gameId));
  const primaryMethod = isEdit ? "PATCH" : "POST";
  const fallbackMethod = isEdit ? "POST" : "PATCH";

  try {
    return await apiRequest(`/api/games/${encodedId}/announcement`, {
      method: primaryMethod,
      body: annBody,
    });
  } catch (err) {
    if (!isMethodNotAllowedError(err)) throw err;
    return apiRequest(`/api/games/${encodedId}/announcement`, {
      method: fallbackMethod,
      body: annBody,
    });
  }
}

export async function persistAnnouncement(target, { publishNow = false } = {}) {
  if (target.submitting) return;

  target.error = "";
  target.statusMessage = "";

  const chatId = resolveChatId(target._activeChatId);
  if (chatId === null) {
    target.error = "Не выбрана группа (chat_id)";
    return;
  }

  const dateVal = resolveDateValue(target.date);
  const startVal = normalizeTimeValue(target.startTime);
  const endVal = normalizeTimeValue(target.endTime);

  if (!dateVal) {
    target.error = "Укажите дату игры";
    return;
  }
  if (!startVal || !endVal) {
    target.error = "Укажите время начала и окончания игры";
    return;
  }
  if (endVal <= startVal) {
    target.error = "Время окончания должно быть позже времени начала";
    return;
  }

  const isScheduled = !publishNow && target.publishMode === "scheduled";
  const pubDateVal = resolveDateValue(target.publishDate);
  const pubTimeVal = normalizeTimeValue(target.publishTime);

  if (isScheduled && (!pubDateVal || !pubTimeVal)) {
    target.error = "Укажите день и время публикации";
    return;
  }

  let publishAtIso = null;
  if (isScheduled) {
    const parsedLocal = new Date(`${pubDateVal}T${pubTimeVal}:00`);
    if (Number.isNaN(parsedLocal.getTime())) {
      target.error = "Некорректные день или время публикации";
      return;
    }
    publishAtIso = parsedLocal.toISOString();
  }

  const entryFee = toNonNegativeNumber(target.price, 0);
  const playerLimit = toPositiveInt(target.spotsLimit, 18);
  const organizerName = String(target.organizerName || "").trim();
  const paymentDetails = String(target.organizerRequisites || "").trim();
  const venueId = target.venueId ? String(target.venueId).trim() : null;
  const matchedVenue = Array.isArray(target.venues)
    ? target.venues.find((v) => String(v.id) === String(venueId))
    : null;

  const cleanReminders = target.reminders
    .map((r) => ({
      day: resolveDateValue(r?.day || ""),
      time: normalizeTimeValue(r?.time || ""),
    }))
    .filter((r) => r.day || r.time);

  const nextGameStatus = publishNow ? "open" : isScheduled ? "scheduled" : "draft";
  const nextAnnStatus = publishNow ? "published" : isScheduled ? "scheduled" : "draft";
  const nextPublishMode = isScheduled ? "scheduled" : "immediate";

  const gamePayload = {
    chat_id: chatId,
    venue_id: venueId,
    date: dateVal,
    start_time: startVal,
    end_time: endVal,
    entry_fee: entryFee,
    player_limit: playerLimit,
    organizer_name: organizerName,
    organizer: organizerName,
    payment_details: paymentDetails,
    requisites: paymentDetails,
    status: nextGameStatus,
    publish_at: publishAtIso,
    payment_reminders: cleanReminders,
    target_chat_ids: [chatId],
  };

  const uiPayload = {
    editingId: target.editingId || null,
    date: dateVal,
    startTime: startVal,
    endTime: endVal,
    venueId: venueId || "",
    price: entryFee,
    spotsLimit: playerLimit,
    organizerName,
    organizerRequisites: paymentDetails,
    reminders: target.reminders.map((r) => ({
      id: r.id,
      day: resolveDateValue(r.day),
      time: normalizeTimeValue(r.time),
    })),
    publishMode: nextPublishMode,
    publishDate: isScheduled ? pubDateVal : "",
    publishTime: isScheduled ? pubTimeVal : "",
  };

  target.submitting = true;
  try {
    const existingEditingId = target.editingId || null;
    const gameRes = await saveGameRecord(existingEditingId, gamePayload);

    const savedGame =
      gameRes?.game && typeof gameRes.game === "object" ? gameRes.game : gameRes;
    const gameId = savedGame?.id ?? savedGame?.game_id ?? existingEditingId ?? null;

    let savedAnnouncement = null;
    if (gameId) {
      target.editingId = String(gameId);
      uiPayload.editingId = target.editingId;

      const annBody = {
        target_chat_ids: [chatId],
        publish_mode: nextPublishMode,
        publish_at: publishAtIso,
        status: nextAnnStatus,
        payment_reminders: cleanReminders,
      };

      const annRes = await saveAnnouncementRecord(gameId, annBody, Boolean(existingEditingId));
      savedAnnouncement =
        annRes?.announcement && typeof annRes.announcement === "object"
          ? annRes.announcement
          : annRes;
    }

    target.statusMessage = publishNow
      ? "Анонс опубликован в группу"
      : isScheduled
        ? `Публикация запланирована на ${pubDateVal} ${pubTimeVal}`
        : "Анонс сохранён";
    target.formOpen = false;

    if (typeof store?.setState === "function") {
      const prevState = store.getState() || {};
      const prevGames = Array.isArray(prevState.games) ? prevState.games : [];
      const mergedRecord = {
        ...(savedGame && typeof savedGame === "object" ? savedGame : {}),
        ...gamePayload,
        ...(matchedVenue?.name ? { venue_name: matchedVenue.name } : {}),
        ...(gameId ? { id: gameId } : {}),
        status: nextAnnStatus,
        publish_mode: nextPublishMode,
        publish_at: publishAtIso,
        payment_reminders: cleanReminders,
      };

      const nextGames = gameId
        ? (() => {
            const exists = prevGames.some(
              (g) => String(g?.id ?? g?.game_id) === String(gameId)
            );
            return exists
              ? prevGames.map((g) =>
                  String(g?.id ?? g?.game_id) === String(gameId)
                    ? { ...g, ...mergedRecord }
                    : g
                )
              : [mergedRecord, ...prevGames];
          })()
        : prevGames;

      store.setState({
        ...(gameId ? { gameId } : {}),
        games: nextGames,
      });
      target.announcementsList = mapAnnouncementItems(
        { ...prevState, games: nextGames },
        target.venues
      );
    }

    window.dispatchEvent(
      new CustomEvent("settings:action", {
        detail: {
          action: isScheduled ? "schedule-announcement" : "publish-announcement",
          payload: uiPayload,
          game: savedGame,
          announcement: savedAnnouncement,
          handled: true,
        },
      })
    );
  } catch (err) {
    target.error = err?.message || "Не удалось сохранить анонс";
    console.error("Failed to save announcement:", err);
  } finally {
    target.submitting = false;
  }
}