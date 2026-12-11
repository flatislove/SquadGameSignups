import React, { useMemo } from "react";
import type { MatchLogEntry, MatchPlayer } from "./matchPage.types";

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
  const renderPlayerColumn = (items: MatchPlayer[], emptyLabel: string) => (
    <div className="d-flex flex-column gap-1 h-100" style={{ minHeight: 0 }}>
      {items.length === 0 ? (
        <div className="card bg-dark text-secondary border border-secondary px-2 py-1 small flex-fill d-flex align-items-center justify-content-center text-center">
          {emptyLabel}
        </div>
      ) : (
        items.map((player) => (
          <button
            key={player.id}
            type="button"
            className="btn btn-outline-info text-start px-2 py-1 d-flex flex-column justify-content-center w-100 flex-fill"
            style={{ minHeight: 0 }}
            onClick={() => onSelectPlayer(player)}
          >
            <span className="fw-semibold text-truncate lh-sm">{player.name}</span>
            <span className="small opacity-75 text-truncate lh-sm">
              {player.username || "\u00A0"}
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
          (entry.kind === "activity" || !entry.kind) &&
          Boolean(entry.actionTitle && entry.actionTitle.trim())
      ),
    [logs]
  );

  const visibleLogs = activityLogs.slice(0, 3);

  return (
    <div
      className="d-flex flex-column flex-grow-1 overflow-hidden"
      style={{ minHeight: 0 }}
    >
      <div
        className="row g-2 mb-2 flex-grow-1 overflow-hidden"
        style={{ minHeight: 0 }}
      >
        <div className="col-6 d-flex flex-column" style={{ minHeight: 0 }}>
          {renderPlayerColumn(leftPlayers, "Нет игроков слева")}
        </div>
        <div className="col-6 d-flex flex-column" style={{ minHeight: 0 }}>
          {renderPlayerColumn(rightPlayers, "Нет игроков справа")}
        </div>
      </div>

      <div
        className="card bg-dark text-light border border-secondary px-3 py-2 mb-2 flex-shrink-0 overflow-hidden"
        style={{ maxHeight: "130px" }}
      >
        <div className="small fw-semibold text-secondary mb-1">
          Лог активностей ({activityLogs.length})
        </div>
        {visibleLogs.length > 0 ? (
          <div
            className="d-flex flex-column gap-1 overflow-y-auto"
            style={{ fontSize: "0.95em", minHeight: 0 }}
          >
            {visibleLogs.map((entry, idx) => (
              <div
                key={entry.id}
                className={`d-flex justify-content-between align-items-center pb-1 ${
                  idx < visibleLogs.length - 1 ? "border-bottom border-secondary" : ""
                }`}
              >
                <span className="text-truncate">
                  <span className="text-secondary me-1">{entry.timestamp}</span>
                  <strong className="me-1">[{entry.teamName}]</strong>
                  <span>{entry.playerName}:</span> {entry.actionTitle}
                </span>
                <span className="badge text-bg-secondary ms-2">
                  {entry.scoreSnapshot.left}:{entry.scoreSnapshot.right}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-secondary" style={{ fontSize: "0.95em" }}>
            Пока нет записей
          </div>
        )}
      </div>

      <div className="mt-auto flex-shrink-0">
        <button
          type="button"
          className="btn btn-outline-secondary btn-sm text-light w-100 py-1 mb-2"
          onClick={onUndoAction}
          disabled={isUndoing}
        >
          {isUndoing ? "Удаление из базы..." : "↩ ОТМЕНИТЬ ДЕЙСТВИЕ"}
        </button>

        <div className="row g-2">
          <div className="col-6">
            <button
              type="button"
              className="btn btn-outline-secondary text-light w-100 py-2 fw-semibold"
              onClick={onReset}
              disabled={isUndoing}
            >
              СБРОС
            </button>
          </div>
          <div className="col-6">
            <button
              type="button"
              className="btn btn-success w-100 py-2 fw-semibold"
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
