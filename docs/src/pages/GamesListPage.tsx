import React, { useEffect, useMemo, useRef, useState } from "react";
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
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../pages/live_match/matchPage.types";
import { GameStartConfirmModal } from "./GameStartConfirmModal";
import {
  isGameFinished,
  isGameReadyToStart,
  isGameStarted,
  resolveRoleAndPermissions,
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

const LIVE_PULSE_STYLE_ID = "games-list-live-pulse-keyframes";

function ensureLivePulseAnimation(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(LIVE_PULSE_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = LIVE_PULSE_STYLE_ID;
  style.textContent = `
    @keyframes liveDotPulse {
      0%, 100% {
        opacity: 1;
        transform: scale(1);
      }
      50% {
        opacity: 0.25;
        transform: scale(0.78);
      }
    }
    .live-dot-blink {
      animation: liveDotPulse 1.15s ease-in-out infinite;
      transform-origin: center;
    }
  `;
  document.head.appendChild(style);
}

interface GameRowItemProps {
  game: GameSummaryItem;
  mode: "started" | "ready";
  disabled: boolean;
  isBusy: boolean;
  onSelect: (game: GameSummaryItem) => void;
}

const GameRowItem: React.FC<GameRowItemProps> = ({
  game,
  mode,
  disabled,
  isBusy,
  onSelect,
}) => {
  const titleText = game.title?.trim() || `Игра от ${game.game_date}`;
  const metaParts: string[] = [];
  if (game.game_date) metaParts.push(game.game_date);
  if (game.start_time) {
    metaParts.push(
      game.end_time ? `${game.start_time}–${game.end_time}` : game.start_time
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onSelect(game)}
      className="card bg-body-tertiary border-secondary-subtle rounded-3 text-start text-light p-0 w-100"
      style={{
        cursor: disabled ? "default" : "pointer",
        opacity: disabled && !isBusy ? 0.65 : 1,
      }}
    >
      <div className="card-body py-2 px-3 d-flex align-items-center justify-content-between gap-3">
        <div className="min-w-0 flex-grow-1">
          <div className="fw-semibold text-truncate">{titleText}</div>
          {metaParts.length > 0 && (
            <div className="small text-body-secondary text-truncate">
              {metaParts.join(" · ")}
            </div>
          )}
        </div>

        <div
          className="d-inline-flex align-items-center justify-content-center flex-shrink-0"
          style={{ width: "24px", height: "24px" }}
        >
          {isBusy ? (
            <span
              className="spinner-border spinner-border-sm text-light"
              role="status"
              aria-hidden="true"
            />
          ) : mode === "started" ? (
            <svg
              width="14"
              height="14"
              viewBox="0 0 14 14"
              aria-label="Игра идёт"
              role="img"
            >
              <circle
                cx="7"
                cy="7"
                r="5.5"
                fill="#ef4444"
                className="live-dot-blink"
              />
            </svg>
          ) : (
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#ffffff"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="flex-shrink-0"
              aria-label="Открыть игру"
              role="img"
            >
              <polyline points="9 18 15 12 9 6" />
            </svg>
          )}
        </div>
      </div>
    </button>
  );
};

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

  const { canManage } = useMemo(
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
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    ensureRussoOneFontLoaded();
    ensureLivePulseAnimation();
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setPendingStartGame(null);
    setActionError(null);
    setActionSuccess(null);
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
    const invalidations: Array<Promise<unknown>> = [
      queryClient.invalidateQueries({ queryKey: ["match-workspace", gameId] }),
      queryClient.invalidateQueries({ queryKey: ["game-report", gameId] }),
      queryClient.invalidateQueries({
        queryKey: ["signup-game-details", gameId],
      }),
      queryClient.invalidateQueries({ queryKey: ["signup-group-games"] }),
    ];
    if (activeCommunityId) {
      invalidations.push(
        queryClient.invalidateQueries({
          queryKey: ["match-tracker-games", activeCommunityId],
        })
      );
    }
    await Promise.all(invalidations);
    await gamesQuery.refetch();
  };

  const handleOpenLiveGameClick = async (game: GameSummaryItem) => {
    if (!isGameStarted(game.status) || openingGameId || startingGameId) return;
    setOpeningGameId(game.id);
    try {
      if (onOpenLiveGame) {
        await onOpenLiveGame(game);
      } else {
        await onSelectGame(game);
      }
    } finally {
      if (isMountedRef.current) {
        setOpeningGameId(null);
      }
    }
  };

  const handleConfirmStartGame = async () => {
    if (!pendingStartGame || !canManage || startingGameId) return;
    const target = pendingStartGame;
    setStartingGameId(target.id);
    setActionError(null);
    setActionSuccess(null);

    try {
      const sessionToken = resolvedToken || (await ensureSessionToken());
      const encodedGameId = encodeURIComponent(target.id.trim());
      await apiRequest<unknown>(`/games/${encodedGameId}`, {
        method: "PATCH",
        apiBaseUrl,
        token: sessionToken,
        body: { status: "live" },
      });

      if (!isMountedRef.current) return;
      setPendingStartGame(null);
      setActionSuccess(`Игра «${target.title || target.game_date}» запущена`);
      await invalidateGameQueries(target.id);
    } catch (err) {
      if (!isMountedRef.current) return;
      setActionError(
        err instanceof Error ? err.message : "Не удалось запустить игру"
      );
    } finally {
      if (isMountedRef.current) {
        setStartingGameId(null);
      }
    }
  };

  const isAnyActionInProgress = Boolean(openingGameId || startingGameId);

  return (
    <SubScreen title="Игры" onBack={onBack}>
      <div
        data-bs-theme="dark"
        className="text-light"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {!activeCommunityId && (
          <div className="alert alert-warning py-2 px-3 small">
            Выберите группу в главном меню.
          </div>
        )}

        {actionSuccess && (
          <div className="alert alert-success py-2 px-3 small">
            {actionSuccess}
          </div>
        )}

        {actionError && (
          <div className="alert alert-danger py-2 px-3 small">{actionError}</div>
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
                Live ({startedGames.length})
              </div>
              {startedGames.length === 0 ? (
                <div className="card bg-body-tertiary border-secondary-subtle rounded-3">
                  <div className="card-body py-2 px-3 small text-body-secondary">
                    Нет Live-игр.
                  </div>
                </div>
              ) : (
                <div className="d-grid gap-2">
                  {startedGames.map((g) => (
                    <GameRowItem
                      key={g.id}
                      game={g}
                      mode="started"
                      disabled={isAnyActionInProgress}
                      isBusy={openingGameId === g.id}
                      onSelect={(game) => void handleOpenLiveGameClick(game)}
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
                Открытые ({readyToStartGames.length})
              </div>
              {readyToStartGames.length === 0 ? (
                <div className="card bg-body-tertiary border-secondary-subtle rounded-3">
                  <div className="card-body py-2 px-3 small text-body-secondary">
                    Нет открытых игр.
                  </div>
                </div>
              ) : (
                <div className="d-grid gap-2">
                  {readyToStartGames.map((g) => (
                    <GameRowItem
                      key={g.id}
                      game={g}
                      mode="ready"
                      disabled={!canManage || isAnyActionInProgress}
                      isBusy={startingGameId === g.id}
                      onSelect={(game) => setPendingStartGame(game)}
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
