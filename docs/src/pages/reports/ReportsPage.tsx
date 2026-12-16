import React, { useCallback, useEffect, useRef, useState } from "react";

import { ensureSessionToken } from "../../features/auth/session-store";
import type { UserCommunity } from "../../features/communities/communities.api";
import type { MatchWorkspaceResponse } from "../../features/match-tracker/match-tracker.api";
import { apiRequest } from "../../shared/api/http-client";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";
import { GameReportDetailsPage } from "./GameReportDetailsPage";
import type {
  CommunityActionStatItem,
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
  onOpenLiveMatch?: (info: { gameId: string; link: string }) => void;
}

interface LiveMatchBannerInfo {
  gameId: string;
  opponent: string;
  link: string;
}

interface OverviewStatsViewModel extends PersonalReportStats {
  totalGamesCount: number;
  wins: number;
  losses: number;
  communityActions: CommunityActionStatItem[];
}

const LIVE_DOT_STYLE_ID = "live-match-pulse-dot-style";

function ensureLiveDotPulseAnimation(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(LIVE_DOT_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = LIVE_DOT_STYLE_ID;
  style.textContent = `
    @keyframes liveMatchDotPulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.25; transform: scale(0.75); }
    }
    .live-match-red-dot {
      display: inline-block;
      width: 9px;
      height: 9px;
      border-radius: 999px;
      background-color: #ff3b30;
      box-shadow: 0 0 8px rgba(255, 59, 48, 0.85);
      animation: liveMatchDotPulse 1.1s infinite ease-in-out;
    }
  `;
  document.head.appendChild(style);
}

const BackChevronIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <polyline points="15 18 9 12 15 6" />
  </svg>
);

function readNumericStat(obj: Record<string, unknown>, keys: string[]): number {
  for (const key of keys) {
    const val = obj[key];
    if (val !== undefined && val !== null && val !== "") {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }
  return 0;
}

function parseActionCount(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const num = Number(value);
    return Number.isFinite(num) ? num : 0;
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const num = Number(obj.count ?? obj.total ?? obj.value ?? 0);
    return Number.isFinite(num) ? num : 0;
  }
  return 0;
}

function normalizeCommunityActions(
  raw: Record<string, unknown>,
  statsRaw: Record<string, unknown>,
): CommunityActionStatItem[] {
  const source =
    raw.community_actions ??
    raw.communityActions ??
    statsRaw.community_actions ??
    statsRaw.communityActions ??
    statsRaw.actions ??
    statsRaw.action_breakdown ??
    statsRaw.actionBreakdown ??
    [];

  const merged = new Map<string, number>();

  if (Array.isArray(source)) {
    for (const item of source) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const title = String(
        obj.title ?? obj.name ?? obj.action_title ?? obj.label ?? "",
      ).trim();
      if (!title) continue;
      const count = parseActionCount(obj.count ?? obj.total ?? obj.value ?? 0);
      merged.set(title, (merged.get(title) ?? 0) + count);
    }
  } else if (source && typeof source === "object") {
    for (const [key, val] of Object.entries(source as Record<string, unknown>)) {
      const title = String(key).trim();
      if (!title) continue;
      merged.set(title, (merged.get(title) ?? 0) + parseActionCount(val));
    }
  }

  return Array.from(merged.entries()).map(([title, count]) => ({
    title,
    count,
  }));
}

function normalizeReportsOverview(
  raw: Record<string, unknown>,
): ReportsOverviewData & { viewStats: OverviewStatsViewModel } {
  const statsRaw = (raw.personal_stats ??
    raw.personalStats ??
    raw.stats ??
    {}) as Record<string, unknown>;

  const gamesCount = readNumericStat(statsRaw, [
    "games_count",
    "gamesCount",
    "days_count",
    "daysCount",
  ]);
  const wins = readNumericStat(statsRaw, ["wins", "win_count", "winCount"]);
  const losses = readNumericStat(statsRaw, ["losses", "loss_count", "lossCount"]);
  const explicitTotalGames = readNumericStat(statsRaw, [
    "total_games",
    "totalGames",
    "matches_count",
    "matchesCount",
  ]);
  const totalGamesCount =
    explicitTotalGames > 0
      ? explicitTotalGames
      : wins + losses > 0
        ? wins + losses
        : gamesCount;

  const rawWinRate = readNumericStat(statsRaw, [
    "win_rate",
    "winRate",
    "winrate",
  ]);
  const computedWinRate =
    rawWinRate > 0
      ? rawWinRate <= 1
        ? rawWinRate * 100
        : rawWinRate
      : wins + losses > 0
        ? (wins / (wins + losses)) * 100
        : 0;

  const communityActions = normalizeCommunityActions(raw, statsRaw);

  const lastVisitRaw =
    statsRaw.last_visit_date ?? statsRaw.lastVisitDate ?? statsRaw.last_visit ?? null;

  const personalStats: PersonalReportStats = {
    gamesCount,
    winRate: computedWinRate,
    lastVisitDate:
      typeof lastVisitRaw === "string" && lastVisitRaw ? lastVisitRaw : null,
    totalGamesCount,
    wins,
    losses,
    communityActions,
  };

  const viewStats: OverviewStatsViewModel = {
    ...personalStats,
    totalGamesCount,
    wins,
    losses,
    communityActions,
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

  return { personalStats, viewStats, games };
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
  const [overview, setOverview] = useState<
    (ReportsOverviewData & { viewStats: OverviewStatsViewModel }) | null
  >(null);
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
    ensureRussoOneFontLoaded();
    ensureLiveDotPulseAnimation();
  }, []);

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

  const handleOpenLiveReportClick = useCallback(
    (info: LiveMatchBannerInfo) => {
      const targetGameId = info.gameId || overview?.games[0]?.id || "";
      if (targetGameId) {
        setSelectedGameId(targetGameId);
      }
    },
    [overview]
  );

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
        const effectiveToken = await ensureSessionToken(token);
        const json = await apiRequest<Record<string, unknown>>(
          `/communities/${communityId}/reports`,
          {
            method: "GET",
            apiBaseUrl,
            token: effectiveToken,
          }
        );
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
        const effectiveToken = await ensureSessionToken(token);
        const query = new URLSearchParams({ community_id: communityId }).toString();
        const data = await apiRequest<Record<string, unknown>>(
          `/games/live-status?${query}`,
          {
            method: "GET",
            apiBaseUrl,
            token: effectiveToken,
          }
        );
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

  const stats: OverviewStatsViewModel = overview?.viewStats ?? {
    gamesCount: 0,
    totalGamesCount: 0,
    winRate: 0,
    wins: 0,
    losses: 0,
    communityActions: [],
    lastVisitDate: null,
  };
  const games = overview?.games ?? [];

  return (
    <div data-bs-theme="dark" className="bg-dark text-light min-vh-100 py-3">
      <div className="container">
        <div className="d-flex align-items-center gap-2 pb-2 mb-3 border-bottom border-secondary-subtle">
          <button
            type="button"
            className="btn btn-sm text-uppercase d-inline-flex align-items-center gap-1 flex-shrink-0"
            style={PRIMARY_BTN_STYLE}
            onClick={onBack}
          >
            <BackChevronIcon />
            <span>В меню</span>
          </button>
          <h1
            className="h5 text-uppercase m-0 text-light text-truncate flex-grow-1 min-w-0"
            style={RUSSO_ONE_STYLE}
          >
            Отчёты
          </h1>
        </div>

        {liveMatchInfo && (
          <div className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 mb-3">
            <div className="card-body py-2 px-3 d-flex justify-content-between align-items-center gap-2">
              <div className="min-w-0">
                <div className="d-flex align-items-center gap-2 mb-1">
                  <span className="live-match-red-dot" aria-hidden="true" />
                  <span
                    className="small text-uppercase"
                    style={{ ...RUSSO_ONE_STYLE, color: "#ff3b30" }}
                  >
                    LIVE
                  </span>
                </div>
                <div className="small text-light text-truncate">
                  {liveMatchInfo.opponent}
                </div>
              </div>

              <div className="d-flex align-items-center gap-2 flex-shrink-0">
                <button
                  type="button"
                  className="btn btn-sm d-inline-flex align-items-center justify-content-center gap-1 text-uppercase"
                  style={PRIMARY_BTN_STYLE}
                  aria-label="Открыть лайв-отчёт"
                  title="Открыть лайв-отчёт"
                  onClick={() => handleOpenLiveReportClick(liveMatchInfo)}
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ color: DARK_INK_COLOR }}
                    aria-hidden="true"
                  >
                    <polygon points="5 3 19 12 5 21 5 3" />
                  </svg>
                  <span>Лайв</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {loading && (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-4">
            <span
              className="spinner-border spinner-border-sm"
              style={{ color: ACCENT_COLOR }}
            />
            <span className="small">Загрузка отчётов...</span>
          </div>
        )}

        {error && (
          <div className="alert alert-danger py-2 px-3 small" role="alert">
            <div>{error}</div>
            <button
              type="button"
              className="btn btn-sm text-uppercase mt-2"
              style={PRIMARY_BTN_STYLE}
              onClick={handleRetry}
            >
              Повторить
            </button>
          </div>
        )}

        {!loading && !error && (
          <>
            {/* Блок 1: Общая личная статистика */}
            <div className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 mb-3">
              <div
                className="card-header border-secondary text-uppercase small"
                style={RUSSO_ONE_STYLE}
              >
                Общая личная статистика
              </div>
              <div className="card-body p-3">
                <div className="row g-2 text-center mb-2">
                  <div className="col-4">
                    <div className="card bg-dark text-light border border-secondary-subtle rounded-3 h-100">
                      <div className="card-body p-2 d-flex flex-column justify-content-center">
                        <div className="small text-body-secondary mb-1">
                          Всего игр
                        </div>
                        <div
                          className="fs-5 lh-1"
                          style={{
                            ...RUSSO_ONE_STYLE,
                            color: ACCENT_COLOR,
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          {stats.totalGamesCount}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="card bg-dark text-light border border-secondary-subtle rounded-3 h-100">
                      <div className="card-body p-2 d-flex flex-column justify-content-center">
                        <div className="small text-body-secondary mb-1">
                          Победы / Поражения
                        </div>
                        <div
                          className="fs-5 lh-1"
                          style={{
                            ...RUSSO_ONE_STYLE,
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          <span style={{ color: "#4ade80" }}>{stats.wins}</span>
                          <span className="text-body-secondary"> / </span>
                          <span style={{ color: "#f87171" }}>{stats.losses}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="card bg-dark text-light border border-secondary-subtle rounded-3 h-100">
                      <div className="card-body p-2 d-flex flex-column justify-content-center">
                        <div className="small text-body-secondary mb-1">
                          Винрейт
                        </div>
                        <div
                          className="fs-5 lh-1"
                          style={{
                            ...RUSSO_ONE_STYLE,
                            color: "#4ade80",
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          {stats.winRate.toFixed(1)}%
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {stats.communityActions.length > 0 && (
                  <div className="row g-2 text-center">
                    {stats.communityActions.map((action) => (
                      <div key={action.title} className="col-6 col-sm-4">
                        <div className="card bg-dark text-light border border-secondary-subtle rounded-3 h-100">
                          <div className="card-body p-2 d-flex flex-column justify-content-center">
                            <div
                              className="small text-body-secondary mb-1 text-truncate"
                              title={action.title}
                            >
                              {action.title}
                            </div>
                            <div
                              className="fs-5 lh-1"
                              style={{
                                ...RUSSO_ONE_STYLE,
                                color: "#f8f9fa",
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {action.count}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Блок 2: Список всех игр группы */}
            <div className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3">
              <div
                className="card-header border-secondary text-uppercase small"
                style={{ ...RUSSO_ONE_STYLE, fontVariantNumeric: "tabular-nums" }}
              >
                Игры группы ({games.length})
              </div>
              <div className="card-body">
                {games.length === 0 ? (
                  <div className="small text-body-secondary">
                    В группе пока нет игр для отчётов.
                  </div>
                ) : (
                  <div className="d-grid gap-2">
                    {games.map((game) => (
                      <button
                        key={game.id}
                        type="button"
                        className="btn card bg-dark text-light border border-secondary-subtle rounded-3 text-start px-3 py-2 d-flex justify-content-between align-items-center gap-2"
                        onClick={() => setSelectedGameId(game.id)}
                      >
                        <div className="text-truncate">
                          <div
                            className="text-truncate text-uppercase"
                            style={RUSSO_ONE_STYLE}
                          >
                            {game.title}
                          </div>
                          {game.gameDate && (
                            <div
                              className="small text-body-secondary"
                              style={{ fontVariantNumeric: "tabular-nums" }}
                            >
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
                              className="badge border text-uppercase"
                              style={{
                                ...RUSSO_ONE_STYLE,
                                backgroundColor: ACCENT_COLOR,
                                borderColor: DARK_INK_COLOR,
                                color: DARK_INK_COLOR,
                              }}
                              title="Участвовал в игре"
                              aria-label="Участвовал в игре"
                            >
                              ✓ Участие
                            </span>
                          )}
                          <span style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}>
                            ›
                          </span>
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
