import { formatDate, formatTimeRange, formatMoney, formatGameStatus } from "../../shared/lib/format.js";
import { normalizeGameStatus, GAME_STATUS } from "../../shared/api/types.js";

function normalizeTgId(value) {
  if (value === undefined || value === null || typeof value === "boolean") {
    return null;
  }
  const parsed = Number.parseInt(String(value).trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : null;
}

function normalizeChatId(value) {
  if (value === undefined || value === null || typeof value === "boolean") {
    return null;
  }
  const str = String(value).trim();
  return str.length > 0 ? str : null;
}

function extractParticipantMeta(item, gameChatId = null) {
  if (!item || typeof item !== "object") {
    return {
      tgId: null,
      chatId: normalizeChatId(gameChatId),
      isCancelled: false,
    };
  }

  const status = String(item.signup_status || "confirmed").trim().toLowerCase();
  const isCancelled = status === "cancelled";

  const playerObj =
    (item.players && typeof item.players === "object" ? item.players : null) ||
    (item.player && typeof item.player === "object" ? item.player : null);

  const tgId =
    normalizeTgId(item.telegram_id) ||
    normalizeTgId(item.tg_id) ||
    normalizeTgId(playerObj?.telegram_id) ||
    normalizeTgId(playerObj?.tg_id);

  const chatId =
    normalizeChatId(item.chat_id) ||
    normalizeChatId(playerObj?.chat_id) ||
    normalizeChatId(gameChatId);

  return {
    tgId,
    chatId,
    isCancelled,
  };
}

function getGameParticipantsList(game, chatId = null) {
  if (!game || typeof game !== "object") return [];

  const targetChatId = normalizeChatId(chatId ?? game.chat_id);
  const rawList = Array.isArray(game.signups)
    ? game.signups
    : Array.isArray(game.players)
      ? game.players
      : Array.isArray(game.participants)
        ? game.participants
        : [];

  return rawList.filter((item) => {
    const meta = extractParticipantMeta(item, targetChatId);
    if (meta.isCancelled) return false;
    if (targetChatId && meta.chatId && String(meta.chatId) !== String(targetChatId)) {
      return false;
    }
    return true;
  });
}

export function isGameSignedUpByTelegramId(game, telegramId, chatId = null) {
  if (!game || typeof game !== "object") return false;
  const targetTgId = normalizeTgId(telegramId);
  if (!targetTgId) return false;

  const targetChatId = normalizeChatId(chatId ?? game.chat_id);
  const participants = getGameParticipantsList(game, targetChatId);

  return participants.some((item) => {
    const meta = extractParticipantMeta(item, targetChatId);
    if (!meta.tgId || meta.tgId !== targetTgId) return false;
    if (targetChatId && meta.chatId && String(meta.chatId) !== String(targetChatId)) {
      return false;
    }
    return true;
  });
}

export function isGameSignedUp(game, _currentUserId = null, telegramId = null, chatId = null) {
  if (!game || typeof game !== "object") return false;
  const targetTgId = normalizeTgId(telegramId);
  const targetChatId = normalizeChatId(chatId ?? game.chat_id);

  if (targetTgId) {
    if (isGameSignedUpByTelegramId(game, targetTgId, targetChatId)) {
      return true;
    }
    const participants = getGameParticipantsList(game, targetChatId);
    if (participants.length > 0) {
      return false;
    }
  }

  return Boolean(
    game.is_signed_up ?? game.isSignedUp ?? game.signed_up ?? game.is_registered ?? game.registered
  );
}

export function isGameOpenForSignup(game) {
  if (!game || typeof game !== "object") return false;
  if (Boolean(game.is_editing_closed) || Boolean(game.is_closed)) return false;
  const status = normalizeGameStatus(game.status);
  if (status === GAME_STATUS.CLOSED || status === GAME_STATUS.FINISHED) return false;
  const rawStatus = String(game.status || "").trim().toLowerCase();
  if (["cancelled", "canceled", "archived"].includes(rawStatus)) return false;
  return true;
}

export function formatBalanceValue(rawBalance, currency = "KZT") {
  if (rawBalance && typeof rawBalance === "object") {
    const amount = rawBalance.balance ?? rawBalance.amount ?? 0;
    const cur = rawBalance.currency || currency;
    return formatMoney(amount, cur);
  }
  return formatMoney(rawBalance ?? 0, currency);
}

export function formatSignupGameCard(game, currentUserId = null, telegramId = null, chatId = null) {
  const effectiveChatId = normalizeChatId(chatId ?? game?.chat_id);
  const id = String(game?.id ?? game?.game_id ?? "");
  const title =
    String(game?.title || game?.name || "").trim() ||
    (game?.date ? `Игра от ${formatDate(game.date)}` : "Игра");
  const dateText = game?.date ? formatDate(game.date) : "";
  const timeText = formatTimeRange(game?.start_time, game?.end_time);
  const venueName =
    String(game?.venue_name || game?.venue?.name || game?.location || "").trim();
  const fee = Number(game?.entry_fee ?? game?.price ?? 0);
  const feeText = fee > 0 ? formatMoney(fee) : "Бесплатно";
  const statusText = formatGameStatus(game?.status);

  const hasExplicitList =
    Array.isArray(game?.signups) ||
    Array.isArray(game?.players) ||
    Array.isArray(game?.participants);
  const filteredParticipants = getGameParticipantsList(game, effectiveChatId);
  const signedCount = hasExplicitList
    ? filteredParticipants.length
    : Number(game?.signed_up_count ?? game?.signups_count ?? 0);
  const limit = Number(game?.player_limit ?? game?.spots_count ?? 0);
  const spotsText = limit > 0 ? `${signedCount} / ${limit}` : `${signedCount}`;
  const isSignedUpFlag = isGameSignedUp(game, currentUserId, telegramId, effectiveChatId);

  return {
    id,
    chatId: effectiveChatId,
    title,
    dateText,
    timeText,
    venueName,
    feeText,
    statusText,
    spotsText,
    is_signed_up: isSignedUpFlag,
    isSignedUp: isSignedUpFlag,
    isFull: limit > 0 && signedCount >= limit,
    raw: game,
  };
}