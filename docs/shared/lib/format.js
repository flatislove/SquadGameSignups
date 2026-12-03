import {
  MATCH_STATUS,
  PAYMENT_STATUS,
  GAME_STATUS,
  normalizeMatchStatus,
  normalizePaymentStatus,
  normalizeGameStatus,
} from "../api/types.js";

const MATCH_STATUS_LABELS = Object.freeze({
  [MATCH_STATUS.PENDING]: "Ожидает",
  [MATCH_STATUS.SCHEDULED]: "Запланирован",
  [MATCH_STATUS.LIVE]: "Идёт",
  [MATCH_STATUS.FINISHED]: "Завершён",
});

const PAYMENT_STATUS_LABELS = Object.freeze({
  [PAYMENT_STATUS.PENDING]: "На проверке",
  [PAYMENT_STATUS.PAID]: "Оплачено",
  [PAYMENT_STATUS.FAILED]: "Отклонено",
  [PAYMENT_STATUS.REFUNDED]: "Возврат",
});

const GAME_STATUS_LABELS = Object.freeze({
  [GAME_STATUS.DRAFT]: "Черновик",
  [GAME_STATUS.OPEN]: "Открыта",
  [GAME_STATUS.CLOSED]: "Закрыта",
  [GAME_STATUS.FINISHED]: "Завершена",
});

export function formatDate(isoDate) {
  if (!isoDate) return "-";
  const datePart = String(isoDate).trim().split(/[T\s]/)[0];
  const parts = datePart.split("-");
  if (parts.length !== 3) return String(isoDate);
  const [y, m, d] = parts;
  if (!y || !m || !d) return String(isoDate);
  return `${d.padStart(2, "0")}.${m.padStart(2, "0")}.${y}`;
}

export function formatTimeRange(startTime, endTime) {
  const s = String(startTime || "").trim().slice(0, 5);
  const e = String(endTime || "").trim().slice(0, 5);
  return s && e ? `${s}–${e}` : s || e || "-";
}

export function formatMoney(amount, currency = "KZT") {
  const num = Number(amount);
  const safeNum = Number.isFinite(num) ? num : 0;
  const code = String(currency ?? "KZT").trim() || "KZT";
  return `${safeNum.toFixed(2)} ${code}`;
}

export function formatScore(a, b) {
  const scoreA = Number(a);
  const scoreB = Number(b);
  const safeA = Number.isFinite(scoreA) ? scoreA : 0;
  const safeB = Number.isFinite(scoreB) ? scoreB : 0;
  return `${safeA} : ${safeB}`;
}

export function formatRating(value, decimals = 1) {
  const num = Number(value);
  if (!Number.isFinite(num)) return "-";
  const safeDecimals =
    Number.isInteger(decimals) && decimals >= 0 && decimals <= 6 ? decimals : 1;
  return num.toFixed(safeDecimals);
}

export function formatPlayerName(player) {
  if (!player || typeof player !== "object") return "Игрок";

  const name = player.name != null ? String(player.name).trim() : "";
  if (name) return name;

  const firstName = player.first_name != null ? String(player.first_name).trim() : "";
  if (firstName) return firstName;

  const rawUsername = player.telegram_username || player.username;
  if (rawUsername) {
    const cleanUsername = String(rawUsername).replace(/^@+/, "").trim();
    if (cleanUsername) return `@${cleanUsername}`;
  }

  const fallbackId = player.id ?? player.telegram_id ?? player.telegramId;
  return `ID ${fallbackId || "-"}`;
}

export function formatMatchStatus(status) {
  if (status === undefined || status === null || status === "") return "-";
  const normalized = normalizeMatchStatus(status);
  if (normalized && Object.prototype.hasOwnProperty.call(MATCH_STATUS_LABELS, normalized)) {
    return MATCH_STATUS_LABELS[normalized];
  }
  return String(status);
}

export function formatPaymentStatus(status) {
  if (status === undefined || status === null || status === "") return "-";
  const normalized = normalizePaymentStatus(status);
  if (normalized && Object.prototype.hasOwnProperty.call(PAYMENT_STATUS_LABELS, normalized)) {
    return PAYMENT_STATUS_LABELS[normalized];
  }
  return String(status);
}

export function formatGameStatus(status) {
  if (status === undefined || status === null || status === "") return "-";
  const normalized = normalizeGameStatus(status);
  if (normalized && Object.prototype.hasOwnProperty.call(GAME_STATUS_LABELS, normalized)) {
    return GAME_STATUS_LABELS[normalized];
  }
  return String(status);
}

export const vbFormatters = Object.freeze({
  formatDate,
  formatTimeRange,
  formatMoney,
  formatScore,
  formatRating,
  formatPlayerName,
  formatMatchStatus,
  formatPaymentStatus,
  formatGameStatus,
});

if (typeof window !== "undefined") {
  window.VbFormat = vbFormatters;
  window.VbApi = window.VbApi || {};
  window.VbApi.format = vbFormatters;
}