import React, { useCallback, useEffect, useState } from "react";
import { fetchGameReportDetails } from "../../features/reports/reports.api";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";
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

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const handleRetry = useCallback(() => {
    setRetryTick((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadDetails = async () => {
      setLoading(true);
      setError(null);
      try {
        const normalized = await fetchGameReportDetails(communityId, gameId, {
          apiBaseUrl,
          token,
        });
        if (!cancelled) {
          setReport(normalized);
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
        <div className="d-flex align-items-center justify-content-between gap-2 pb-2 mb-3 border-bottom border-secondary-subtle">
          <button
            type="button"
            className="btn btn-sm text-uppercase d-inline-flex align-items-center gap-1 flex-shrink-0"
            style={PRIMARY_BTN_STYLE}
            onClick={onBack}
          >
            <BackChevronIcon />
            <span>К отчётам</span>
          </button>

          <h1
            className="h5 text-uppercase m-0 text-light text-truncate flex-grow-1 min-w-0"
            style={RUSSO_ONE_STYLE}
          >
            {report?.gameTitle || "Отчёт по игре"}
          </h1>

          <div className="d-flex align-items-center gap-2 flex-shrink-0">
            {report?.liveTableUrl && (
              <a
                href={report.liveTableUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm text-uppercase text-decoration-none"
                style={PRIMARY_BTN_STYLE}
              >
                Лайв-таблица
              </a>
            )}
            {report?.gameDate && (
              <span
                className="badge border text-uppercase"
                style={{
                  ...RUSSO_ONE_STYLE,
                  backgroundColor: ACCENT_COLOR,
                  borderColor: DARK_INK_COLOR,
                  color: DARK_INK_COLOR,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {report.gameDate}
              </span>
            )}
          </div>
        </div>

        {loading && (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-4">
            <span
              className="spinner-border spinner-border-sm"
              style={{ color: ACCENT_COLOR }}
            />
            <span className="small">Загрузка статистики матча...</span>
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

        {!loading && !error && report && (
          <>
            <div className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 mb-4">
              <div
                className="card-header border-secondary text-uppercase small"
                style={RUSSO_ONE_STYLE}
              >
                Действия игроков в матче
              </div>
              <div className="card-body p-0">
                {report.playerRows.length === 0 ? (
                  <div className="p-3 small text-body-secondary">
                    Нет данных по действиям игроков за этот матч.
                  </div>
                ) : (
                  <div className="table-responsive">
                    <table className="table table-dark table-striped table-hover align-middle mb-0 small">
                      <thead>
                        <tr>
                          <th scope="col" style={RUSSO_ONE_STYLE}>
                            Игрок
                          </th>
                          <th scope="col" style={RUSSO_ONE_STYLE}>
                            Команда
                          </th>
                          {report.actionColumns.map((col) => (
                            <th
                              key={col}
                              scope="col"
                              className="text-center"
                              style={RUSSO_ONE_STYLE}
                            >
                              {col}
                            </th>
                          ))}
                          {hasPointsColumn && (
                            <th
                              scope="col"
                              className="text-end"
                              style={RUSSO_ONE_STYLE}
                            >
                              Оч.
                            </th>
                          )}
                          <th
                            scope="col"
                            className="text-end"
                            style={RUSSO_ONE_STYLE}
                          >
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
                                <div className="text-body-secondary">
                                  @{row.username.replace(/^@/, "")}
                                </div>
                              )}
                            </td>
                            <td className="text-body-secondary">{row.teamName}</td>
                            {report.actionColumns.map((col) => (
                              <td
                                key={col}
                                className="text-center"
                                style={{ fontVariantNumeric: "tabular-nums" }}
                              >
                                {row.actionBreakdown[col] ?? 0}
                              </td>
                            ))}
                            {hasPointsColumn && (
                              <td
                                className="text-end"
                                style={{
                                  fontVariantNumeric: "tabular-nums",
                                  color: ACCENT_COLOR,
                                }}
                              >
                                {row.points > 0 ? `+${row.points}` : row.points}
                              </td>
                            )}
                            <td
                              className="text-end"
                              style={{
                                ...RUSSO_ONE_STYLE,
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {row.totalActions}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3">
              <div
                className="card-header border-secondary text-uppercase small"
                style={RUSSO_ONE_STYLE}
              >
                Турнирное положение команд за день
              </div>
              <div className="card-body p-0">
                {report.standings.length === 0 ? (
                  <div className="p-3 small text-body-secondary">
                    Турнирная таблица за этот день пока недоступна.
                  </div>
                ) : (
                  <div className="table-responsive">
                    <table className="table table-dark table-striped table-hover align-middle mb-0 small">
                      <thead>
                        <tr>
                          <th scope="col" style={RUSSO_ONE_STYLE}>
                            #
                          </th>
                          <th scope="col" style={RUSSO_ONE_STYLE}>
                            Команда
                          </th>
                          <th
                            scope="col"
                            className="text-center"
                            style={RUSSO_ONE_STYLE}
                          >
                            И
                          </th>
                          <th
                            scope="col"
                            className="text-center"
                            style={RUSSO_ONE_STYLE}
                          >
                            В
                          </th>
                          <th
                            scope="col"
                            className="text-center"
                            style={RUSSO_ONE_STYLE}
                          >
                            П
                          </th>
                          <th
                            scope="col"
                            className="text-center"
                            style={RUSSO_ONE_STYLE}
                          >
                            Мячи
                          </th>
                          <th
                            scope="col"
                            className="text-end"
                            style={RUSSO_ONE_STYLE}
                          >
                            Очки
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.standings.map((team) => (
                          <tr key={team.teamId}>
                            <td
                              style={{
                                ...RUSSO_ONE_STYLE,
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {team.rank}
                            </td>
                            <td>
                              <button
                                type="button"
                                className="btn btn-link p-0 text-start text-decoration-none"
                                style={{
                                  ...RUSSO_ONE_STYLE,
                                  color: ACCENT_COLOR,
                                }}
                                onClick={() => setSelectedTeam(team)}
                              >
                                {team.teamName}
                              </button>
                            </td>
                            <td
                              className="text-center"
                              style={{ fontVariantNumeric: "tabular-nums" }}
                            >
                              {team.played}
                            </td>
                            <td
                              className="text-center"
                              style={{
                                fontVariantNumeric: "tabular-nums",
                                color: "#4ade80",
                              }}
                            >
                              {team.wins}
                            </td>
                            <td
                              className="text-center"
                              style={{
                                fontVariantNumeric: "tabular-nums",
                                color: "#f87171",
                              }}
                            >
                              {team.losses}
                            </td>
                            <td
                              className="text-center text-body-secondary"
                              style={{ fontVariantNumeric: "tabular-nums" }}
                            >
                              {team.pointsFor}:{team.pointsAgainst}
                            </td>
                            <td
                              className="text-end"
                              style={{
                                ...RUSSO_ONE_STYLE,
                                color: ACCENT_COLOR,
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {team.points}
                            </td>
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
