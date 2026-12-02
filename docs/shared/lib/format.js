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