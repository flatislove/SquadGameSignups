import React, { useCallback, useEffect, useState } from "react";
import { getSessionToken } from "../../features/auth/session-store";
import type {
  DayTeamStandingRow,
  GameReportDetailsData,
} from "./reports.types";
import { TeamRosterModal } from "./TeamRosterModal";

export interface GameReportDetailsPageProps {
  gameId: string;
  communityId: string;
  apiBaseUrl?: string;
  token?: string | null;
  onBack: () => void;
}

function normalizeGameReport(
  raw: Record<string, unknown>,
  fallbackGameId: string
): GameReportDetailsData {
  const rawPlayerRows = Array.isArray(raw.player_rows)
    ? raw.player_rows
    : Array.isArray(raw.players)
      ? raw.players
      : [];

  const columnSet = new Set<string>(
    Array.isArray(raw.action_columns)
      ? raw.action_columns.map((c) => String(c))
      : []
  );

  const playerRows = rawPlayerRows.map((item: unknown, index: number) => {
    const row = (item ?? {}) as Record<string, unknown>;
    const breakdownRaw =
      (row.action_breakdown ?? row.actions ?? {}) as Record<string, unknown>;
    const actionBreakdown: Record<string, number> = {};
    let totalFromBreakdown = 0;

    for (const [k, v] of Object.entries(breakdownRaw)) {
      const count = Number(v) || 0;
      actionBreakdown[k] = count;
      totalFromBreakdown += count;
      columnSet.add(k);
    }

    const totalActions =
      typeof row.total_actions === "number"
        ? row.total_actions
        : typeof row.totalActions === "number"
          ? row.totalActions
          : totalFromBreakdown;

    return {
      playerId: String(row.player_id ?? row.playerId ?? row.id ?? index),
      playerName: String(row.player_name ?? row.playerName ?? row.name ?? "Игрок"),
      username:
        typeof row.telegram_username === "string"
          ? row.telegram_username
          : typeof row.username === "string"
            ? row.username
            : null,
      teamId: String(row.team_id ?? row.teamId ?? ""),
      teamName: String(row.team_name ?? row.teamName ?? "—"),
      actionBreakdown,
      totalActions,
      points: Number(row.points ?? 0) || 0,
    };
  });

  const rawStandings = Array.isArray(raw.standings)
    ? raw.standings
    : Array.isArray(raw.team_standings)
      ? raw.team_standings
      : [];

  const standings: DayTeamStandingRow[] = rawStandings.map(
    (item: unknown, idx: number) => {
      const s = (item ?? {}) as Record<string, unknown>;
      const rawRoster = Array.isArray(s.roster)
        ? s.roster
        : Array.isArray(s.players)
          ? s.players
          : [];

      const roster = rawRoster.map((m: unknown, mIdx: number) => {
        const member = (m ?? {}) as Record<string, unknown>;
        return {
          id: String(member.id ?? member.player_id ?? mIdx),
          name: String(member.name ?? member.player_name ?? "Игрок"),
          username:
            typeof member.telegram_username === "string"
              ? member.telegram_username
              : typeof member.username === "string"
                ? member.username
                : null,
        };
      });

      return {
        teamId: String(s.team_id ?? s.teamId ?? s.id ?? idx),
        teamName: String(s.team_name ?? s.teamName ?? s.name ?? "Команда"),
        rank: Number(s.rank ?? s.place ?? idx + 1) || idx + 1,
        played: Number(s.played ?? s.matches_played ?? 0) || 0,
        wins: Number(s.wins ?? 0) || 0,
        losses: Number(s.losses ?? 0) || 0,
        pointsFor: Number(s.points_for ?? s.pointsFor ?? s.scored ?? 0) || 0,
        pointsAgainst:
          Number(s.points_against ?? s.pointsAgainst ?? s.conceded ?? 0) || 0,
        points: Number(s.points ?? s.score ?? 0) || 0,
        roster,
      };
    }
  );

  const liveTableRaw = String(
    raw.live_table_url ?? raw.liveTableUrl ?? ""
  ).trim();

  return {
    gameId: String(raw.game_id ?? raw.id ?? fallbackGameId),
    gameTitle: String(raw.game_title ?? raw.title ?? "Отчёт по игре"),
    gameDate: String(raw.game_date ?? raw.gameDate ?? raw.date ?? ""),
    liveTableUrl: liveTableRaw || null,
    actionColumns: Array.from(columnSet),
    playerRows,
    standings,
  };
}

export const GameReportDetailsPage: React.FC<GameReportDetailsPageProps> = ({
  gameId,
  communityId,
  apiBaseUrl = "",
  token,
  onBack,
}) => {
  const [report, setReport] = useState<GameReportDetailsData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedTeam, setSelectedTeam] = useState<DayTeamStandingRow | null>(
    null
  );
  const [retryTick, setRetryTick] = useState<number>(0);

  const handleRetry = useCallback(() => {
    setRetryTick((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadDetails = async () => {
      setLoading(true);
      setError(null);
      try {
        const base = apiBaseUrl.replace(/\/+$/, "");
        const effectiveToken = token?.trim() || getSessionToken() || undefined;
        const headers: Record<string, string> = {};
        if (effectiveToken) {
          headers.Authorization = `Bearer ${effectiveToken}`;
        }
        const res = await fetch(
          `${base}/communities/${communityId}/reports/games/${gameId}`,
          { headers }
        );
        if (!res.ok) {
          throw new Error(`Не удалось загрузить отчёт по игре (${res.status})`);
        }
        const json = (await res.json()) as Record<string, unknown>;
        const payload =
          json.data && typeof json.data === "object"
            ? (json.data as Record<string, unknown>)
            : json;
        if (!cancelled) {
          setReport(normalizeGameReport(payload, gameId));
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Ошибка загрузки отчёта по игре"
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };
    void loadDetails();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, communityId, gameId, retryTick, token]);

  const hasPointsColumn = Boolean(
    report?.playerRows.some((row) => Number(row.points) !== 0)
  );

  return (
    <div data-bs-theme="dark" className="bg-dark text-light min-vh-100 py-3">
      <div className="container">
        <div className="d-flex justify-content-between align-items-center gap-2 mb-3">
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary text-light"
            onClick={onBack}
          >
            ← К отчётам
          </button>
          <div className="d-flex align-items-center gap-2">
            {report?.liveTableUrl && (
              <a
                href={report.liveTableUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm btn-outline-info"
              >
                Лайв-таблица
              </a>
            )}
            {report?.gameDate && (
              <span className="badge text-bg-secondary">{report.gameDate}</span>
            )}
          </div>
        </div>

        <h1 className="h5 fw-bold mb-3">
          {report?.gameTitle || "Отчёт по игре"}
        </h1>

        {loading && (
          <div className="d-flex align-items-center gap-2 text-secondary py-4">
            <span className="spinner-border spinner-border-sm text-info" />
            <span className="small">Загрузка статистики матча...</span>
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

        {!loading && !error && report && (
          <>
            <div className="card bg-dark text-light border border-secondary mb-4">
              <div className="card-header border-secondary fw-semibold">
                Действия игроков в матче
              </div>
              <div className="card-body p-0">
                {report.playerRows.length === 0 ? (
                  <div className="p-3 small text-secondary">
                    Нет данных по действиям игроков за этот матч.
                  </div>
                ) : (
                  <div className="table-responsive">
                    <table className="table table-dark table-striped table-hover align-middle mb-0 small">
                      <thead>
                        <tr>
                          <th scope="col">Игрок</th>
                          <th scope="col">Команда</th>
                          {report.actionColumns.map((col) => (
                            <th key={col} scope="col" className="text-center">
                              {col}
                            </th>
                          ))}
                          {hasPointsColumn && (
                            <th scope="col" className="text-end">
                              Оч.
                            </th>
                          )}
                          <th scope="col" className="text-end">
                            Всего
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.playerRows.map((row) => (
                          <tr key={row.playerId}>
                            <td>
                              <div className="fw-semibold">{row.playerName}</div>
                              {row.username && (
                                <div className="text-secondary">
                                  @{row.username.replace(/^@/, "")}
                                </div>
                              )}
                            </td>
                            <td className="text-secondary">{row.teamName}</td>
                            {report.actionColumns.map((col) => (
                              <td key={col} className="text-center">
                                {row.actionBreakdown[col] ?? 0}
                              </td>
                            ))}
                            {hasPointsColumn && (
                              <td className="text-end">
                                {row.points > 0 ? `+${row.points}` : row.points}
                              </td>
                            )}
                            <td className="text-end fw-bold">{row.totalActions}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="card bg-dark text-light border border-secondary">
              <div className="card-header border-secondary fw-semibold">
                Турнирное положение команд за день
              </div>
              <div className="card-body p-0">
                {report.standings.length === 0 ? (
                  <div className="p-3 small text-secondary">
                    Турнирная таблица за этот день пока недоступна.
                  </div>
                ) : (
                  <div className="table-responsive">
                    <table className="table table-dark table-striped table-hover align-middle mb-0 small">
                      <thead>
                        <tr>
                          <th scope="col">#</th>
                          <th scope="col">Команда</th>
                          <th scope="col" className="text-center">
                            И
                          </th>
                          <th scope="col" className="text-center">
                            В
                          </th>
                          <th scope="col" className="text-center">
                            П
                          </th>
                          <th scope="col" className="text-center">
                            Мячи
                          </th>
                          <th scope="col" className="text-end">
                            Очки
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.standings.map((team) => (
                          <tr key={team.teamId}>
                            <td className="fw-semibold">{team.rank}</td>
                            <td>
                              <button
                                type="button"
                                className="btn btn-link link-info p-0 text-start fw-semibold text-decoration-none"
                                onClick={() => setSelectedTeam(team)}
                              >
                                {team.teamName}
                              </button>
                            </td>
                            <td className="text-center">{team.played}</td>
                            <td className="text-center text-success">{team.wins}</td>
                            <td className="text-center text-danger">{team.losses}</td>
                            <td className="text-center text-secondary">
                              {team.pointsFor}:{team.pointsAgainst}
                            </td>
                            <td className="text-end fw-bold">{team.points}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {selectedTeam && (
          <TeamRosterModal
            teamName={selectedTeam.teamName}
            members={selectedTeam.roster}
            onClose={() => setSelectedTeam(null)}
          />
        )}
      </div>
    </div>
  );
};
