import { store } from "../../app/store.js";
import { settingsGateway } from "./gateway.js";
import {
  isAuthenticated,
  canEditGame,
  canManageGroup,
} from "../../shared/lib/permissions.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

export const DEFAULT_GROUP_SETTINGS = Object.freeze({
  use_scoreboard: false,
  spots_count: 18,
  base_price: 0,
  start_time: null,
  end_time: null,
  venue_id: null,
  organizer: "",
  requisites: "",
});

function ok(data = null) {
  return { ok: true, data, error: null, fieldErrors: {} };
}

function fail(error, fieldErrors = {}) {
  return { ok: false, data: null, error, fieldErrors };
}

function toOptionalNumber(value) {
  if (value === "" || value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : NaN;
}

function toOptionalInt(value) {
  if (value === "" || value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const num = Number(value);
  return Number.isInteger(num) ? num : NaN;
}

function normalizeUsername(raw) {
  const cleaned = String(raw || "").trim().replace(/^@+/, "");
  return cleaned || null;
}

function normalizeMapUrl(rawUrl) {
  const clean = String(rawUrl || "").trim();
  if (!clean) return "";
  try {
    const parsed = new URL(clean);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? clean : "";
  } catch {
    return "";
  }
}

function getStoredChatId() {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage?.getItem(ACTIVE_GROUP_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function resolveStoreValue(key) {
  const alpineApp =
    typeof window !== "undefined" ? window.Alpine?.store?.("app") : undefined;
  if (alpineApp && alpineApp[key] !== undefined && alpineApp[key] !== null && alpineApp[key] !== "") {
    return alpineApp[key];
  }
  const stateVal = store?.getState?.()?.[key];
  if (stateVal !== undefined && stateVal !== null && stateVal !== "") {
    return stateVal;
  }
  if (key === "chatId") {
    return getStoredChatId();
  }
  return null;
}

function resolveContext(ctx = {}) {
  return {
    ...ctx,
    chatId: ctx.chatId !== undefined ? ctx.chatId : resolveStoreValue("chatId"),
    gameId: ctx.gameId !== undefined ? ctx.gameId : resolveStoreValue("gameId"),
    scoreboardId:
      ctx.scoreboardId !== undefined ? ctx.scoreboardId : resolveStoreValue("scoreboardId"),
    user: ctx.user !== undefined ? ctx.user : resolveStoreValue("user"),
  };
}

function hasValidChatId(chatId) {
  return typeof chatId === "number" && Number.isInteger(chatId) && chatId !== 0;
}

export function createSettingsService(gateway = settingsGateway) {
  const service = {
    // 1. Announcements
    async saveAnnouncement(draftAnn = {}, ctx = {}) {
      const { chatId, publish = false } = resolveContext(ctx);

      const resolvedChatId = toOptionalInt(chatId);
      if (!hasValidChatId(resolvedChatId)) {
        return fail("Не выбран чат/группа (chat_id)");
      }

      const fieldErrors = {};
      if (!draftAnn.date) fieldErrors.annDate = "Укажите дату игры";
      if (!draftAnn.startTime) fieldErrors.annStartTime = "Укажите время начала";
      if (!draftAnn.endTime) fieldErrors.annEndTime = "Укажите время окончания";
      if (
        draftAnn.startTime &&
        draftAnn.endTime &&
        String(draftAnn.endTime) <= String(draftAnn.startTime)
      ) {
        fieldErrors.annEndTime = "Время окончания должно быть позже времени начала";
      }

      const entryFee =
        draftAnn.price === "" || draftAnn.price == null ? 0 : toOptionalNumber(draftAnn.price);
      if (Number.isNaN(entryFee) || entryFee < 0) {
        fieldErrors.annPrice = "Стоимость должна быть неотрицательным числом";
      }

      const playerLimit =
        draftAnn.spotsLimit === "" || draftAnn.spotsLimit == null
          ? 18
          : toOptionalInt(draftAnn.spotsLimit);
      if (Number.isNaN(playerLimit) || playerLimit <= 0) {
        fieldErrors.annSpotsLimit = "Лимит мест должен быть больше 0";
      }

      const isScheduled = draftAnn.publishMode === "scheduled";
      let publishAtIso = null;
      if (isScheduled) {
        if (!draftAnn.publishDate || !draftAnn.publishTime) {
          fieldErrors.annPublishDate = "Укажите день и время публикации";
        } else {
          const parsed = new Date(`${draftAnn.publishDate}T${draftAnn.publishTime}:00`);
          if (Number.isNaN(parsed.getTime())) {
            fieldErrors.annPublishDate = "Некорректные день или время публикации";
          } else {
            publishAtIso = parsed.toISOString();
          }
        }
      }

      if (Object.keys(fieldErrors).length > 0) {
        return fail("Проверьте заполненные поля анонса", fieldErrors);
      }

      const reminders = Array.isArray(draftAnn.reminders)
        ? draftAnn.reminders
            .map((r) => ({
              day: String(r?.day || "").trim(),
              time: String(r?.time || "").trim(),
            }))
            .filter((r) => r.day || r.time)
        : [];

      const nextPublishMode = isScheduled ? "scheduled" : "immediate";
      const nextGameStatus = publish ? (isScheduled ? "scheduled" : "open") : "draft";
      const nextAnnStatus = publish ? (isScheduled ? "scheduled" : "published") : "draft";

      const gamePayload = {
        chat_id: resolvedChatId,
        venue_id: draftAnn.venueId || null,
        date: draftAnn.date,
        start_time: draftAnn.startTime,
        end_time: draftAnn.endTime,
        entry_fee: entryFee,
        player_limit: playerLimit,
        organizer_name: String(draftAnn.organizerName || "").trim(),
        payment_details: String(draftAnn.organizerRequisites || "").trim(),
        status: nextGameStatus,
        publish_at: isScheduled ? publishAtIso : null,
        payment_reminders: reminders,
        target_chat_ids: [resolvedChatId],
      };

      try {
        let savedGame;
        if (draftAnn.editingId) {
          savedGame = await gateway.updateGame(draftAnn.editingId, gamePayload);
        } else {
          savedGame = await gateway.createGame(gamePayload);
        }

        const gameObj = savedGame?.game || savedGame;
        const gameId = gameObj?.id ?? gameObj?.game_id ?? draftAnn.editingId ?? null;

        let announcementResult = null;
        if (gameId) {
          if (typeof gateway.saveAnnouncement === "function") {
            const annRes = await gateway.saveAnnouncement(gameId, {
              target_chat_ids: [resolvedChatId],
              publish_mode: nextPublishMode,
              publish_at: isScheduled ? publishAtIso : null,
              status: nextAnnStatus,
              payment_reminders: reminders,
            });
            announcementResult = annRes?.announcement || annRes;
          }

          if (publish && !isScheduled && typeof gateway.publishAnnouncement === "function") {
            const pubRes = await gateway.publishAnnouncement(gameId, {
              chat_id: resolvedChatId,
              payment_reminders: reminders,
            });
            announcementResult = pubRes?.announcement || pubRes || announcementResult;
          }
        }

        return ok({ game: gameObj, announcement: announcementResult });
      } catch (err) {
        return fail(err?.message || "Не удалось сохранить анонс");
      }
    },

    // 2. Game Day
    async closeGameDay(gameId = undefined, ctx = {}) {
      const resolved = resolveContext(ctx);
      const targetGameId = gameId !== undefined ? gameId : resolved.gameId;
      const { chatId, user, game = null } = resolved;

      if (isAuthenticated(user) && game && !canEditGame(user, game)) {
        return fail("Недостаточно прав или игра уже недоступна для изменения");
      }
      if (isAuthenticated(user) && !game && !canManageGroup(user)) {
        return fail("Недостаточно прав для закрытия игрового дня");
      }
      if (!targetGameId) return fail("Не выбран игровой день");

      const resolvedChatId = toOptionalInt(chatId);

      try {
        const updated = await gateway.updateGame(targetGameId, {
          ...(hasValidChatId(resolvedChatId) ? { chat_id: resolvedChatId } : {}),
          status: "closed",
        });
        return ok(updated?.game || updated);
      } catch (err) {
        return fail(err?.message || "Не удалось закрыть игровой день");
      }
    },

    // 3. Scoreboard
    async toggleScoreboard(enabled, ctx = {}) {
      const { scoreboardId, gameId } = resolveContext(ctx);
      const active = Boolean(enabled);

      try {
        if (!scoreboardId) {
          return ok({ useScoreboard: active, device: null });
        }

        const deviceRes =
          active && gameId
            ? await gateway.bindScoreboardGame(scoreboardId, gameId)
            : await gateway.unbindScoreboardGame(scoreboardId);

        return ok({
          useScoreboard: active,
          device: deviceRes?.scoreboard || deviceRes,
        });
      } catch (err) {
        return fail(err?.message || "Не удалось обновить состояние табло");
      }
    },

    // 4. Group Config
    getDefaultGroupSettings() {
      return { ...DEFAULT_GROUP_SETTINGS };
    },

    async getGroupSettings(ctx = {}) {
      const { chatId } = resolveContext(ctx);
      const resolvedChatId = toOptionalInt(chatId);
      if (!hasValidChatId(resolvedChatId)) {
        return ok({ ...DEFAULT_GROUP_SETTINGS });
      }
      try {
        if (typeof gateway.getGroupSettings === "function") {
          const res = await gateway.getGroupSettings(resolvedChatId);
          const raw = res?.settings && typeof res.settings === "object" ? res.settings : res || {};
          return ok({ ...DEFAULT_GROUP_SETTINGS, ...raw });
        }
        return ok({ ...DEFAULT_GROUP_SETTINGS });
      } catch (err) {
        return fail(err?.message || "Не удалось загрузить настройки группы");
      }
    },

    async saveGroupConfig(draftCfg = {}, ctx = {}) {
      const { chatId, groupTitle = null, existingSettings = {} } = resolveContext(ctx);

      const resolvedChatId = toOptionalInt(chatId);
      if (!hasValidChatId(resolvedChatId)) {
        return fail("Не выбран чат/группа (chat_id)");
      }

      const fieldErrors = {};
      const basePrice =
        draftCfg.basePrice === "" || draftCfg.basePrice == null
          ? DEFAULT_GROUP_SETTINGS.base_price
          : toOptionalNumber(draftCfg.basePrice);
      if (Number.isNaN(basePrice) || (basePrice !== null && basePrice < 0)) {
        fieldErrors.cfgBasePrice = "Базовая цена должна быть неотрицательным числом";
      }

      const spotsCount =
        draftCfg.spotsCount === "" || draftCfg.spotsCount == null
          ? DEFAULT_GROUP_SETTINGS.spots_count
          : toOptionalInt(draftCfg.spotsCount);
      if (Number.isNaN(spotsCount) || (spotsCount !== null && spotsCount <= 0)) {
        fieldErrors.cfgSpotsCount = "Количество мест должно быть больше 0";
      }

      if (Object.keys(fieldErrors).length > 0) {
        return fail("Проверьте параметры группы", fieldErrors);
      }

      const mergedSettings = {
        ...DEFAULT_GROUP_SETTINGS,
        ...(existingSettings && typeof existingSettings === "object" ? existingSettings : {}),
        base_price: basePrice,
        spots_count: spotsCount,
        start_time: draftCfg.startTime || null,
        end_time: draftCfg.endTime || null,
        venue_id: draftCfg.venueId || null,
        organizer: String(draftCfg.organizer || "").trim(),
        requisites: String(draftCfg.requisites || "").trim(),
      };

      const payload = {
        chat_id: resolvedChatId,
        ...(groupTitle ? { title: groupTitle } : {}),
        settings: mergedSettings,
      };

      try {
        const res =
          typeof gateway.updateGroupSettings === "function"
            ? await gateway.updateGroupSettings(resolvedChatId, {
                settings: mergedSettings,
                ...(groupTitle ? { title: groupTitle } : {}),
              })
            : await gateway.updateGroup(resolvedChatId, payload);
        return ok(res?.group || res);
      } catch (err) {
        return fail(err?.message || "Не удалось сохранить настройки группы");
      }
    },

    // 5. Players
    async listPlayers(ctx = {}) {
      const { chatId } = resolveContext(ctx);
      const resolvedChatId = toOptionalInt(chatId);
      try {
        const res =
          typeof gateway.listPlayers === "function"
            ? await gateway.listPlayers(hasValidChatId(resolvedChatId) ? resolvedChatId : undefined)
            : [];
        const list = Array.isArray(res) ? res : Array.isArray(res?.players) ? res.players : [];
        return ok(list);
      } catch (err) {
        return fail(err?.message || "Не удалось загрузить список игроков");
      }
    },

    async savePlayer(draftPlayer = {}, ctx = {}) {
      const { chatId } = resolveContext(ctx);

      const resolvedChatId = toOptionalInt(chatId);
      if (!hasValidChatId(resolvedChatId)) {
        return fail("Не выбран чат/группа (chat_id)");
      }

      const name = String(draftPlayer.name || "").trim();
      if (!name) {
        return fail("Укажите имя игрока", { playerName: "Обязательное поле" });
      }

      const rawTgId = draftPlayer.telegram_id ?? draftPlayer.telegramId;
      const tgId = toOptionalInt(rawTgId);
      if (Number.isNaN(tgId)) {
        return fail("Telegram ID должен быть числом", { playerTelegramId: "Некорректный ID" });
      }

      const payload = {
        chat_id: resolvedChatId,
        name,
        telegram_username: normalizeUsername(
          draftPlayer.telegram_username ?? draftPlayer.username
        ),
        telegram_id: tgId,
        gender: draftPlayer.gender || "unknown",
      };

      const editingId =
        draftPlayer.editingPlayerId ?? draftPlayer.editingId ?? draftPlayer.id ?? null;

      try {
        const res =
          editingId && typeof gateway.updatePlayer === "function"
            ? await gateway.updatePlayer(editingId, payload, resolvedChatId)
            : await gateway.createPlayer(payload);
        return ok(res?.player || res);
      } catch (err) {
        return fail(err?.message || "Не удалось сохранить игрока");
      }
    },

    async deletePlayer(playerId, ctx = {}) {
      const { chatId } = resolveContext(ctx);
      const resolvedChatId = toOptionalInt(chatId);
      if (!playerId) {
        return fail("Не указан игрок для удаления");
      }
      try {
        if (typeof gateway.deletePlayer === "function") {
          await gateway.deletePlayer(
            playerId,
            hasValidChatId(resolvedChatId) ? resolvedChatId : undefined
          );
        }
        return ok({ id: playerId });
      } catch (err) {
        return fail(err?.message || "Не удалось удалить игрока");
      }
    },

    // 6. Activities
    async listActivities(ctx = {}) {
      const { chatId } = resolveContext(ctx);
      const resolvedChatId = toOptionalInt(chatId);
      try {
        const res =
          typeof gateway.listActivities === "function"
            ? await gateway.listActivities(hasValidChatId(resolvedChatId) ? resolvedChatId : undefined)
            : [];
        const list = Array.isArray(res)
          ? res
          : Array.isArray(res?.activities)
            ? res.activities
            : [];
        return ok(list);
      } catch (err) {
        return fail(err?.message || "Не удалось загрузить список активностей");
      }
    },

    async saveActivity(draftActivity = {}, ctx = {}) {
      const { chatId } = resolveContext(ctx);

      const resolvedChatId = toOptionalInt(chatId);
      if (!hasValidChatId(resolvedChatId)) {
        return fail("Не выбран чат/группа (chat_id)");
      }

      const title = String(draftActivity.title ?? draftActivity.name ?? "").trim();
      if (!title) {
        return fail("Укажите название активности", { actName: "Обязательное поле" });
      }

      const rawPoints = draftActivity.points ?? draftActivity.weight;
      const points =
        rawPoints === "" || rawPoints === null || rawPoints === undefined
          ? 1
          : toOptionalNumber(rawPoints);
      if (Number.isNaN(points)) {
        return fail("Вес/баллы активности должны быть числом", { actWeight: "Некорректное число" });
      }

      const payload = {
        chat_id: resolvedChatId,
        title,
        points: Number(points),
      };

      const editingId =
        draftActivity.editingActivityId ?? draftActivity.editingId ?? draftActivity.id ?? null;

      try {
        const res =
          editingId && typeof gateway.updateActivity === "function"
            ? await gateway.updateActivity(editingId, payload)
            : await gateway.createActivity(payload);
        return ok(res?.activity || res);
      } catch (err) {
        return fail(err?.message || "Не удалось сохранить активность");
      }
    },

    async deleteActivity(activityId, ctx = {}) {
      const { chatId } = resolveContext(ctx);
      const resolvedChatId = toOptionalInt(chatId);
      if (!activityId) {
        return fail("Не указана активность для удаления");
      }
      try {
        if (typeof gateway.deleteActivity === "function") {
          await gateway.deleteActivity(
            activityId,
            hasValidChatId(resolvedChatId) ? resolvedChatId : undefined
          );
        }
        return ok({ id: activityId });
      } catch (err) {
        return fail(err?.message || "Не удалось удалить активность");
      }
    },

    // 7. Venues
    async listVenues(ctx = {}) {
      const { chatId } = resolveContext(ctx);
      const resolvedChatId = toOptionalInt(chatId);
      try {
        const res =
          typeof gateway.listVenues === "function"
            ? await gateway.listVenues(hasValidChatId(resolvedChatId) ? resolvedChatId : undefined)
            : [];
        const list = Array.isArray(res) ? res : Array.isArray(res?.venues) ? res.venues : [];
        return ok(list);
      } catch (err) {
        return fail(err?.message || "Не удалось загрузить список площадок");
      }
    },

    async saveVenue(draftVenue = {}, ctx = {}) {
      const { chatId } = resolveContext(ctx);

      const resolvedChatId = toOptionalInt(chatId);
      if (!hasValidChatId(resolvedChatId)) {
        return fail("Не выбран чат/группа (chat_id)");
      }

      const name = String(draftVenue.name || draftVenue.venueName || "").trim();
      if (!name) {
        return fail("Укажите название площадки", { venueName: "Обязательное поле" });
      }

      const rawMapLink = draftVenue.map_link ?? draftVenue.mapUrl ?? draftVenue.venueMapUrl ?? "";
      const payload = {
        chat_id: resolvedChatId,
        name,
        map_link: normalizeMapUrl(rawMapLink),
      };

      try {
        const res =
          draftVenue.editingVenueId && typeof gateway.updateVenue === "function"
            ? await gateway.updateVenue(draftVenue.editingVenueId, payload)
            : await gateway.createVenue(payload);
        return ok(res?.venue || res);
      } catch (err) {
        return fail(err?.message || "Не удалось сохранить площадку");
      }
    },
  };

  if (typeof window !== "undefined") {
    window.VbApi = window.VbApi || {};
    window.VbApi.settingsService = service;
    window.settingsService = service;
  }

  return service;
}

export const settingsService = createSettingsService();