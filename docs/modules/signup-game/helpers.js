import { formatDate, formatTimeRange, formatMoney, formatGameStatus } from "../../shared/lib/format.js";
import { normalizeGameStatus, GAME_STATUS } from "../../shared/api/types.js";

function normalizeTgId(value) {
  if (value === undefined || value === null || typeof value === "boolean") {
    return null;
  }
  const parsed = Number.parseInt(String(value).trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : null;
}

export function formatBalanceValue(rawBalance, currency = "KZT") {
  if (rawBalance && typeof rawBalance === "object") {
    const amount = rawBalance.balance ?? rawBalance.amount ?? 0;
    const cur = rawBalance.currency || currency;
    return formatMoney(amount, cur);
  }
  return formatMoney(rawBalance ?? 0, currency);
}

export function normalizeSignupParticipants(game) {
  const rawList = Array.isArray(game?.signups)
    ? game.signups
    : Array.isArray(game?.players)
      ? game.players
      : Array.isArray(game?.participants)
        ? game.participants
        : [];

  return rawList
    .filter(
      (item) =>
        !item ||
        typeof item !== "object" ||
        String(item.signup_status || "confirmed").trim().toLowerCase() !== "cancelled"
    )
    .map((item, index) => {
      if (typeof item === "string" || typeof item === "number") {
        const strId = String(item);
        return {
          id: `raw-${strId}-${index}`,
          playerId: strId,
          telegramId: null,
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
        name: displayName,
        username: rawUsername ? `@${rawUsername}` : "",
        isPaid,
      };
    });
}

export function checkIsUserSignedUp(participants, telegramId) {
  const targetTgId = normalizeTgId(telegramId);
  if (!targetTgId) return false;
  return (participants || []).some((p) => normalizeTgId(p?.telegramId) === targetTgId);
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

export function formatSignupGameDetail(game, fallbackCard = null, telegramId = null) {
  const source = game && typeof game === "object" ? game : {};
  const fallback =
    fallbackCard?.raw && typeof fallbackCard.raw === "object"
      ? fallbackCard.raw
      : fallbackCard || {};

  const merged = { ...fallback, ...source };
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

  const participants = normalizeSignupParticipants(merged);
  const signedCount = Number(
    merged.signed_up_count ??
      merged.signups_count ??
      (participants.length > 0 ? participants.length : null) ??
      0
  );
  const limit = Number(merged.player_limit ?? merged.spots_count ?? 0);
  const spotsText = limit > 0 ? `${signedCount} / ${limit}` : `${signedCount}`;
  const isFull = limit > 0 && signedCount >= limit;
  const isSignedUp = checkIsUserSignedUp(participants, telegramId);
  const canSignup = checkCanSignup(merged, isSignedUp, isFull);

  return {
    id,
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