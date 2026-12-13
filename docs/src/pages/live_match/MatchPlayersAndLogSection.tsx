import React, { useEffect, useMemo } from "react";
import {
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
  type MatchLogEntry,
  type MatchPlayer,
} from "./matchPage.types";

export interface MatchPlayersAndLogSectionProps {
  leftPlayers: MatchPlayer[];
  rightPlayers: MatchPlayer[];
  logs: MatchLogEntry[];
  isUndoing: boolean;
  onSelectPlayer: (player: MatchPlayer) => void;
  onUndoAction: () => void;
  onReset: () => void;
  onOpenFinishModal: () => void;
}

const LOG_ROW_FONT_SIZE = "0.75rem";
const LOG_ROW_LINE_HEIGHT = 1.25;
// Ровно 3 строки логов по высоте (3 * 0.75rem * 1.25 + небольшие зазоры между строками)
const THREE_LINES_LOG_HEIGHT = `calc(${LOG_ROW_FONT_SIZE} * ${LOG_ROW_LINE_HEIGHT} * 3 + 0.35rem)`;

function formatPlayerHandle(username?: string | null): string {
  const cleaned = (username ?? "").trim().replace(/^@/, "");
  return cleaned ? `@${cleaned}` : "\u00A0";
}

function sortMatchPlayersAlphabetically(players: MatchPlayer[]): MatchPlayer[] {
  return [...players].sort((a, b) =>
    a.name.localeCompare(b.name, "ru", { sensitivity: "base" })
  );
}

export const MatchPlayersAndLogSection: React.FC<MatchPlayersAndLogSectionProps> = ({
  leftPlayers,
  rightPlayers,
  logs,
  isUndoing,
  onSelectPlayer,
  onUndoAction,
  onReset,
  onOpenFinishModal,
}) => {
  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const sortedLeftPlayers = useMemo(
    () => sortMatchPlayersAlphabetically(leftPlayers),
    [leftPlayers]
  );

  const sortedRightPlayers = useMemo(
    () => sortMatchPlayersAlphabetically(rightPlayers),
    [rightPlayers]
  );

  const renderPlayerColumn = (items: MatchPlayer[], emptyLabel: string) => (
    <div className="d-flex flex-column gap-1 h-100" style={{ minHeight: 0 }}>
      {items.length === 0 ? (
        <div className="card bg-body-tertiary text-body-secondary border border-secondary-subtle rounded-3 px-2 py-1 small flex-fill d-flex align-items-center justify-content-center text-center">
          {emptyLabel}
        </div>
      ) : (
        items.map((player) => (
          <button
            key={player.id}
            type="button"
            className="btn text-start px-2 py-1 d-flex flex-column justify-content-center w-100 flex-fill"
            style={{ ...PRIMARY_BTN_STYLE, minHeight: 0 }}
            onClick={() => onSelectPlayer(player)}
          >
            <span className="text-truncate lh-sm" style={RUSSO_ONE_STYLE}>
              {player.name}
            </span>
            <span
              className="small text-truncate lh-sm"
              style={{ color: DARK_INK_COLOR, opacity: 0.85 }}
            >
              {formatPlayerHandle(player.username)}
            </span>
          </button>
        ))
      )}
    </div>
  );

  const activityLogs = useMemo(
    () =>
      logs.filter(
        (entry) =>
          entry.kind === "activity" && Boolean(entry.actionTitle && entry.actionTitle.trim())
      ),
    [logs]
  );

  const visibleLogs = activityLogs.slice(0, 3);

  return (
    <div
      data-bs-theme="dark"
      className="d-flex flex-column flex-grow-1 overflow-hidden text-light"
      style={{ minHeight: 0 }}
    >
      <div
        className="row g-2 mb-2 flex-grow-1 overflow-hidden"
        style={{ minHeight: 0 }}
      >
        <div className="col-6 d-flex flex-column" style={{ minHeight: 0 }}>
          {renderPlayerColumn(sortedLeftPlayers, "Нет игроков слева")}
        </div>
        <div className="col-6 d-flex flex-column" style={{ minHeight: 0 }}>
          {renderPlayerColumn(sortedRightPlayers, "Нет игроков справа")}
        </div>
      </div>

      <div className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 px-3 py-2 mb-2 flex-shrink-0">
        <div
          className="small text-body-secondary text-uppercase mb-1"
          style={{ ...RUSSO_ONE_STYLE, fontVariantNumeric: "tabular-nums" }}
        >
          Лог активностей ({activityLogs.length})
        </div>
        {visibleLogs.length > 0 ? (
          <div
            className="d-flex flex-column overflow-y-auto"
            style={{
              height: THREE_LINES_LOG_HEIGHT,
              maxHeight: THREE_LINES_LOG_HEIGHT,
              fontSize: LOG_ROW_FONT_SIZE,
              lineHeight: LOG_ROW_LINE_HEIGHT,
              gap: "0.175rem",
              minHeight: 0,
            }}
          >
            {visibleLogs.map((entry) => (
              <div
                key={entry.id}
                className="d-flex align-items-center"
                style={{ lineHeight: LOG_ROW_LINE_HEIGHT }}
              >
                <span className="text-truncate">
                  <span
                    className="text-body-secondary me-1"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {entry.timestamp}
                  </span>
                  <strong className="me-1">[{entry.teamName}]</strong>
                  <span>{entry.playerName}:</span> {entry.actionTitle}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div
            className="text-body-secondary d-flex align-items-center"
            style={{
              height: THREE_LINES_LOG_HEIGHT,
              maxHeight: THREE_LINES_LOG_HEIGHT,
              fontSize: LOG_ROW_FONT_SIZE,
              lineHeight: LOG_ROW_LINE_HEIGHT,
            }}
          >
            Пока нет записей
          </div>
        )}
      </div>

      <div className="mt-auto flex-shrink-0">
        <button
          type="button"
          className="btn w-100 py-2 mb-2 text-uppercase"
          style={PRIMARY_BTN_STYLE}
          onClick={onUndoAction}
          disabled={isUndoing}
        >
          {isUndoing ? "Удаление из базы..." : "↩ ОТМЕНИТЬ ДЕЙСТВИЕ"}
        </button>

        <div className="row g-2">
          <div className="col-6">
            <button
              type="button"
              className="btn w-100 py-2 text-uppercase"
              style={PRIMARY_BTN_STYLE}
              onClick={onReset}
              disabled={isUndoing}
            >
              СБРОС
            </button>
          </div>
          <div className="col-6">
            <button
              type="button"
              className="btn w-100 py-2 text-uppercase"
              style={PRIMARY_BTN_STYLE}
              onClick={onOpenFinishModal}
              disabled={isUndoing}
            >
              ЗАВЕРШИТЬ
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
