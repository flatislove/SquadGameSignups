import { formatDate, formatTimeRange, formatMoney, formatGameStatus } from "../../shared/lib/format.js";
import { normalizeGameStatus, GAME_STATUS } from "../../shared/api/types.js";

function normalizeIdValue(value) {
  if (value === undefined || value === null || typeof value === "boolean") {
    return null;
  }
  const str = String(value).trim();
  return str.length > 0 ? str : null;
}

function collectParticipantIds(item) {
  if (typeof item === "string" || typeof item === "number") {
    const single = normalizeIdValue(item);
    return {
      allIds: single ? [single] : [],
      tgIds: [],
    };
  }
  if (!item || typeof item !== "object") {
    return { allIds: [], tgIds: [] };
  }

  const playerObj = item.players && typeof item.players === "object" ? item.players : null;
  const tgCandidates = [
    item.telegram_id,
    item.tg_id,
    playerObj?.telegram_id,
    playerObj?.tg_id,
  ]
    .map(normalizeIdValue)
    .filter(Boolean);

  const otherCandidates = [
    item.player_id,
    item.user_id,
    item.id,
    playerObj?.id,
    playerObj?.player_id,
    playerObj?.user_id,
  ]
    .map(normalizeIdValue)
    .filter(Boolean);

  return {
    allIds: [...new Set([...tgCandidates, ...otherCandidates])],
    tgIds: [...new Set(tgCandidates)],
  };
}

export function isGameSignedUpByTelegramId(game, telegramId) {
  if (!game || typeof game !== "object") return false;
  const targetTgId = normalizeIdValue(telegramId);
  if (!targetTgId) return false;

  const participants = Array.isArray(game.signups)
    ? game.signups
    : Array.isArray(game.players)
      ? game.players
      : Array.isArray(game.participants)
        ? game.participants
        : [];

  return participants.some((item) => collectParticipantIds(item).tgIds.includes(targetTgId));
}

export function isGameSignedUp(game, currentUserId, telegramId = null) {
  if (!game || typeof game !== "object") return false;
  if (Boolean(game.is_signed_up ?? game.signed_up ?? game.is_registered ?? game.registered)) {
    return true;
  }

  if (isGameSignedUpByTelegramId(game, telegramId)) {
    return true;
  }

  const targetId = normalizeIdValue(currentUserId);
  if (targetId && isGameSignedUpByTelegramId(game, targetId)) {
    return true;
  }

  const participants = Array.isArray(game.signups)
    ? game.signups
    : Array.isArray(game.players)
      ? game.players
      : Array.isArray(game.participants)
        ? game.participants
        : [];
  if (!targetId || participants.length === 0) return false;

  return participants.some((item) => collectParticipantIds(item).allIds.includes(targetId));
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

export function formatSignupGameCard(game, currentUserId = null, telegramId = null) {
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

  const signedCount = Number(
    game?.signed_up_count ??
      game?.signups_count ??
      (Array.isArray(game?.signups) ? game.signups.length : null) ??
      0
  );
  const limit = Number(game?.player_limit ?? game?.spots_count ?? 0);
  const spotsText = limit > 0 ? `${signedCount} / ${limit}` : `${signedCount}`;
  const isSignedUpFlag =
    Boolean(game?.is_signed_up ?? game?.isSignedUp ?? game?.signed_up ?? false) ||
    isGameSignedUp(game, currentUserId, telegramId);

  return {
    id,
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