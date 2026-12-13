import React from "react";
import type { GameReportDetailsData } from "../reports/reports.types";
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
} from "../../pages/live_match/matchPage.types";

interface GameReportSectionProps {
  isLoading: boolean;
  error?: Error | null;
  data?: GameReportDetailsData;
  busy: string | null;
  onPublish: () => void;
}

export const GameReportSection: React.FC<GameReportSectionProps> = ({
  isLoading,
  error,
  data,
  busy,
  onPublish,
}) => {
  const standings = data?.standings ?? [];
  const playerRows = data?.playerRows ?? [];

  return (
    <section className="card bg-body-tertiary border border-secondary-subtle rounded-3">
      <div className="card-body d-grid gap-2">
        <div className="d-flex justify-content-between align-items-center gap-2">
          <div
            className="small text-uppercase text-body-secondary"
            style={RUSSO_ONE_STYLE}
          >
            Статистика игры
          </div>
          <button
            type="button"
            className="btn btn-sm text-uppercase"
            style={PRIMARY_BTN_STYLE}
            disabled={busy !== null}
            onClick={onPublish}
          >
            {busy === "report" ? "Публикация..." : "Опубликовать в чат"}
          </button>
        </div>

        {isLoading ? (
          <div className="small text-body-secondary">Загрузка статистики...</div>
        ) : error ? (
          <div className="small text-danger">{error.message}</div>
        ) : (
          <>
            <div
              className="small text-uppercase"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              Команды
            </div>
            {standings.length === 0 ? (
              <div className="small text-body-secondary">
                Данных по командам пока нет.
              </div>
            ) : (
              standings.map((row) => (
                <div
                  key={row.teamId}
                  className="small"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {row.rank}. {row.teamName}: {row.wins} побед, {row.pointsFor}:
                  {row.pointsAgainst}
                </div>
              ))
            )}

            <div
              className="small text-uppercase mt-2"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              Игроки
            </div>
            {playerRows.length === 0 ? (
              <div className="small text-body-secondary">
                Данных по игрокам пока нет.
              </div>
            ) : (
              playerRows.map((row) => (
                <div
                  key={row.playerId}
                  className="small"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {row.playerName} — {row.points} оч. · {row.totalActions}{" "}
                  действий
                </div>
              ))
            )}
          </>
        )}
      </div>
    </section>
  );
};
