import React, { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { getSelectedCommunityId, getSessionToken } from "../../features/auth/session-store";
import { getAvailableSignupGames } from "../../features/signups/signups.api";
import { formatGameStatus } from "../../shared/game-status";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";

interface SignupGameItem {
  id: string;
  title?: string | null;
  community_name: string;
  venue_name: string;
  game_date: string;
  start_time: string;
  end_time: string;
  entry_fee: string | number;
  player_limit: number;
  signups_count: number;
  confirmed_count?: number;
  reserve_count?: number;
  status?: string | null;
  is_started?: boolean;
}

interface SignupGamesListProps {
  apiBaseUrl?: string;
  communityId?: string | null;
  token?: string;
  managementMode?: boolean;
  onSelectGame: (gameId: string) => void;
}

const BLOCKED_SIGNUP_STATUSES = new Set([
  "draft",
  "scheduled",
  "live",
  "started",
  "in_progress",
  "finished",
  "closed",
  "cancelled",
  "canceled",
]);

function isGameAvailableForSignup(game: SignupGameItem): boolean {
  if (game.is_started) {
    return false;
  }
  const normalizedStatus = String(game.status ?? "").trim().toLowerCase();
  if (normalizedStatus && BLOCKED_SIGNUP_STATUSES.has(normalizedStatus)) {
    return false;
  }
  return true;
}

function formatShortTime(value?: string | null): string {
  if (!value || typeof value !== "string") return "--:--";
  return value.trim().slice(0, 5) || "--:--";
}

function formatQueryErrorMessage(error: unknown): string {
  if (!error) return "Не удалось загрузить список игр";
  if (error instanceof Error) {
    const raw = error.message.trim();
    if (!raw) return "Не удалось загрузить список игр";
    try {
      const parsed = JSON.parse(raw) as { detail?: unknown; message?: unknown };
      if (typeof parsed.detail === "string" && parsed.detail.trim()) return parsed.detail.trim();
      if (typeof parsed.message === "string" && parsed.message.trim()) return parsed.message.trim();
    } catch {
      // plain text
    }
    return raw;
  }
  return "Не удалось загрузить список игр";
}

export const SignupGamesList: React.FC<SignupGamesListProps> = ({
  apiBaseUrl,
  communityId,
  token,
  managementMode = false,
  onSelectGame,
}) => {
  const effectiveCommunityId =
    (communityId !== undefined ? communityId : getSelectedCommunityId())?.trim() || "all";
  const resolvedToken = (token && token.trim()) || getSessionToken() || undefined;
  const cacheTokenKey = resolvedToken || "anon";

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const gamesQuery = useQuery({
    queryKey: ["signup-group-games", effectiveCommunityId, cacheTokenKey],
    queryFn: () => getAvailableSignupGames(apiBaseUrl, communityId, resolvedToken),
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });

  const rawGames = (gamesQuery.data ?? []) as SignupGameItem[];
  const games = managementMode ? rawGames : rawGames.filter(isGameAvailableForSignup);

  return (
    <div
      data-bs-theme="dark"
      className="container py-3 text-light"
      style={{ fontVariantNumeric: "tabular-nums" }}
    >
      {gamesQuery.isLoading && (
        <div className="text-body-secondary py-4">Загрузка игр группы...</div>
      )}

      {gamesQuery.isError && (
        <div className="alert alert-danger" role="alert">
          {formatQueryErrorMessage(gamesQuery.error)}
        </div>
      )}

      {!gamesQuery.isLoading && !gamesQuery.isError && games.length === 0 && (
        <div className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3">
          <div className="card-body text-body-secondary">
            Сейчас нет доступных для записи игр в группе.
          </div>
        </div>
      )}

      <div className="d-flex flex-column gap-3">
        {games.map((game) => {
          const limit = Math.max(0, Number(game.player_limit) || 0);
          const signupsCount = Math.max(0, Number(game.signups_count) || 0);
          const confirmedCount =
            typeof game.confirmed_count === "number"
              ? game.confirmed_count
              : Math.min(signupsCount, limit);
          const reserveCount =
            typeof game.reserve_count === "number"
              ? game.reserve_count
              : Math.max(0, signupsCount - limit);
          const isMainFull = limit > 0 && confirmedCount >= limit;
          const normalizedStatus = String(game.status ?? "").trim().toLowerCase();
          const hasDistinctTitle =
            Boolean(game.title?.trim()) &&
            game.title?.trim() !== game.community_name?.trim();

          return (
            <div
              key={game.id}
              role="button"
              tabIndex={0}
              className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 shadow-sm"
              onClick={() => onSelectGame(game.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectGame(game.id);
                }
              }}
            >
              <div className="card-body">
                <div className="d-flex justify-content-between align-items-start gap-2">
                  <div>
                    <div
                      className="text-uppercase fs-6"
                      style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
                    >
                      {game.community_name || game.title || "Игра"}
                    </div>
                    <div className="small text-body-secondary mt-1">
                      {hasDistinctTitle ? `${game.title?.trim()} · ` : ""}
                      {game.venue_name}
                    </div>
                  </div>
                  <div className="d-flex flex-column align-items-end gap-1">
                    <span
                      className="badge rounded-pill border"
                      style={{
                        ...RUSSO_ONE_STYLE,
                        backgroundColor: isMainFull ? ACCENT_COLOR : DARK_INK_COLOR,
                        borderColor: isMainFull ? DARK_INK_COLOR : ACCENT_COLOR,
                        color: isMainFull ? DARK_INK_COLOR : ACCENT_COLOR,
                      }}
                    >
                      {confirmedCount}/{limit}
                    </span>
                    {reserveCount > 0 && (
                      <span
                        className="badge rounded-pill border text-uppercase"
                        style={{
                          ...RUSSO_ONE_STYLE,
                          backgroundColor: DARK_INK_COLOR,
                          borderColor: "#6c757d",
                          color: "#e9ecef",
                        }}
                      >
                        Резерв: +{reserveCount}
                      </span>
                    )}
                    {managementMode && normalizedStatus && (
                      <span
                        className="badge border text-uppercase"
                        style={{
                          ...RUSSO_ONE_STYLE,
                          backgroundColor: DARK_INK_COLOR,
                          borderColor: "#6c757d",
                          color: "#adb5bd",
                        }}
                      >
                        {formatGameStatus(normalizedStatus)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 small fw-semibold mt-2">
                  <span>
                    {game.game_date} · {formatShortTime(game.start_time)} –{" "}
                    {formatShortTime(game.end_time)} · {game.entry_fee}
                  </span>
                  {isMainFull && (
                    <span style={{ color: ACCENT_COLOR }}>
                      Основа набрана — запись в резерв
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
