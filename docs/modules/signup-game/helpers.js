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

function normalizeSinglePlayerEntry(item, index = 0, groupId = null) {
  if (typeof item === "string" || typeof item === "number") {
    const strId = String(item);
    return {
      id: `raw-${strId}-${index}`,
      playerId: strId,
      telegramId: null,
      chatId: groupId,
      name: `Игрок #${strId}`,
      username: "",
      isPaid: false,
    };
  }

  const nestedPlayer =
    (item?.players && typeof item.players === "object" ? item.players : null) ||
    (item?.player && typeof item.player === "object" ? item.player : null) ||
    item;

  const telegramId =
    normalizeTgId(nestedPlayer?.telegram_id) ||
    normalizeTgId(nestedPlayer?.tg_id) ||
    normalizeTgId(item?.telegram_id) ||
    normalizeTgId(item?.tg_id);

  const participantChatId =
    normalizeChatId(item?.chat_id) ||
    normalizeChatId(nestedPlayer?.chat_id) ||
    groupId;

  const playerId = String(
    item?.player_id ??
      nestedPlayer?.player_id ??
      nestedPlayer?.id ??
      telegramId ??
      `row-${index}`
  );

  const combinedName = [nestedPlayer?.first_name, nestedPlayer?.last_name]
    .map((part) => (part ? String(part).trim() : ""))
    .filter(Boolean)
    .join(" ");

  const fullName = String(
    nestedPlayer?.name ||
      nestedPlayer?.full_name ||
      item?.full_name ||
      item?.name ||
      combinedName ||
      nestedPlayer?.first_name ||
      ""
  ).trim();

  const rawUsername = String(
    nestedPlayer?.telegram_username ||
      nestedPlayer?.username ||
      item?.telegram_username ||
      item?.username ||
      ""
  )
    .trim()
    .replace(/^@/, "");

  const displayName =
    fullName ||
    (rawUsername ? `@${rawUsername}` : telegramId ? `TG #${telegramId}` : `Игрок #${playerId}`);

  const isPaid = Boolean(
    item?.is_paid ?? item?.paid ?? nestedPlayer?.is_paid ?? false
  );

  return {
    id: telegramId ? `tg-${telegramId}-${index}` : `${playerId}-${index}`,
    playerId,
    telegramId,
    chatId: participantChatId,
    name: displayName,
    username: rawUsername ? `@${rawUsername}` : "",
    isPaid,
  };
}

export function formatBalanceValue(rawBalance, currency = "KZT") {
  if (rawBalance && typeof rawBalance === "object") {
    const amount = rawBalance.balance ?? rawBalance.amount ?? 0;
    const cur = rawBalance.currency || currency;
    return formatMoney(amount, cur);
  }
  return formatMoney(rawBalance ?? 0, currency);
}

export function normalizeGroupPlayers(rawData, activeChatId = null) {
  const groupId = normalizeChatId(activeChatId);
  const rawList = Array.isArray(rawData)
    ? rawData
    : Array.isArray(rawData?.players)
      ? rawData.players
      : Array.isArray(rawData?.members)
        ? rawData.members
        : Array.isArray(rawData?.items)
          ? rawData.items
          : Array.isArray(rawData?.data)
            ? rawData.data
            : [];

  return rawList
    .map((item, idx) => normalizeSinglePlayerEntry(item, idx, groupId))
    .filter((p) => {
      if (!groupId || !p.chatId) return true;
      return String(p.chatId) === String(groupId);
    });
}

export function normalizeSignupParticipants(game, activeChatId = null) {
  const rawList = Array.isArray(game?.signups)
    ? game.signups
    : Array.isArray(game?.players)
      ? game.players
      : Array.isArray(game?.participants)
        ? game.participants
        : [];

  const groupId = normalizeChatId(activeChatId ?? game?.chat_id);

  return rawList
    .filter(
      (item) =>
        !item ||
        typeof item !== "object" ||
        String(item.signup_status || "confirmed").trim().toLowerCase() !== "cancelled"
    )
    .map((item, index) => normalizeSinglePlayerEntry(item, index, groupId))
    .filter((p) => {
      if (!groupId || !p.chatId) return true;
      return String(p.chatId) === String(groupId);
    });
}

export function mergeSignedUpPlayer(gameDetail, playerItem, currentTelegramId = null) {
  if (!gameDetail || !playerItem) return gameDetail;

  const groupId = normalizeChatId(gameDetail.chatId ?? gameDetail.raw?.chat_id);
  const existing = Array.isArray(gameDetail.participants) ? gameDetail.participants : [];
  const candidate = normalizeSinglePlayerEntry(playerItem, existing.length, groupId);

  const alreadyExists = existing.some((p) => {
    if (candidate.telegramId && p.telegramId && String(p.telegramId) === String(candidate.telegramId)) {
      return true;
    }
    if (candidate.playerId && p.playerId && String(p.playerId) === String(candidate.playerId)) {
      return true;
    }
    return false;
  });

  const participants = alreadyExists ? existing : [...existing, candidate];
  const signedCount = Math.max(
    Number(gameDetail.signedCount || 0) + (alreadyExists ? 0 : 1),
    participants.length
  );
  const limit = Number(gameDetail.limit || 0);
  const isFull = limit > 0 && signedCount >= limit;

  const targetTg = normalizeTgId(currentTelegramId);
  const addedSelf = Boolean(
    targetTg && candidate.telegramId && String(candidate.telegramId) === targetTg
  );
  const isSignedUp = Boolean(gameDetail.isSignedUp || addedSelf);

  return {
    ...gameDetail,
    participants,
    signedCount,
    spotsText: limit > 0 ? `${signedCount} / ${limit}` : `${signedCount}`,
    isFull,
    isSignedUp,
    canSignup: !isSignedUp && !isFull,
  };
}

export function checkIsUserSignedUp(participants, telegramId, chatId = null, game = null) {
  const targetTgId = normalizeTgId(telegramId);
  const targetChatId = normalizeChatId(chatId ?? game?.chat_id);

  if (targetTgId) {
    const matched = (participants || []).some((p) => {
      if (normalizeTgId(p?.telegramId) !== targetTgId) return false;
      const pChatId = normalizeChatId(p?.chatId);
      if (targetChatId && pChatId && String(pChatId) !== String(targetChatId)) {
        return false;
      }
      return true;
    });
    if (matched) return true;
  }

  return Boolean(
    game?.is_signed_up ?? game?.isSignedUp ?? game?.signed_up ?? false
  );
}

export function checkCanSignup(game, isSignedUp, isFull) {
  if (!game || typeof game !== "object") return false;
  if (isSignedUp) return false;
  if (isFull) return false;
  if (Boolean(game.is_editing_closed) || Boolean(game.is_closed)) return false;

  const status = normalizeGameStatus(game.status);
  if (status === GAME_STATUS.CLOSED || status === GAME_STATUS.FINISHED) return false;

  const rawStatus = String(game.status || "").trim().toLowerCase();
  if (["cancelled", "canceled", "archived", "finished", "closed"].includes(rawStatus)) {
    return false;
  }
  return true;
}

export function formatSignupGameDetail(game, fallbackCard = null, telegramId = null, chatId = null) {
  const source = game && typeof game === "object" ? game : {};
  const fallback =
    fallbackCard?.raw && typeof fallbackCard.raw === "object"
      ? fallbackCard.raw
      : fallbackCard || {};

  const merged = { ...fallback, ...source };
  const effectiveChatId = normalizeChatId(chatId ?? merged.chat_id);
  const id = String(merged.id ?? merged.game_id ?? fallbackCard?.id ?? "");

  const title =
    String(merged.title || merged.name || "").trim() ||
    fallbackCard?.title ||
    (merged.date ? `Игра от ${formatDate(merged.date)}` : "Запись на игру");

  const dateText = merged.date
    ? formatDate(merged.date)
    : fallbackCard?.dateText || "";

  const timeText =
    merged.start_time || merged.end_time
      ? formatTimeRange(merged.start_time, merged.end_time)
      : fallbackCard?.timeText || "";

  const venueName =
    String(merged.venue_name || merged.venue?.name || merged.location || "").trim() ||
    fallbackCard?.venueName ||
    "";

  const notes = String(
    merged.description || merged.notes || merged.comment || ""
  ).trim();

  const fee = Number(merged.entry_fee ?? merged.price ?? 0);
  const feeText = fee > 0 ? formatMoney(fee) : "Бесплатно";
  const statusText = formatGameStatus(merged.status) || fallbackCard?.statusText || "";

  const hasSignupsArray =
    Array.isArray(source.signups) ||
    Array.isArray(source.players) ||
    Array.isArray(source.participants);

  const participants = normalizeSignupParticipants(merged, effectiveChatId);
  const rawCount = Number(merged.signed_up_count ?? merged.signups_count ?? 0);
  const signedCount = hasSignupsArray
    ? Math.max(participants.length, rawCount)
    : rawCount || participants.length;
  const limit = Number(merged.player_limit ?? merged.spots_count ?? 0);
  const spotsText = limit > 0 ? `${signedCount} / ${limit}` : `${signedCount}`;
  const isFull = limit > 0 && signedCount >= limit;
  const isSignedUp = checkIsUserSignedUp(participants, telegramId, effectiveChatId, merged);
  const canSignup = checkCanSignup(merged, isSignedUp, isFull);

  return {
    id,
    chatId: effectiveChatId,
    title,
    dateText,
    timeText,
    venueName,
    notes,
    fee,
    feeText,
    statusText,
    spotsText,
    signedCount,
    limit,
    isFull,
    isSignedUp,
    canSignup,
    participants,
    raw: merged,
  };
}