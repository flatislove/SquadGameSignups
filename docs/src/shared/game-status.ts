export type GameStatus =
  | 'draft'
  | 'scheduled'
  | 'open'
  | 'live'
  | 'closed'
  | 'cancelled';

export const GAME_STATUSES: readonly GameStatus[] = [
  'draft',
  'scheduled',
  'open',
  'live',
  'closed',
  'cancelled',
];

export const CLOSED_GAME_STATUSES: ReadonlySet<GameStatus> = new Set([
  'closed',
  'cancelled',
]);

export const GAME_STATUS_LABELS: Record<GameStatus, string> = {
  draft: 'Черновик',
  scheduled: 'Запланирована',
  open: 'Открыта',
  live: 'Идёт',
  closed: 'Завершена',
  cancelled: 'Отменена',
};

export function normalizeGameStatus(
  status: string | null | undefined,
): GameStatus | null {
  if (!status) return null;
  const normalized = status.trim().toLowerCase() as GameStatus;
  return GAME_STATUSES.includes(normalized) ? normalized : null;
}

export function formatGameStatus(status: string | null | undefined): string {
  const normalized = normalizeGameStatus(status);
  if (normalized) return GAME_STATUS_LABELS[normalized];
  return status ? String(status) : '';
}

export function isClosedGameStatus(status: string | null | undefined): boolean {
  const normalized = normalizeGameStatus(status);
  return normalized ? CLOSED_GAME_STATUSES.has(normalized) : false;
}
