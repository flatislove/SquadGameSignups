import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { UserCommunity } from "../../features/communities/communities.api";
import type { GameSummaryItem } from "../../features/match-tracker/match-tracker.api";
import { fetchCommunityGames } from "../../features/match-tracker/match-tracker.api";
import { SubScreen } from "../../components/SubScreen";
import {
  getSelectedCommunityId,
  getSessionToken,
} from "../../features/auth/session-store";
import {
  formatGameStatus,
  isClosedGameStatus,
} from "../../shared/game-status";
import { buildApiUrl, useSignupSession } from "../../app/providers";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";

interface ManagementGamesPageProps {
  community: UserCommunity;
  token?: string | null;
  apiBaseUrl?: string;
  onBack: () => void;
  onSelectGame?: (gameId: string) => void;
}

function resolveAuthToken(explicitToken?: string | null): string {
  if (explicitToken && explicitToken.trim()) {
    return explicitToken.trim();
  }
  const sessionToken = getSessionToken();
  if (sessionToken) {
    return sessionToken.trim();
  }
  for (const storage of [window.sessionStorage, window.localStorage]) {
    for (const key of [
      "squad_session_token",
      "auth_token",
      "access_token",
      "token",
      "initData",
    ]) {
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
  token,
  apiBaseUrl,
  onBack,
  onSelectGame,
}) => {
  const queryClient = useQueryClient();
  const { apiBaseUrl: sessionApiBaseUrl } = useSignupSession();
  const effectiveBaseUrl = (apiBaseUrl || sessionApiBaseUrl || "")
    .trim()
    .replace(/\/+$/, "");
  const communityId = String(community.id || getSelectedCommunityId() || "");
  const effectiveToken = resolveAuthToken(token);

  const [confirmCloseGameId, setConfirmCloseGameId] = useState<string | null>(
    null
  );
  const [closingGameId, setClosingGameId] = useState<string | null>(null);
  const [closeError, setCloseError] = useState<{
    gameId: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setConfirmCloseGameId(null);
    setClosingGameId(null);
    setCloseError(null);
  }, [communityId]);

  const gamesQuery = useQuery<GameSummaryItem[], Error>({
    queryKey: [
      "management-games",
      communityId,
      effectiveBaseUrl,
      effectiveToken,
    ],
    queryFn: () =>
      fetchCommunityGames(communityId, {
        ...(effectiveBaseUrl ? { apiBaseUrl: effectiveBaseUrl } : {}),
        ...(effectiveToken ? { token: effectiveToken } : {}),
      }),
    enabled: Boolean(communityId),
    refetchOnMount: "always",
  });

  const games = gamesQuery.data ?? [];
  const loadError = gamesQuery.error ?? null;

  const unfinishedGames = useMemo(
    () =>
      [...games]
        .filter((g) => !isClosedGameStatus(g.status))
        .sort(gameComparator),
    [games]
  );
  const finishedGames = useMemo(
    () =>
      [...games].filter((g) => isClosedGameStatus(g.status)).sort(gameComparator),
    [games]
  );

  const closeGame = async (game: GameSummaryItem) => {
    if (closingGameId) return;
    setClosingGameId(game.id);
    setCloseError(null);
    const authToken = resolveAuthToken(token);
    const encodedGameId = encodeURIComponent(game.id.trim());
    try {
      const res = await fetch(
        buildApiUrl(effectiveBaseUrl, `/games/${encodedGameId}`),
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({ status: "closed" }),
        }
      );
      if (!res.ok) {
        throw new Error(`Ошибка закрытия игры (${res.status})`);
      }
      setConfirmCloseGameId((prev) => (prev === game.id ? null : prev));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["match-workspace", game.id] }),
        queryClient.invalidateQueries({ queryKey: ["game-report", game.id] }),
        queryClient.invalidateQueries({
          queryKey: ["signup-game-details", game.id],
        }),
      ]);
      await gamesQuery.refetch();
    } catch (err) {
      setCloseError({
        gameId: game.id,
        message:
          err instanceof Error ? err.message : "Не удалось закрыть игру",
      });
    } finally {
      setClosingGameId((prev) => (prev === game.id ? null : prev));
    }
  };

  const renderUnfinishedGameCard = (g: GameSummaryItem) => {
    const isClosing = closingGameId === g.id;
    const isConfirming = confirmCloseGameId === g.id;
    const isDisabled = Boolean(closingGameId);
    const titleText = g.title || `Игра ${g.game_date}`;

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
        className={`card bg-dark text-light border border-secondary-subtle rounded-3 ${
          isClosing ? "opacity-75" : ""
        }`}
        style={{ cursor: isDisabled ? "default" : "pointer" }}
      >
        <div className="card-body p-3">
          <div className="d-flex justify-content-between align-items-start gap-2">
            <div className="min-w-0 flex-grow-1">
              <div
                className="text-uppercase text-truncate"
                style={RUSSO_ONE_STYLE}
              >
                {titleText}
              </div>
              <div
                className="small text-body-secondary mt-1"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {g.game_date} · {formatTimeRange(g.start_time, g.end_time)}
              </div>
              <div
                className="small mt-1"
                style={{
                  ...RUSSO_ONE_STYLE,
                  color: ACCENT_COLOR,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {renderCounter(g)}
              </div>
            </div>
            <div className="d-flex flex-column align-items-end gap-2 flex-shrink-0">
              <span style={statusBadgeStyle(g.status)}>
                {formatGameStatus(g.status)}
              </span>
              <button
                type="button"
                disabled={isDisabled || !effectiveToken}
                aria-label="Закрыть игру"
                aria-expanded={isConfirming}
                title="Закрыть игру"
                onClick={(e) => {
                  e.stopPropagation();
                  setCloseError(null);
                  setConfirmCloseGameId((prev) => (prev === g.id ? null : g.id));
                }}
                className="btn btn-sm d-inline-flex align-items-center justify-content-center p-0"
                style={{
                  ...PRIMARY_BTN_STYLE,
                  width: "32px",
                  height: "32px",
                }}
              >
                {isClosing ? (
                  <span
                    className="spinner-border spinner-border-sm"
                    role="status"
                    aria-hidden="true"
                  />
                ) : (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ color: DARK_INK_COLOR }}
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <path d="m15 9-6 6" />
                    <path d="m9 9 6 6" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          {isConfirming && (
            <div
              role="group"
              aria-label={`Подтверждение закрытия игры ${titleText}`}
              className="mt-2 pt-2 border-top border-secondary-subtle d-flex align-items-center justify-content-between gap-2 flex-wrap"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="small text-warning">
                Закрыть игру «{titleText}»?
              </span>
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn btn-sm btn-danger text-uppercase"
                  style={RUSSO_ONE_STYLE}
                  disabled={isDisabled}
                  onClick={() => void closeGame(g)}
                >
                  {isClosing ? "Закрытие..." : "Подтвердить"}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary text-uppercase"
                  style={RUSSO_ONE_STYLE}
                  disabled={isDisabled}
                  onClick={() => setConfirmCloseGameId(null)}
                >
                  Отмена
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderFinishedGameCard = (g: GameSummaryItem) => {
    const isDisabled = Boolean(closingGameId);
    const titleText = g.title || `Игра ${g.game_date}`;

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
        className={`card bg-dark text-light border border-secondary-subtle rounded-3 ${
          isClosedGameStatus(g.status) ? "opacity-75" : ""
        }`}
        style={{ cursor: isDisabled ? "default" : "pointer" }}
      >
        <div className="card-body p-3">
          <div className="d-flex justify-content-between align-items-start gap-2">
            <div className="min-w-0 flex-grow-1">
              <div
                className="fs-6 text-uppercase text-truncate"
                style={RUSSO_ONE_STYLE}
              >
                {titleText}
              </div>
              <div
                className="small text-body-secondary mt-1"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {g.game_date} · {formatTimeRange(g.start_time, g.end_time)}
              </div>
              <div
                className="small mt-1"
                style={{
                  ...RUSSO_ONE_STYLE,
                  color: ACCENT_COLOR,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {renderCounter(g)}
              </div>
            </div>
            <div className="d-flex flex-column align-items-end gap-1 flex-shrink-0">
              <span style={statusBadgeStyle(g.status)}>
                {formatGameStatus(g.status)}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <SubScreen title="Игры" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light">
        {gamesQuery.isLoading ? (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-3">
            <span
              className="spinner-border spinner-border-sm"
              style={{ color: ACCENT_COLOR }}
            />
            <span className="small">Загрузка игр сообщества...</span>
          </div>
        ) : loadError ? (
          <div className="alert alert-danger py-2 px-3 small">
            {loadError.message}
            <button
              type="button"
              className="btn btn-sm text-uppercase mt-2"
              style={PRIMARY_BTN_STYLE}
              onClick={() => void gamesQuery.refetch()}
            >
              Повторить
            </button>
          </div>
        ) : (
          <>
            {unfinishedGames.length > 0 && (
              <div className="card bg-body-tertiary border border-secondary-subtle rounded-3 mb-4">
                <div className="card-body py-2">
                  <div
                    className="small text-uppercase text-body-secondary mb-2"
                    style={{
                      ...RUSSO_ONE_STYLE,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    Незавершённые игры ({unfinishedGames.length})
                  </div>
                  {closeError && (
                    <div
                      className="alert alert-danger py-2 px-3 small mb-2 d-flex justify-content-between align-items-center gap-2"
                      role="alert"
                    >
                      <span>{closeError.message}</span>
                      <button
                        type="button"
                        className="btn btn-sm text-uppercase flex-shrink-0"
                        style={PRIMARY_BTN_STYLE}
                        onClick={() => setCloseError(null)}
                      >
                        Закрыть
                      </button>
                    </div>
                  )}
                  {groupByDate(unfinishedGames).map(([date, items]) => (
                    <div key={date} className="mb-3">
                      <div
                        className="small text-body-secondary mb-2"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {formatDateLabel(date) || date}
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
              <div className="card bg-body-tertiary border border-secondary-subtle rounded-3">
                <div className="card-body py-2">
                  <div
                    className="small text-uppercase text-body-secondary mb-2"
                    style={{
                      ...RUSSO_ONE_STYLE,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    Завершённые игры ({finishedGames.length})
                  </div>
                  {groupByDate(finishedGames).map(([date, items]) => (
                    <div key={date} className="mb-3">
                      <div
                        className="small text-body-secondary mb-2"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {formatDateLabel(date) || date}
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
              <div className="card bg-body-tertiary border border-secondary-subtle rounded-3">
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

function statusBadgeStyle(status: string | null | undefined): React.CSSProperties {
  const closed = isClosedGameStatus(status);
  return {
    ...RUSSO_ONE_STYLE,
    display: "inline-block",
    padding: "0.25rem 0.5rem",
    borderRadius: "0.375rem",
    fontSize: "0.75rem",
    lineHeight: 1,
    textTransform: "uppercase",
    backgroundColor: closed ? DARK_INK_COLOR : ACCENT_COLOR,
    border: `1px solid ${closed ? "#6c757d" : DARK_INK_COLOR}`,
    color: closed ? "#adb5bd" : DARK_INK_COLOR,
  };
}

function renderCounter(g: GameSummaryItem): string {
  const reserve = g.reserve_count > 0 ? ` · Резерв: ${g.reserve_count}` : "";
  return `Записано: ${g.confirmed_count}/${g.player_limit}${reserve}`;
}
