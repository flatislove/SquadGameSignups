import React from "react";
import { useQuery } from "@tanstack/react-query";
import { getSelectedCommunityId, getSessionToken } from "../../features/auth/session-store";
import { getAvailableSignupGames } from "../../features/signups/signups.api";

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

export const SignupGamesList: React.FC<SignupGamesListProps> = ({
  apiBaseUrl,
  communityId,
  token,
  onSelectGame,
}) => {
  const effectiveCommunityId =
    (communityId !== undefined ? communityId : getSelectedCommunityId())?.trim() || "all";
  const effectiveToken = (token && token.trim()) || getSessionToken() || "anon";

  const gamesQuery = useQuery({
    queryKey: ["signup-group-games", effectiveCommunityId, effectiveToken],
    queryFn: () => getAvailableSignupGames(apiBaseUrl, communityId, token),
  });

  const games = ((gamesQuery.data ?? []) as SignupGameItem[]).filter(isGameAvailableForSignup);

  return (
    <div className="container py-3" style={{ fontVariantNumeric: "tabular-nums" }}>
      <div className="d-flex align-items-center justify-content-between mb-3">
        <h4 className="fw-bold mb-0">Игры для записи</h4>
        <span className="badge text-bg-secondary rounded-pill">{games.length}</span>
      </div>

      {gamesQuery.isLoading && (
        <div className="text-body-secondary py-4">Загрузка игр группы...</div>
      )}

      {gamesQuery.isError && (
        <div className="alert alert-danger">{(gamesQuery.error as Error).message}</div>
      )}

      {!gamesQuery.isLoading && !gamesQuery.isError && games.length === 0 && (
        <div className="card bg-body-tertiary border">
          <div className="card-body text-body-secondary">
            Сейчас нет доступных для записи игр в группе.
          </div>
        </div>
      )}

      <div className="d-flex flex-column gap-3">
        {games.map((game) => {
          const confirmedCount =
            typeof game.confirmed_count === "number"
              ? game.confirmed_count
              : Math.min(game.signups_count, game.player_limit);
          const reserveCount =
            typeof game.reserve_count === "number"
              ? game.reserve_count
              : Math.max(0, game.signups_count - game.player_limit);
          const isMainFull = confirmedCount >= game.player_limit;

          return (
            <div
              key={game.id}
              role="button"
              tabIndex={0}
              className="card bg-body-tertiary border shadow-sm"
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
                    <div className="fw-bold fs-6">{game.title || game.community_name}</div>
                    <div className="small text-body-secondary mt-1">
                      {game.community_name} · {game.venue_name}
                    </div>
                  </div>
                  <div className="d-flex flex-column align-items-end gap-1">
                    <span
                      className={`badge rounded-pill ${
                        isMainFull ? "text-bg-warning" : "text-bg-primary"
                      }`}
                    >
                      {confirmedCount}/{game.player_limit}
                    </span>
                    {reserveCount > 0 && (
                      <span className="badge text-bg-secondary rounded-pill">
                        Резерв: +{reserveCount}
                      </span>
                    )}
                  </div>
                </div>

                <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 small fw-semibold mt-2">
                  <span>
                    {game.game_date} · {game.start_time.slice(0, 5)} – {game.end_time.slice(0, 5)} ·{" "}
                    {game.entry_fee}
                  </span>
                  {isMainFull && (
                    <span className="text-warning">Основа набрана — запись в резерв</span>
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
