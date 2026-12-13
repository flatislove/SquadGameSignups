import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SubScreen } from '../components/SubScreen';
import {
  ensureSessionToken,
  getSelectedCommunityId,
  getSessionToken,
} from '../features/auth/session-store';
import {
  fetchCommunityGames,
  type GameSummaryItem,
} from '../features/match-tracker/match-tracker.api';
import { apiRequest } from '../shared/api/http-client';
import {
  formatGameStatus,
  isClosedGameStatus,
} from '../shared/game-status';
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from '../pages/live_match/matchPage.types';

interface GamesListPageProps {
  apiBaseUrl?: string;
  communityId?: string | null;
  token?: string;
  onBack: () => void;
  onSelectGame: (game: GameSummaryItem) => void | Promise<void>;
}

interface GameEditDraft {
  title: string;
  game_date: string;
  start_time: string;
  end_time: string;
  player_limit: string;
  entry_fee: string;
  status: string;
}

type StatusFilter = 'all' | 'active' | 'closed';

function formatTimeRange(startTime: string, endTime: string): string {
  const start = startTime ? startTime.slice(0, 5) : '--:--';
  const end = endTime ? endTime.slice(0, 5) : '--:--';
  return `${start}–${end}`;
}

export const GamesListPage: React.FC<GamesListPageProps> = ({
  apiBaseUrl,
  communityId,
  token,
  onBack,
  onSelectGame,
}) => {
  const queryClient = useQueryClient();
  const activeCommunityId = communityId ?? getSelectedCommunityId();
  const resolvedToken = (token && token.trim()) || getSessionToken() || undefined;
  const [openingGameId, setOpeningGameId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [editingGameId, setEditingGameId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<GameEditDraft>({
    title: '',
    game_date: '',
    start_time: '19:00',
    end_time: '22:00',
    player_limit: '18',
    entry_fee: '0',
    status: 'scheduled',
  });
  const [isSavingEdit, setIsSavingEdit] = useState<boolean>(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState<string | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setEditingGameId(null);
    setEditError(null);
    setEditSuccess(null);
  }, [activeCommunityId]);

  const gamesQuery = useQuery<GameSummaryItem[], Error>({
    queryKey: [
      'match-tracker-games',
      activeCommunityId,
      apiBaseUrl,
      resolvedToken ?? '',
    ],
    queryFn: () =>
      fetchCommunityGames(activeCommunityId!, {
        apiBaseUrl,
        token: resolvedToken,
      }),
    enabled: Boolean(activeCommunityId),
    refetchOnMount: 'always',
  });

  const games = gamesQuery.data ?? [];

  const { activeGames, closedGames, visibleGames } = useMemo(() => {
    const active: GameSummaryItem[] = [];
    const closed: GameSummaryItem[] = [];
    for (const item of games) {
      if (isClosedGameStatus(item.status)) {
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

  const startEditGame = (game: GameSummaryItem) => {
    setEditError(null);
    setEditSuccess(null);
    setEditingGameId(game.id);
    const raw = game as unknown as Record<string, unknown>;
    setEditDraft({
      title: game.title || '',
      game_date: game.game_date || '',
      start_time: game.start_time ? game.start_time.slice(0, 5) : '19:00',
      end_time: game.end_time ? game.end_time.slice(0, 5) : '22:00',
      player_limit: String(game.player_limit ?? 18),
      entry_fee: String(raw.entry_fee ?? raw.default_entry_fee ?? 0),
      status: game.status || 'scheduled',
    });
  };

  const cancelEditGame = () => {
    setEditingGameId(null);
    setEditError(null);
  };

  const handleSaveGameEdit = async (e: React.FormEvent, gameId: string) => {
    e.preventDefault();
    if (isSavingEdit) return;

    const cleanDate = editDraft.game_date.trim();
    if (!cleanDate) {
      setEditError('Укажите дату игрового дня.');
      return;
    }

    setIsSavingEdit(true);
    setEditError(null);
    setEditSuccess(null);

    const payload = {
      title: editDraft.title.trim() || `Игра ${cleanDate}`,
      game_date: cleanDate,
      start_time: editDraft.start_time || '19:00',
      end_time: editDraft.end_time || '22:00',
      player_limit: Math.max(
        1,
        Math.min(100, Number(editDraft.player_limit) || 18)
      ),
      entry_fee: Math.max(0, Number(editDraft.entry_fee) || 0),
      status: editDraft.status || 'scheduled',
    };

    try {
      const sessionToken = resolvedToken || (await ensureSessionToken());
      const encodedGameId = encodeURIComponent(gameId.trim());
      await apiRequest<unknown>(`/games/${encodedGameId}`, {
        method: 'PATCH',
        apiBaseUrl,
        token: sessionToken,
        body: payload,
      });

      setEditingGameId(null);
      setEditSuccess('Игровой день обновлён');
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['match-tracker-games', activeCommunityId],
        }),
        queryClient.invalidateQueries({ queryKey: ['match-workspace', gameId] }),
        queryClient.invalidateQueries({ queryKey: ['game-report', gameId] }),
        queryClient.invalidateQueries({
          queryKey: ['signup-game-details', gameId],
        }),
        queryClient.invalidateQueries({ queryKey: ['signup-group-games'] }),
      ]);
      await gamesQuery.refetch();
    } catch (err) {
      setEditError(
        err instanceof Error
          ? err.message
          : 'Не удалось сохранить изменения игры'
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  const renderGameCard = (g: GameSummaryItem) => {
    const isOpening = openingGameId === g.id;
    const isEditing = editingGameId === g.id;
    const closed = isClosedGameStatus(g.status);

    return (
      <div
        key={g.id}
        className={`card bg-body-tertiary text-light border border-secondary-subtle rounded-3 p-3 ${
          closed ? 'opacity-75' : ''
        }`}
      >
        <div className="d-flex justify-content-between align-items-start gap-2">
          <button
            type="button"
            disabled={Boolean(openingGameId) || isEditing}
            onClick={() => void handleGameClick(g)}
            className="btn btn-link text-decoration-none text-light text-start p-0 flex-grow-1"
          >
            <div
              className="text-uppercase fs-6"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              {g.title || `Игра ${g.game_date}`}
            </div>
            <div
              className="small text-body-secondary mt-1"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {g.game_date} · {formatTimeRange(g.start_time, g.end_time)}
            </div>
            <div
              className="small mt-1"
              style={{
                color: ACCENT_COLOR,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              Записано: {g.confirmed_count}/{g.player_limit}
              {g.reserve_count > 0 ? ` · Резерв: ${g.reserve_count}` : ''}
            </div>
          </button>

          <div className="d-flex flex-column align-items-end gap-1">
            {isOpening ? (
              <span
                className="spinner-border spinner-border-sm"
                style={{ color: ACCENT_COLOR }}
                role="status"
                aria-label="Открытие игры"
              />
            ) : (
              <span
                className="badge border text-uppercase"
                style={{
                  ...RUSSO_ONE_STYLE,
                  backgroundColor: closed ? DARK_INK_COLOR : ACCENT_COLOR,
                  borderColor: closed ? '#6c757d' : DARK_INK_COLOR,
                  color: closed ? '#adb5bd' : DARK_INK_COLOR,
                }}
              >
                {formatGameStatus(g.status)}
              </span>
            )}
            {g.announcement_status && (
              <span
                className="badge border text-uppercase"
                style={{
                  ...RUSSO_ONE_STYLE,
                  backgroundColor: DARK_INK_COLOR,
                  borderColor: '#6c757d',
                  color: ACCENT_COLOR,
                }}
              >
                Анонс: {g.announcement_status}
              </span>
            )}
            <button
              type="button"
              className="btn btn-sm text-uppercase py-0 px-2 mt-1"
              style={PRIMARY_BTN_STYLE}
              disabled={isSavingEdit}
              onClick={() =>
                isEditing ? cancelEditGame() : startEditGame(g)
              }
            >
              {isEditing ? 'Отмена' : 'Редактировать'}
            </button>
          </div>
        </div>

        {isEditing && (
          <form
            onSubmit={(e) => void handleSaveGameEdit(e, g.id)}
            className="mt-3 pt-3 border-top border-secondary d-grid gap-2"
          >
            <div>
              <label className="form-label small mb-1">Название</label>
              <input
                type="text"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                value={editDraft.title}
                onChange={(e) =>
                  setEditDraft({ ...editDraft, title: e.target.value })
                }
              />
            </div>

            <div className="row g-2">
              <div className="col-12 col-sm-4">
                <label className="form-label small mb-1">Дата</label>
                <input
                  type="date"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                  value={editDraft.game_date}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, game_date: e.target.value })
                  }
                />
              </div>
              <div className="col-6 col-sm-4">
                <label className="form-label small mb-1">Начало</label>
                <input
                  type="time"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                  value={editDraft.start_time}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, start_time: e.target.value })
                  }
                />
              </div>
              <div className="col-6 col-sm-4">
                <label className="form-label small mb-1">Окончание</label>
                <input
                  type="time"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                  value={editDraft.end_time}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, end_time: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="row g-2">
              <div className="col-6 col-sm-4">
                <label className="form-label small mb-1">Лимит игроков</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                  value={editDraft.player_limit}
                  onChange={(e) =>
                    setEditDraft({
                      ...editDraft,
                      player_limit: e.target.value,
                    })
                  }
                />
              </div>
              <div className="col-6 col-sm-4">
                <label className="form-label small mb-1">Взнос</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                  value={editDraft.entry_fee}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, entry_fee: e.target.value })
                  }
                />
              </div>
              <div className="col-12 col-sm-4">
                <label className="form-label small mb-1">Статус</label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                  value={editDraft.status}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, status: e.target.value })
                  }
                >
                  <option value="scheduled">Запланирована</option>
                  <option value="live">Идёт матч</option>
                  <option value="completed">Завершена</option>
                  <option value="closed">Закрыта</option>
                  <option value="cancelled">Отменена</option>
                </select>
              </div>
            </div>

            <div className="d-flex justify-content-end gap-2 mt-1">
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary text-uppercase"
                style={RUSSO_ONE_STYLE}
                disabled={isSavingEdit}
                onClick={cancelEditGame}
              >
                Отмена
              </button>
              <button
                type="submit"
                className="btn btn-sm text-uppercase"
                style={PRIMARY_BTN_STYLE}
                disabled={isSavingEdit}
              >
                {isSavingEdit ? 'Сохранение...' : 'Сохранить'}
              </button>
            </div>
          </form>
        )}
      </div>
    );
  };

  return (
    <SubScreen title="Игры и анонсы" onBack={onBack}>
      <div
        data-bs-theme="dark"
        className="text-light"
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {!activeCommunityId && (
          <div className="alert alert-warning py-2 px-3 small">
            Выберите группу в главном меню.
          </div>
        )}

        {editSuccess && (
          <div className="alert alert-success py-2 px-3 small">
            {editSuccess}
          </div>
        )}

        {editError && (
          <div className="alert alert-danger py-2 px-3 small">
            {editError}
          </div>
        )}

        {activeCommunityId && gamesQuery.isLoading && (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-3">
            <span
              className="spinner-border spinner-border-sm"
              style={{ color: ACCENT_COLOR }}
            />
            <span className="small">Загрузка игр и анонсов...</span>
          </div>
        )}

        {activeCommunityId && gamesQuery.error && (
          <div className="alert alert-danger py-2 px-3 small">
            <div>{gamesQuery.error.message}</div>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger text-uppercase mt-2"
              style={RUSSO_ONE_STYLE}
              onClick={() => gamesQuery.refetch()}
            >
              Повторить
            </button>
          </div>
        )}

        {activeCommunityId &&
          !gamesQuery.isLoading &&
          !gamesQuery.error &&
          games.length === 0 && (
            <div className="card bg-body-tertiary border-secondary-subtle rounded-3">
              <div className="card-body py-3 text-center small text-body-secondary">
                Игр и анонсов в группе пока нет.
              </div>
            </div>
          )}

        {activeCommunityId &&
          !gamesQuery.isLoading &&
          !gamesQuery.error &&
          games.length > 0 && (
            <>
              <div
                className="btn-group w-100 mb-3"
                role="group"
                aria-label="Фильтр игр по статусу"
              >
                <button
                  type="button"
                  className="btn btn-sm text-uppercase"
                  style={
                    statusFilter === 'all'
                      ? PRIMARY_BTN_STYLE
                      : {
                          ...RUSSO_ONE_STYLE,
                          backgroundColor: '#1e2024',
                          borderColor: '#6c757d',
                          color: '#f8f9fa',
                        }
                  }
                  onClick={() => setStatusFilter('all')}
                >
                  Все ({games.length})
                </button>
                <button
                  type="button"
                  className="btn btn-sm text-uppercase"
                  style={
                    statusFilter === 'active'
                      ? PRIMARY_BTN_STYLE
                      : {
                          ...RUSSO_ONE_STYLE,
                          backgroundColor: '#1e2024',
                          borderColor: '#6c757d',
                          color: '#f8f9fa',
                        }
                  }
                  onClick={() => setStatusFilter('active')}
                >
                  Активные ({activeGames.length})
                </button>
                <button
                  type="button"
                  className="btn btn-sm text-uppercase"
                  style={
                    statusFilter === 'closed'
                      ? PRIMARY_BTN_STYLE
                      : {
                          ...RUSSO_ONE_STYLE,
                          backgroundColor: '#1e2024',
                          borderColor: '#6c757d',
                          color: '#f8f9fa',
                        }
                  }
                  onClick={() => setStatusFilter('closed')}
                >
                  Завершённые ({closedGames.length})
                </button>
              </div>

              {visibleGames.length === 0 ? (
                <div className="card bg-body-tertiary border-secondary-subtle rounded-3">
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
                      <div
                        className="small text-uppercase mb-2"
                        style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
                      >
                        Незавершённые ({activeGames.length})
                      </div>
                      <div className="d-grid gap-2">
                        {activeGames.map(renderGameCard)}
                      </div>
                    </div>
                  )}
                  {closedGames.length > 0 && (
                    <div>
                      <div
                        className="small text-uppercase text-body-secondary mb-2"
                        style={RUSSO_ONE_STYLE}
                      >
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
