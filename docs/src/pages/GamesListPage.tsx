import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SubScreen } from "../components/SubScreen";
import {
  ensureSessionToken,
  getSelectedCommunityId,
  getSessionToken,
} from "../features/auth/session-store";
import {
  fetchCommunityGames,
  type GameSummaryItem,
} from "../features/match-tracker/match-tracker.api";
import { apiRequest } from "../shared/api/http-client";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../pages/live_match/matchPage.types";
import { GameStartCard } from "./GameStartCard";
import { GameStartConfirmModal } from "./GameStartConfirmModal";
import {
  buildGameEditDraft,
  INITIAL_GAME_EDIT_DRAFT,
  isGameFinished,
  isGameReadyToStart,
  isGameStarted,
  resolveRoleAndPermissions,
  type GameEditDraft,
} from "./gamesList.helpers";

interface GamesListPageProps {
  apiBaseUrl?: string;
  communityId?: string | null;
  token?: string;
  userRole?: string | null;
  isAdmin?: boolean;
  isOwner?: boolean;
  onBack: () => void;
  onSelectGame: (game: GameSummaryItem) => void | Promise<void>;
  onOpenLiveGame?: (game: GameSummaryItem) => void | Promise<void>;
}

export const GamesListPage: React.FC<GamesListPageProps> = ({
  apiBaseUrl,
  communityId,
  token,
  userRole,
  isAdmin,
  isOwner,
  onBack,
  onSelectGame,
  onOpenLiveGame,
}) => {
  const queryClient = useQueryClient();
  const activeCommunityId = communityId ?? getSelectedCommunityId();
  const resolvedToken = (token && token.trim()) || getSessionToken() || undefined;

  const { roleLabel, canManage } = useMemo(
    () =>
      resolveRoleAndPermissions({
        communityId: activeCommunityId,
        userRole,
        isAdmin,
        isOwner,
      }),
    [activeCommunityId, userRole, isAdmin, isOwner]
  );

  const [openingGameId, setOpeningGameId] = useState<string | null>(null);
  const [startingGameId, setStartingGameId] = useState<string | null>(null);
  const [pendingStartGame, setPendingStartGame] =
    useState<GameSummaryItem | null>(null);

  const [editingGameId, setEditingGameId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<GameEditDraft>(
    INITIAL_GAME_EDIT_DRAFT
  );
  const [isSavingEdit, setIsSavingEdit] = useState<boolean>(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState<string | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setEditingGameId(null);
    setPendingStartGame(null);
    setEditError(null);
    setEditSuccess(null);
  }, [activeCommunityId]);

  const gamesQuery = useQuery<GameSummaryItem[], Error>({
    queryKey: [
      "match-tracker-games",
      activeCommunityId,
      apiBaseUrl,
      resolvedToken ?? "",
    ],
    queryFn: () =>
      fetchCommunityGames(activeCommunityId!, {
        apiBaseUrl,
        token: resolvedToken,
      }),
    enabled: Boolean(activeCommunityId),
    refetchOnMount: "always",
  });

  const games = gamesQuery.data ?? [];

  const { startedGames, readyToStartGames } = useMemo(() => {
    const started: GameSummaryItem[] = [];
    const ready: GameSummaryItem[] = [];
    for (const item of games) {
      if (isGameStarted(item.status)) {
        started.push(item);
      } else if (!isGameFinished(item.status) && isGameReadyToStart(item.status)) {
        ready.push(item);
      }
    }
    return { startedGames: started, readyToStartGames: ready };
  }, [games]);

  const invalidateGameQueries = async (gameId: string) => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["match-tracker-games", activeCommunityId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["match-workspace", gameId],
      }),
      queryClient.invalidateQueries({ queryKey: ["game-report", gameId] }),
      queryClient.invalidateQueries({
        queryKey: ["signup-game-details", gameId],
      }),
      queryClient.invalidateQueries({ queryKey: ["signup-group-games"] }),
    ]);
    await gamesQuery.refetch();
  };

  const handleOpenLiveGameClick = async (game: GameSummaryItem) => {
    if (!canManage || !isGameStarted(game.status) || openingGameId) return;
    setOpeningGameId(game.id);
    try {
      if (onOpenLiveGame) {
        await onOpenLiveGame(game);
      } else {
        await onSelectGame(game);
      }
    } finally {
      setOpeningGameId(null);
    }
  };

  const handleConfirmStartGame = async () => {
    if (!pendingStartGame || !canManage || startingGameId) return;
    const target = pendingStartGame;
    setStartingGameId(target.id);
    setEditError(null);
    setEditSuccess(null);

    try {
      const sessionToken = resolvedToken || (await ensureSessionToken());
      const encodedGameId = encodeURIComponent(target.id.trim());
      await apiRequest<unknown>(`/games/${encodedGameId}`, {
        method: "PATCH",
        apiBaseUrl,
        token: sessionToken,
        body: { status: "live" },
      });

      setPendingStartGame(null);
      setEditSuccess(`Игра «${target.title || target.game_date}» запущена`);
      await invalidateGameQueries(target.id);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "Не удалось запустить игру"
      );
    } finally {
      setStartingGameId(null);
    }
  };

  const startEditGame = (game: GameSummaryItem) => {
    setEditError(null);
    setEditSuccess(null);
    setEditingGameId(game.id);
    setEditDraft(buildGameEditDraft(game));
  };

  const cancelEditGame = () => {
    setEditingGameId(null);
    setEditError(null);
  };

  const handleSaveGameEdit = async (e: React.FormEvent, gameId: string) => {
    e.preventDefault();
    if (isSavingEdit || !canManage) return;

    const cleanDate = editDraft.game_date.trim();
    if (!cleanDate) {
      setEditError("Укажите дату игрового дня.");
      return;
    }

    setIsSavingEdit(true);
    setEditError(null);
    setEditSuccess(null);

    const payload = {
      title: editDraft.title.trim() || `Игра ${cleanDate}`,
      game_date: cleanDate,
      start_time: editDraft.start_time || "19:00",
      end_time: editDraft.end_time || "22:00",
      player_limit: Math.max(
        1,
        Math.min(100, Number(editDraft.player_limit) || 18)
      ),
      entry_fee: Math.max(0, Number(editDraft.entry_fee) || 0),
      status: editDraft.status || "scheduled",
    };

    try {
      const sessionToken = resolvedToken || (await ensureSessionToken());
      const encodedGameId = encodeURIComponent(gameId.trim());
      await apiRequest<unknown>(`/games/${encodedGameId}`, {
        method: "PATCH",
        apiBaseUrl,
        token: sessionToken,
        body: payload,
      });

      setEditingGameId(null);
      setEditSuccess("Игровой день обновлён");
      await invalidateGameQueries(gameId);
    } catch (err) {
      setEditError(
        err instanceof Error
          ? err.message
          : "Не удалось сохранить изменения игры"
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  return (
    <SubScreen title="Игры" onBack={onBack}>
      <div
        data-bs-theme="dark"
        className="text-light"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3 px-1">
          <span className="small text-body-secondary">Ваши права:</span>
          <span
            className="badge border text-uppercase"
            style={{
              ...RUSSO_ONE_STYLE,
              backgroundColor: canManage ? ACCENT_COLOR : DARK_INK_COLOR,
              borderColor: canManage ? DARK_INK_COLOR : "#6c757d",
              color: canManage ? DARK_INK_COLOR : ACCENT_COLOR,
            }}
          >
            {roleLabel}
          </span>
        </div>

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
          <div className="alert alert-danger py-2 px-3 small">{editError}</div>
        )}

        {activeCommunityId && gamesQuery.isLoading && (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-3">
            <span
              className="spinner-border spinner-border-sm"
              style={{ color: ACCENT_COLOR }}
            />
            <span className="small">Загрузка игр...</span>
          </div>
        )}

        {activeCommunityId && gamesQuery.error && (
          <div className="alert alert-danger py-2 px-3 small">
            <div>{gamesQuery.error.message}</div>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger text-uppercase mt-2"
              style={RUSSO_ONE_STYLE}
              onClick={() => void gamesQuery.refetch()}
            >
              Повторить
            </button>
          </div>
        )}

        {activeCommunityId && !gamesQuery.isLoading && !gamesQuery.error && (
          <div className="d-grid gap-3">
            <div>
              <div
                className="small text-uppercase mb-2"
                style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
              >
                Стартованные ({startedGames.length})
              </div>
              {startedGames.length === 0 ? (
                <div className="card bg-body-tertiary border-secondary-subtle rounded-3">
                  <div className="card-body py-2 px-3 small text-body-secondary">
                    Нет стартованных игр.
                  </div>
                </div>
              ) : (
                <div className="d-grid gap-2">
                  {startedGames.map((g) => (
                    <GameStartCard
                      key={g.id}
                      game={g}
                      mode="started"
                      canManage={canManage}
                      isOpening={openingGameId === g.id}
                      isStarting={startingGameId === g.id}
                      isAnyOpening={Boolean(openingGameId)}
                      isAnyStarting={Boolean(startingGameId)}
                      isEditing={editingGameId === g.id}
                      isSavingEdit={isSavingEdit}
                      editDraft={editDraft}
                      onChangeEditDraft={setEditDraft}
                      onOpenLiveGame={(game) => void handleOpenLiveGameClick(game)}
                      onRequestStartGame={setPendingStartGame}
                      onStartEdit={startEditGame}
                      onCancelEdit={cancelEditGame}
                      onSaveEdit={(e, gameId) =>
                        void handleSaveGameEdit(e, gameId)
                      }
                    />
                  ))}
                </div>
              )}
            </div>

            <div>
              <div
                className="small text-uppercase mb-2"
                style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
              >
                Готовые для старта ({readyToStartGames.length})
              </div>
              {readyToStartGames.length === 0 ? (
                <div className="card bg-body-tertiary border-secondary-subtle rounded-3">
                  <div className="card-body py-2 px-3 small text-body-secondary">
                    Нет игр, готовых для старта.
                  </div>
                </div>
              ) : (
                <div className="d-grid gap-2">
                  {readyToStartGames.map((g) => (
                    <GameStartCard
                      key={g.id}
                      game={g}
                      mode="ready"
                      canManage={canManage}
                      isOpening={openingGameId === g.id}
                      isStarting={startingGameId === g.id}
                      isAnyOpening={Boolean(openingGameId)}
                      isAnyStarting={Boolean(startingGameId)}
                      isEditing={editingGameId === g.id}
                      isSavingEdit={isSavingEdit}
                      editDraft={editDraft}
                      onChangeEditDraft={setEditDraft}
                      onOpenLiveGame={(game) => void handleOpenLiveGameClick(game)}
                      onRequestStartGame={setPendingStartGame}
                      onStartEdit={startEditGame}
                      onCancelEdit={cancelEditGame}
                      onSaveEdit={(e, gameId) =>
                        void handleSaveGameEdit(e, gameId)
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {pendingStartGame && canManage && (
          <GameStartConfirmModal
            game={pendingStartGame}
            isStarting={Boolean(startingGameId)}
            onCancel={() => setPendingStartGame(null)}
            onConfirm={() => void handleConfirmStartGame()}
          />
        )}
      </div>
    </SubScreen>
  );
};
