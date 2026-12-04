import { formatDate, formatTimeRange, formatMoney, formatGameStatus } from "../../shared/lib/format.js";
import { normalizeGameStatus, GAME_STATUS } from "../../shared/api/types.js";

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

  return rawList.map((item, index) => {
    if (typeof item === "string" || typeof item === "number") {
      return {
        id: String(item),
        playerId: String(item),
        name: `Игрок #${item}`,
        username: "",
        isPaid: false,
      };
    }

    const playerObj = item?.player && typeof item.player === "object" ? item.player : item;
    const playerId =
      playerObj?.player_id ??
      playerObj?.user_id ??
      playerObj?.telegram_id ??
      playerObj?.id ??
      item?.player_id ??
      item?.user_id ??
      item?.id ??
      `row-${index}`;

    const fullName = String(
      playerObj?.full_name ||
        [playerObj?.first_name, playerObj?.last_name].filter(Boolean).join(" ") ||
        playerObj?.first_name ||
        playerObj?.name ||
        item?.name ||
        ""
    ).trim();

    const rawUsername = String(
      playerObj?.username || item?.username || ""
    )
      .trim()
      .replace(/^@/, "");

    const displayName =
      fullName || (rawUsername ? `@${rawUsername}` : `Игрок #${playerId}`);

    const isPaid = Boolean(
      item?.is_paid ?? item?.paid ?? playerObj?.is_paid ?? false
    );

    return {
      id: String(playerId),
      playerId: String(playerId),
      name: displayName,
      username: rawUsername ? `@${rawUsername}` : "",
      isPaid,
    };
  });
}

export function checkIsUserSignedUp(game, participants, currentUserId) {
  if (
    Boolean(
      game?.is_signed_up ??
        game?.signed_up ??
        game?.is_registered ??
        game?.registered
    )
  ) {
    return true;
  }
  if (!currentUserId) return false;
  const targetId = String(currentUserId);
  return (participants || []).some((p) => String(p.playerId) === targetId);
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

export function formatSignupGameDetail(game, fallbackCard = null, currentUserId = null) {
  const source = game && typeof game === "object" ? game : {};
  const fallback = fallbackCard?.raw && typeof fallbackCard.raw === "object"
    ? fallbackCard.raw
    : fallbackCard || {};

  const merged = { ...fallback, ...source };
  const id = String(
    merged.id ?? merged.game_id ?? fallbackCard?.id ?? ""
  );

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
    String(
      merged.venue_name || merged.venue?.name || merged.location || ""
    ).trim() || fallbackCard?.venueName || "";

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
  const isSignedUp = checkIsUserSignedUp(merged, participants, currentUserId);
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