export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatTimeNow() {
  const now = new Date();
  return now.toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatShortTime(val) {
  if (!val) return "";
  const str = String(val).trim();
  const match = str.match(/^(\d{1,2}:\d{2})/);
  return match ? match[1] : str;
}

function formatShortDate(val) {
  if (!val) return "";
  const raw = String(val).trim();
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}.${isoMatch[2]}.${isoMatch[1]}`;
  }
  return raw;
}

export function formatGameStatusLabel(status) {
  const normalized = String(status || "").trim().toLowerCase();
  if (!normalized) return "Активна";
  if (normalized === "live" || normalized === "in_progress" || normalized === "active") {
    return "Идёт";
  }
  if (normalized === "open" || normalized === "registration") {
    return "Запись открыта";
  }
  if (normalized === "scheduled" || normalized === "planned") {
    return "Запланирована";
  }
  if (normalized === "draft") {
    return "Черновик";
  }
  return String(status).trim();
}

export function formatGameMeta(game) {
  if (!game || typeof game !== "object") return "";
  const dateStr = formatShortDate(game.date);
  const start = formatShortTime(game.start_time);
  const end = formatShortTime(game.end_time);
  const timeRange = start && end ? `${start}–${end}` : start || end;
  const venue = String(game.venue_name || game.venue?.name || game.location || "").trim();
  return [dateStr, timeRange, venue].filter(Boolean).join(" · ");
}

export function formatGameOption(game) {
  if (!game || typeof game !== "object") return "";
  const idPart = game.id ?? game.game_id ?? "";
  const title =
    String(game.title || game.name || "").trim() ||
    (game.date ? `Игра от ${formatShortDate(game.date)}` : `Игра #${idPart}`);

  const start = formatShortTime(game.start_time);
  const end = formatShortTime(game.end_time);
  const timeRange = start && end ? `${start}–${end}` : start || end;
  const venue = String(game.venue_name || game.venue?.name || game.location || "").trim();

  const meta = [timeRange, venue].filter(Boolean).join(" · ");
  return meta ? `${title} (${meta})` : title;
}

export function canManageLineups(role) {
  const normalized = String(role || "").trim().toLowerCase();
  return normalized === "owner" || normalized === "admin" || normalized === "administrator";
}