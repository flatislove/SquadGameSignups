export function formatTimeNow() {
  const now = new Date();
  return now.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatGameOption(game) {
  if (!game) return '';
  const title = game.title || (game.date ? `Игра от ${game.date}` : `Игра #${game.id}`);
  const timePart = game.start_time ? ` (${game.start_time})` : '';
  return `${title}${timePart}`;
}

export function canManageLineups(role) {
  const normalized = String(role || '').trim().toLowerCase();
  return normalized === 'owner' || normalized === 'admin' || normalized === 'administrator';
}