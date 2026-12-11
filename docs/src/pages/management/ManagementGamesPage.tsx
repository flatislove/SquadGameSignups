import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { UserCommunity } from "../../features/communities/communities.api";
import type { GameSummaryItem } from "../../features/match-tracker/match-tracker.api";
import { fetchCommunityGames } from "../../features/match-tracker/match-tracker.api";
import { SubScreen } from "../../components/SubScreen";
import { getSelectedCommunityId } from "../../features/auth/session-store";
import {
  formatGameStatus,
  isClosedGameStatus,
} from "../../shared/game-status";
import { buildApiUrl, useSignupSession } from "../../app/providers";

interface ManagementGamesPageProps {
  community: UserCommunity;
  apiBaseUrl?: string;
  onBack: () => void;
  onSelectGame?: (gameId: string) => void;
}

function resolveAuthToken(): string {
  for (const storage of [window.sessionStorage, window.localStorage]) {
    for (const key of ["squad_session_token", "auth_token", "access_token", "token", "initData"]) {
      try {
        const val = storage.getItem(key);
        if (val && val.trim()) {
          return val.trim();
        }
      } catch {
        // Ignore storage errors
      }
    }
  }
  const tgInitData = (
    window as unknown as { Telegram?: { WebApp?: { initData?: string } } }
  ).Telegram?.WebApp?.initData;
  return tgInitData && tgInitData.trim() ? tgInitData.trim() : "";
}

function formatDateLabel(gameDate: string): string {
  if (!gameDate) return "";
  const d = new Date(gameDate + "T00:00:00");
  if (Number.isNaN(d.getTime())) return gameDate;
  const options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  };
  return d.toLocaleDateString("ru-RU", options);
}

function formatTimeRange(startTime: string, endTime: string): string {
  const start = startTime ? startTime.slice(0, 5) : "--:--";
  const end = endTime ? endTime.slice(0, 5) : "--:--";
  return `${start}–${end}`;
}

export const ManagementGamesPage: React.FC<ManagementGamesPageProps> = ({
  community,
  apiBaseUrl,
  onBack,
  onSelectGame,
}) => {
  const { apiBaseUrl: sessionApiBaseUrl } = useSignupSession();
  const effectiveBaseUrl = apiBaseUrl || sessionApiBaseUrl;
  const communityId = String(community.id || getSelectedCommunityId() || "");
  const [closingGameId, setClosingGameId] = useState<string | null>(null);
  const [closeError, setCloseError] = useState<{
    gameId: string;
    message: string;
  } | null>(null);

  const gamesQuery = useQuery<GameSummaryItem[], Error>({
    queryKey: ["management-games", communityId, effectiveBaseUrl],
    queryFn: () => fetchCommunityGames(communityId),
    enabled: Boolean(communityId),
    refetchOnMount: "always",
  });

  const games = gamesQuery.data ?? [];
  const loadError = gamesQuery.error ?? null;

  const unfinishedGames = useMemo(
    () => [...games].filter((g) => !isClosedGameStatus(g.status)).sort(gameComparator),
    [games]
  );
  const finishedGames = useMemo(
    () => [...games].filter((g) => isClosedGameStatus(g.status)).sort(gameComparator),
    [games]
  );

  const closeGame = async (game: GameSummaryItem) => {
    if (closingGameId) return;
    setClosingGameId(game.id);
    setCloseError(null);
    const token = resolveAuthToken();
    try {
      const res = await fetch(
        buildApiUrl(effectiveBaseUrl, `/api/games/${game.id}`),
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ status: "closed" }),
        }
      );
      if (!res.ok) {
        throw new Error(`Ошибка закрытия игры (${res.status})`);
      }
      await gamesQuery.refetch();
    } catch (err) {
      setCloseError({
        gameId: game.id,
        message: err instanceof Error ? err.message : "Не удалось закрыть игру",
      });
    } finally {
      setClosingGameId(null);
    }
  };

  const renderUnfinishedGameCard = (g: GameSummaryItem) => {
    const isClosing = closingGameId === g.id;
    const isDisabled = Boolean(closingGameId);
    return (
      <div
        key={g.id}
        role="button"
        tabIndex={isDisabled ? -1 : 0}
        aria-disabled={isDisabled}
        onClick={() => {
          if (!isDisabled) {
            onSelectGame?.(g.id);
          }
        }}
        onKeyDown={(e) => {
          if (!isDisabled && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onSelectGame?.(g.id);
          }
        }}
        className={`card bg-body-tertiary text-light border border-secondary-subtle ${
          isClosing ? "opacity-70" : ""
        }`}
      >
        <div className="card-body p-3">
          <div className="d-flex justify-content-between align-items-start gap-2">
            <div>
              <div className="fw-semibold">
                {g.title || `Игра ${g.game_date}`}
              </div>
              <div className="small text-body-secondary mt-1">
                {g.game_date} · {formatTimeRange(g.start_time, g.end_time)}
              </div>
              <div className="small text-info mt-1">{renderCounter(g)}</div>
            </div>
            <div className="d-flex flex-column align-items-end gap-1">
              <span className={statusBadgeClass(g.status)}>
                {formatGameStatus(g.status)}
              </span>
              <button
                type="button"
                disabled={isClosing || Boolean(closingGameId)}
                onClick={(e) => {
                  e.stopPropagation();
                  void closeGame(g);
                }}
                className="btn btn-sm btn-outline-danger"
              >
                {isClosing ? "Закрытие..." : "Закрыть игру"}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderFinishedGameCard = (g: GameSummaryItem) => {
    const isDisabled = Boolean(closingGameId);
    return (
      <button
        key={g.id}
        type="button"
        disabled={isDisabled}
        onClick={() => void onSelectGame?.(g.id)}
        className={`btn card bg-body-tertiary text-light border border-secondary-subtle text-start p-3 ${
          isClosedGameStatus(g.status) ? "opacity-75" : ""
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
            <div className="small text-info mt-1">{renderCounter(g)}</div>
          </div>
          <div className="d-flex flex-column align-items-end gap-1">
            <span className={statusBadgeClass(g.status)}>
              {formatGameStatus(g.status)}
            </span>
          </div>
        </div>
      </button>
    );
  };

  return (
    <SubScreen title="Игры" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light">
        <div className="small text-body-secondary mb-3">
          Редактирование игр и активностей ·{" "}
          <span className="text-info fw-semibold">{community.title}</span>
        </div>

        {gamesQuery.isLoading ? (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-3">
            <span className="spinner-border spinner-border-sm text-info" />
            <span className="small">Загрузка игр сообщества...</span>
          </div>
        ) : loadError ? (
          <div className="alert alert-danger py-2 px-3 small">
            {loadError.message}
            <button
              type="button"
              className="btn btn-sm btn-outline-danger mt-2"
              onClick={() => void gamesQuery.refetch()}
            >
              Повторить
            </button>
          </div>
        ) : (
          <>
            {unfinishedGames.length > 0 && (
              <div className="card bg-body-tertiary border-secondary-subtle mb-4">
                <div className="card-body py-2">
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <div className="small text-uppercase text-body-secondary fw-semibold">
                      Незавершённые игры ({unfinishedGames.length})
                    </div>
                    {closeError && (
                      <div className="alert alert-danger py-2 px-3 small mb-0">
                        {closeError.message}
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger ms-2"
                          onClick={() => setCloseError(null)}
                        >
                          Закрыть
                        </button>
                      </div>
                    )}
                  </div>
                  {groupByDate(unfinishedGames).map(([date, items]) => (
                    <div key={date} className="mb-3">
                      <div className="small text-body-secondary mb-2">
                        {formatDateLabel(date)}
                      </div>
                      <div className="d-grid gap-2">
                        {items.map(renderUnfinishedGameCard)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {finishedGames.length > 0 && (
              <div className="card bg-body-tertiary border-secondary-subtle">
                <div className="card-body py-2">
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <div className="small text-uppercase text-body-secondary fw-semibold">
                      Завершённые игры ({finishedGames.length})
                    </div>
                  </div>
                  {groupByDate(finishedGames).map(([date, items]) => (
                    <div key={date} className="mb-3">
                      <div className="small text-body-secondary mb-2">
                        {formatDateLabel(date)}
                      </div>
                      <div className="d-grid gap-2">
                        {items.map(renderFinishedGameCard)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {unfinishedGames.length === 0 && finishedGames.length === 0 && (
              <div className="card bg-body-tertiary border-secondary-subtle">
                <div className="card-body py-3 text-center small text-body-secondary">
                  Игр в сообществе пока нет.
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </SubScreen>
  );
};

function gameComparator(a: GameSummaryItem, b: GameSummaryItem): number {
  if (a.game_date !== b.game_date) {
    return a.game_date.localeCompare(b.game_date);
  }
  return (a.start_time ?? "").localeCompare(b.start_time ?? "");
}

function groupByDate(
  items: GameSummaryItem[]
): [string, GameSummaryItem[]][] {
  const map = new Map<string, GameSummaryItem[]>();
  for (const item of items) {
    const bucket = map.get(item.game_date) ?? [];
    bucket.push(item);
    map.set(item.game_date, bucket);
  }
  return [...map.entries()].sort(([dateA], [dateB]) =>
    dateA.localeCompare(dateB)
  );
}

function statusBadgeClass(status: string | null | undefined): string {
  const closed = isClosedGameStatus(status);
  return closed
    ? "badge text-bg-dark border border-secondary-subtle"
    : "badge text-bg-secondary";
}

function renderCounter(g: GameSummaryItem): string {
  const reserve = g.reserve_count > 0 ? ` · Резерв: ${g.reserve_count}` : "";
  return `Записано: ${g.confirmed_count}/${g.player_limit}${reserve}`;
}
