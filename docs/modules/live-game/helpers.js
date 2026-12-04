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

export function formatGameOption(game) {
  if (!game) return "";
  const idPart = game.id ?? game.game_id ?? "";
  const title =
    String(game.title || game.name || "").trim() ||
    (game.date ? `Игра от ${game.date}` : `Игра #${idPart}`);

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