import React, { useCallback, useEffect, useRef, useState } from "react";

import { getSessionToken } from "../../features/auth/session-store";
import type { UserCommunity } from "../../features/communities/communities.api";
import type { MatchWorkspaceResponse } from "../../features/match-tracker/match-tracker.api";
import { GameReportDetailsPage } from "./GameReportDetailsPage";
import type {
  PersonalReportStats,
  ReportGameSummary,
  ReportsOverviewData,
} from "./reports.types";

export interface ReportsPageProps {
  community: UserCommunity;
  apiBaseUrl?: string;
  token?: string | null;
  activeGameId?: string | null;
  activeWorkspace?: MatchWorkspaceResponse;
  onBack: () => void;
}

interface LiveMatchBannerInfo {
  gameId: string;
  opponent: string;
  link: string;
}

function normalizeReportsOverview(raw: Record<string, unknown>): ReportsOverviewData {
  const statsRaw = (raw.personal_stats ??
    raw.personalStats ??
    raw.stats ??
    {}) as Record<string, unknown>;

  const gamesCount =
    Number(statsRaw.games_count ?? statsRaw.gamesCount ?? statsRaw.days_count ?? 0) ||
    0;
  const rawWinRate =
    Number(statsRaw.win_rate ?? statsRaw.winRate ?? statsRaw.winrate ?? 0) || 0;
  const winRate = rawWinRate > 0 && rawWinRate <= 1 ? rawWinRate * 100 : rawWinRate;
  const lastVisitRaw =
    statsRaw.last_visit_date ?? statsRaw.lastVisitDate ?? statsRaw.last_visit ?? null;

  const personalStats: PersonalReportStats = {
    gamesCount,
    winRate,
    lastVisitDate: typeof lastVisitRaw === "string" && lastVisitRaw ? lastVisitRaw : null,
  };

  const gamesListRaw = Array.isArray(raw.games)
    ? raw.games
    : Array.isArray(raw.items)
      ? raw.items
      : [];

  const games: ReportGameSummary[] = gamesListRaw.map((item: unknown, idx: number) => {
    const g = (item ?? {}) as Record<string, unknown>;
    const gameDate = String(g.game_date ?? g.gameDate ?? g.date ?? "");
    const liveTableRaw = g.live_table_url ?? g.liveTableUrl ?? null;
    return {
      id: String(g.id ?? g.game_id ?? idx),
      title: String(g.title ?? (gameDate ? `Игра ${gameDate}` : `Игра #${idx + 1}`)),
      gameDate,
      startTime: typeof g.start_time === "string" ? g.start_time : undefined,
      endTime: typeof g.end_time === "string" ? g.end_time : undefined,
      status: typeof g.status === "string" ? g.status : undefined,
      participated: Boolean(
        g.participated ?? g.is_participant ?? g.attended ?? g.user_participated ?? false
      ),
      liveTableUrl:
        typeof liveTableRaw === "string" && liveTableRaw.trim() ? liveTableRaw.trim() : null,
    };
  });

  return { personalStats, games };
}

function extractWorkspaceLiveBanner(
  activeGameId: string | null | undefined,
  activeWorkspace: MatchWorkspaceResponse | undefined
): LiveMatchBannerInfo | null {
  if (!activeWorkspace) return null;
  const wsRecord = activeWorkspace as unknown as Record<string, unknown>;
  const tableUrl = String(
    wsRecord.live_table_url ?? wsRecord.liveTableUrl ?? ""
  ).trim();
  const liveMatch = (activeWorkspace.matches ?? []).find(
    (m) => m.match_status !== "finished"
  );
  if (!tableUrl && !liveMatch) return null;

  const teamNameMap = new Map(
    (activeWorkspace.teams ?? []).map((t) => [t.id, t.name])
  );
  const opponent = liveMatch
    ? `${teamNameMap.get(liveMatch.team_a_id) ?? "Команда А"} — ${
        teamNameMap.get(liveMatch.team_b_id) ?? "Команда Б"
      }`
    : "активным составом";
  const resolvedGameId = activeGameId ?? "";
  const link =
    tableUrl ||
    (resolvedGameId
      ? `#/live-match/${encodeURIComponent(resolvedGameId)}`
      : "#/live-match");

  return {
    gameId: resolvedGameId,
    opponent,
    link,
  };
}

export const ReportsPage: React.FC<ReportsPageProps> = ({
  community,
  apiBaseUrl = "",
  token,
  activeGameId,
  activeWorkspace,
  onBack,
}) => {
  const [overview, setOverview] = useState<ReportsOverviewData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [liveMatchInfo, setLiveMatchInfo] = useState<LiveMatchBannerInfo | null>(
    () => extractWorkspaceLiveBanner(activeGameId, activeWorkspace)
  );
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState<number>(0);

  const loadedCommunityIdRef = useRef<string | null>(null);
  const communityId = String(community.id);

  useEffect(() => {
    const wsBanner = extractWorkspaceLiveBanner(activeGameId, activeWorkspace);
    if (wsBanner) {
      setLiveMatchInfo(wsBanner);
    }
  }, [activeGameId, activeWorkspace]);

  const handleRetry = useCallback(() => {
    loadedCommunityIdRef.current = null;
    setReloadTick((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (selectedGameId) return;
    let cancelled = false;
    const isInitialLoad = loadedCommunityIdRef.current !== communityId;

    const loadReports = async () => {
      if (isInitialLoad) {
        setLoading(true);
      }
      setError(null);
      try {
        const base = apiBaseUrl.replace(/\/+$/, "");
        const effectiveToken = token?.trim() || getSessionToken() || undefined;
        const headers: Record<string, string> = {};
        if (effectiveToken) {
          headers.Authorization = `Bearer ${effectiveToken}`;
        }
        const res = await fetch(`${base}/communities/${communityId}/reports`, {
          headers,
        });
        if (!res.ok) {
          throw new Error(`Не удалось загрузить отчёты (${res.status})`);
        }
        const json = (await res.json()) as Record<string, unknown>;
        const payload =
          json.data && typeof json.data === "object"
            ? (json.data as Record<string, unknown>)
            : json;
        if (!cancelled) {
          setOverview(normalizeReportsOverview(payload));
          loadedCommunityIdRef.current = communityId;
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Ошибка загрузки отчётов"
          );
        }
      } finally {
        if (!cancelled && isInitialLoad) {
          setLoading(false);
        }
      }
    };

    void loadReports();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, communityId, reloadTick, selectedGameId, token]);

  useEffect(() => {
    if (selectedGameId) return;
    let cancelled = false;

    const checkLiveMatch = async () => {
      try {
        const base = apiBaseUrl.replace(/\/+$/, "");
        const effectiveToken = token?.trim() || getSessionToken() || undefined;
        const headers: Record<string, string> = {};
        if (effectiveToken) {
          headers.Authorization = `Bearer ${effectiveToken}`;
        }

        const query = new URLSearchParams({ community_id: communityId }).toString();
        const res = await fetch(`${base}/games/live-status?${query}`, { headers });
        if (!res.ok) {
          return;
        }
        const data = (await res.json()) as Record<string, unknown>;
        if (!cancelled && Boolean(data?.inLiveMatch ?? data?.in_live_match)) {
          const gameIdVal = String(
            data.gameId ?? data.game_id ?? activeGameId ?? ""
          );
          const opponentVal = String(
            data.opponentName ?? data.opponent_name ?? "соперником"
          );
          const rawLink = String(data.link ?? data.deep_link ?? "").trim();
          const fallbackLink = gameIdVal
            ? `#/live-match/${encodeURIComponent(gameIdVal)}`
            : "#/live-match";

          setLiveMatchInfo({
            gameId: gameIdVal,
            opponent: opponentVal,
            link: rawLink || fallbackLink,
          });
        }
      } catch {
        // Игнорируем ошибку проверки лайв-статуса, чтобы не блокировать экран отчётов
      }
    };

    void checkLiveMatch();
    return () => {
      cancelled = true;
    };
  }, [activeGameId, apiBaseUrl, communityId, selectedGameId, token]);

  if (selectedGameId) {
    return (
      <GameReportDetailsPage
        gameId={selectedGameId}
        communityId={communityId}
        apiBaseUrl={apiBaseUrl}
        token={token ?? undefined}
        onBack={() => setSelectedGameId(null)}
      />
    );
  }

  const stats = overview?.personalStats ?? {
    gamesCount: 0,
    winRate: 0,
    lastVisitDate: null,
  };
  const games = overview?.games ?? [];

  return (
    <div data-bs-theme="dark" className="bg-dark text-light min-vh-100 py-3">
      <div className="container">
        <div className="d-flex justify-content-between align-items-center gap-2 mb-3">
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary text-light"
            onClick={onBack}
          >
            ← В меню
          </button>
          <span className="small text-secondary text-truncate">
            {community.title}
          </span>
        </div>

        <h1 className="h5 fw-bold mb-3">Отчёты</h1>

        {liveMatchInfo && (
          <div className="card bg-dark text-light border border-info mb-3">
            <div className="card-body py-2 px-3 d-flex justify-content-between align-items-start gap-2">
              <div>
                <div className="fw-semibold small text-info mb-1">
                  Идёт активный матч
                </div>
                <div className="small text-light">
                  Вы участвуете в матче против {liveMatchInfo.opponent}.{" "}
                  <a
                    href={liveMatchInfo.link}
                    className="link-info text-decoration-underline"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Открыть лайв-таблицу
                  </a>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => setLiveMatchInfo(null)}
              >
                Скрыть
              </button>
            </div>
          </div>
        )}

        {loading && (
          <div className="d-flex align-items-center gap-2 text-secondary py-4">
            <span className="spinner-border spinner-border-sm text-info" />
            <span className="small">Загрузка отчётов...</span>
          </div>
        )}

        {error && (
          <div className="alert alert-danger py-2 px-3 small" role="alert">
            <div>{error}</div>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger mt-2"
              onClick={handleRetry}
            >
              Повторить
            </button>
          </div>
        )}

        {!loading && !error && (
          <>
            {/* Блок 1: Общая личная статистика */}
            <div className="card bg-dark text-light border border-secondary mb-3">
              <div className="card-header border-secondary fw-semibold">
                Общая личная статистика
              </div>
              <div className="card-body">
                <div className="row g-2 text-center">
                  <div className="col-4">
                    <div className="border border-secondary rounded p-2">
                      <div className="small text-secondary">Игр / дней</div>
                      <div className="fs-5 fw-bold">{stats.gamesCount}</div>
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="border border-secondary rounded p-2">
                      <div className="small text-secondary">Винрейт</div>
                      <div className="fs-5 fw-bold text-success">
                        {stats.winRate.toFixed(1)}%
                      </div>
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="border border-secondary rounded p-2">
                      <div className="small text-secondary">Последний визит</div>
                      <div className="fs-6 fw-bold text-truncate">
                        {stats.lastVisitDate || "—"}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Блок 2: Список всех игр группы */}
            <div className="card bg-dark text-light border border-secondary">
              <div className="card-header border-secondary fw-semibold">
                Игры группы ({games.length})
              </div>
              <div className="card-body">
                {games.length === 0 ? (
                  <div className="small text-secondary">
                    В группе пока нет игр для отчётов.
                  </div>
                ) : (
                  <div className="d-grid gap-2">
                    {games.map((game) => (
                      <button
                        key={game.id}
                        type="button"
                        className="btn btn-outline-secondary text-light text-start px-3 py-2 d-flex justify-content-between align-items-center gap-2"
                        onClick={() => setSelectedGameId(game.id)}
                      >
                        <div className="text-truncate">
                          <div className="fw-semibold text-truncate">
                            {game.title}
                          </div>
                          {game.gameDate && (
                            <div className="small text-secondary">
                              {game.gameDate}
                              {game.startTime
                                ? ` · ${game.startTime.slice(0, 5)}`
                                : ""}
                              {game.endTime ? `–${game.endTime.slice(0, 5)}` : ""}
                            </div>
                          )}
                        </div>

                        <div className="d-flex align-items-center gap-2">
                          {game.participated && (
                            <span
                              className="badge text-bg-success"
                              title="Участвовал в игре"
                              aria-label="Участвовал в игре"
                            >
                              ✓ Участие
                            </span>
                          )}
                          <span className="text-secondary">›</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
