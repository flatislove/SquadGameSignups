const MATCH_STATUS_LABELS = {
  pending: "Ожидает",
  scheduled: "Запланирован",
  live: "Идёт",
  finished: "Завершён",
};

const PAYMENT_STATUS_LABELS = {
  pending: "На проверке",
  paid: "Оплачено",
  failed: "Отклонено",
  refunded: "Возврат",
};

const GAME_STATUS_LABELS = {
  draft: "Черновик",
  open: "Открыта",
  closed: "Закрыта",
  finished: "Завершена",
};

export function formatDate(isoDate) {
  if (!isoDate) return "-";
  const [y, m, d] = String(isoDate).split("-");
  if (!y || !m || !d) return String(isoDate);
  return `${d}.${m}.${y}`;
}

export function formatTimeRange(startTime, endTime) {
  const s = (startTime || "").slice(0, 5);
  const e = (endTime || "").slice(0, 5);
  return s && e ? `${s}–${e}` : s || e || "-";
}

export function formatMoney(amount) {
  const num = Number(amount || 0);
  return `${num.toFixed(2)} KZT`;
}

export function formatScore(a, b) {
  return `${Number(a || 0)} : ${Number(b || 0)}`;
}

export function formatRating(value, decimals = 1) {
  const num = Number(value);
  if (!Number.isFinite(num)) return "-";
  return num.toFixed(decimals);
}

export function formatPlayerName(player) {
  if (!player) return "Игрок";
  if (player.name) return String(player.name);
  if (player.first_name) return String(player.first_name);
  if (player.telegram_username) return `@${String(player.telegram_username).replace(/^@/, "")}`;
  if (player.username) return `@${String(player.username).replace(/^@/, "")}`;
  return `ID ${player.id || player.telegram_id || "-"}`;
}

export function formatMatchStatus(status) {
  const key = String(status || "").toLowerCase();
  return MATCH_STATUS_LABELS[key] || status || "-";
}

export function formatPaymentStatus(status) {
  const key = String(status || "").toLowerCase();
  return PAYMENT_STATUS_LABELS[key] || status || "-";
}

export function formatGameStatus(status) {
  const key = String(status || "").toLowerCase();
  return GAME_STATUS_LABELS[key] || status || "-";
}

export const vbFormatters = {
  formatDate,
  formatTimeRange,
  formatMoney,
  formatScore,
  formatRating,
  formatPlayerName,
  formatMatchStatus,
  formatPaymentStatus,
  formatGameStatus,
};

if (typeof window !== "undefined") {
  window.VbFormat = vbFormatters;
  window.VbApi = window.VbApi || {};
  window.VbApi.format = vbFormatters;
}