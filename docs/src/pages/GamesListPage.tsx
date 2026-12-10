import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SubScreen } from '../components/SubScreen';
import { getSelectedCommunityId } from '../features/auth/session-store';
import {
  fetchCommunityGames,
  type GameSummaryItem,
} from '../features/match-tracker/match-tracker.api';

interface GamesListPageProps {
  apiBaseUrl?: string;
  communityId?: string | null;
  onBack: () => void;
  onSelectGame: (game: GameSummaryItem) => void | Promise<void>;
}

type StatusFilter = 'all' | 'active' | 'closed';

const CLOSED_STATUSES = new Set(['closed', 'cancelled']);

function isClosedGame(status: string): boolean {
  return CLOSED_STATUSES.has((status || '').toLowerCase());
}

function formatTimeRange(startTime: string, endTime: string): string {
  const start = startTime ? startTime.slice(0, 5) : '--:--';
  const end = endTime ? endTime.slice(0, 5) : '--:--';
  return `${start}–${end}`;
}

export const GamesListPage: React.FC<GamesListPageProps> = ({
  apiBaseUrl,
  communityId,
  onBack,
  onSelectGame,
}) => {
  const activeCommunityId = communityId ?? getSelectedCommunityId();
  const [openingGameId, setOpeningGameId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const gamesQuery = useQuery<GameSummaryItem[], Error>({
    queryKey: ['match-tracker-games', activeCommunityId, apiBaseUrl],
    queryFn: () => fetchCommunityGames(activeCommunityId!, { apiBaseUrl }),
    enabled: Boolean(activeCommunityId),
    refetchOnMount: 'always',
  });

  const games = gamesQuery.data ?? [];

  const { activeGames, closedGames, visibleGames } = useMemo(() => {
    const active: GameSummaryItem[] = [];
    const closed: GameSummaryItem[] = [];
    for (const item of games) {
      if (isClosedGame(item.status)) {
        closed.push(item);
      } else {
        active.push(item);
      }
    }

    const visible =
      statusFilter === 'active'
        ? active
        : statusFilter === 'closed'
          ? closed
          : games;

    return { activeGames: active, closedGames: closed, visibleGames: visible };
  }, [games, statusFilter]);

  const handleGameClick = async (game: GameSummaryItem) => {
    if (openingGameId) return;
    setOpeningGameId(game.id);
    try {
      await onSelectGame(game);
    } finally {
      setOpeningGameId(null);
    }
  };

  const renderGameCard = (g: GameSummaryItem) => {
    const isOpening = openingGameId === g.id;
    const closed = isClosedGame(g.status);
    return (
      <button
        key={g.id}
        type="button"
        disabled={Boolean(openingGameId)}
        onClick={() => void handleGameClick(g)}
        className={`btn card bg-body-tertiary text-light border border-secondary-subtle text-start p-3 ${
          closed ? 'opacity-75' : ''
        }`}
      >
        <div className="d-flex justify-content-between align-items-start gap-2">
          <div>
            <div className="fw-semibold fs-6">
              {g.title || `Игра ${g.game_date}`}
            </div>
            <div className="small text-body-secondary mt-1">
              {g.game_date} · {formatTimeRange(g.start_time, g.end_time)}
            </div>
            <div className="small text-info mt-1">
              Записано: {g.confirmed_count}/{g.player_limit}
              {g.reserve_count > 0 ? ` · Резерв: ${g.reserve_count}` : ''}
            </div>
          </div>
          <div className="d-flex flex-column align-items-end gap-1">
            {isOpening ? (
              <span
                className="spinner-border spinner-border-sm text-info"
                role="status"
                aria-label="Открытие игры"
              />
            ) : (
              <span className={`badge ${closed ? 'text-bg-dark border border-secondary' : 'text-bg-secondary'}`}>
                {g.status}
              </span>
            )}
            {g.announcement_status && (
              <span className="badge text-bg-info text-dark">
                Анонс: {g.announcement_status}
              </span>
            )}
          </div>
        </div>
      </button>
    );
  };

  return (
    <SubScreen title="Игры и анонсы" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light">
        {!activeCommunityId && (
          <div className="alert alert-warning py-2 px-3 small">
            Выберите группу в главном меню.
          </div>
        )}

        {activeCommunityId && gamesQuery.isLoading && (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-3">
            <span className="spinner-border spinner-border-sm text-info" />
            <span className="small">Загрузка игр и анонсов...</span>
          </div>
        )}

        {activeCommunityId && gamesQuery.error && (
          <div className="alert alert-danger py-2 px-3 small">
            <div>{gamesQuery.error.message}</div>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger mt-2"
              onClick={() => gamesQuery.refetch()}
            >
              Повторить
            </button>
          </div>
        )}

        {activeCommunityId && !gamesQuery.isLoading && !gamesQuery.error && games.length === 0 && (
          <div className="card bg-body-tertiary border-secondary-subtle">
            <div className="card-body py-3 text-center small text-body-secondary">
              Игр и анонсов в группе пока нет.
            </div>
          </div>
        )}

        {activeCommunityId && !gamesQuery.isLoading && !gamesQuery.error && games.length > 0 && (
          <>
            <div className="btn-group w-100 mb-3" role="group" aria-label="Фильтр игр по статусу">
              <button
                type="button"
                className={`btn btn-sm ${
                  statusFilter === 'all' ? 'btn-info text-dark fw-semibold' : 'btn-outline-secondary text-light'
                }`}
                onClick={() => setStatusFilter('all')}
              >
                Все ({games.length})
              </button>
              <button
                type="button"
                className={`btn btn-sm ${
                  statusFilter === 'active' ? 'btn-info text-dark fw-semibold' : 'btn-outline-secondary text-light'
                }`}
                onClick={() => setStatusFilter('active')}
              >
                Активные ({activeGames.length})
              </button>
              <button
                type="button"
                className={`btn btn-sm ${
                  statusFilter === 'closed' ? 'btn-info text-dark fw-semibold' : 'btn-outline-secondary text-light'
                }`}
                onClick={() => setStatusFilter('closed')}
              >
                Завершённые ({closedGames.length})
              </button>
            </div>

            {visibleGames.length === 0 ? (
              <div className="card bg-body-tertiary border-secondary-subtle">
                <div className="card-body py-3 text-center small text-body-secondary">
                  {statusFilter === 'active'
                    ? 'Активных игр нет.'
                    : 'Завершённых игр нет.'}
                </div>
              </div>
            ) : statusFilter === 'all' ? (
              <div className="d-grid gap-3">
                {activeGames.length > 0 && (
                  <div>
                    <div className="small text-uppercase text-body-secondary fw-semibold mb-2">
                      Незавершённые ({activeGames.length})
                    </div>
                    <div className="d-grid gap-2">
                      {activeGames.map(renderGameCard)}
                    </div>
                  </div>
                )}
                {closedGames.length > 0 && (
                  <div>
                    <div className="small text-uppercase text-body-secondary fw-semibold mb-2">
                      Завершённые ({closedGames.length})
                    </div>
                    <div className="d-grid gap-2">
                      {closedGames.map(renderGameCard)}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="d-grid gap-2">
                {visibleGames.map(renderGameCard)}
              </div>
            )}
          </>
        )}
      </div>
    </SubScreen>
  );
};
