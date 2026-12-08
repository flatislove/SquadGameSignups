import React from "react";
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
  return (
    <>
      {/* Игроки левой и правой команд из добавленных составов */}
      <div className="row g-2 mb-3">
        <div className="col-6">
          <div className="d-grid gap-2">
            {leftPlayers.map((player) => (
              <button
                key={player.id}
                type="button"
                className="btn btn-primary text-start py-2 px-3"
                onClick={() => onSelectPlayer(player)}
              >
                <div className="fw-semibold text-truncate">{player.name}</div>
                {player.username && (
                  <div className="small opacity-75 text-truncate">{player.username}</div>
                )}
              </button>
            ))}
          </div>
        </div>
        <div className="col-6">
          <div className="d-grid gap-2">
            {rightPlayers.map((player) => (
              <button
                key={player.id}
                type="button"
                className="btn btn-primary text-start py-2 px-3"
                onClick={() => onSelectPlayer(player)}
              >
                <div className="fw-semibold text-truncate">{player.name}</div>
                {player.username && (
                  <div className="small opacity-75 text-truncate">{player.username}</div>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Лог только активностей из community_actions */}
      <div className="card bg-dark text-light border border-secondary p-3 mb-3">
        <div className="fw-semibold mb-2">Лог активностей ({logs.length})</div>
        {logs.length > 0 && (
          <div
            className="d-flex flex-column gap-1 small overflow-auto"
            style={{ maxHeight: 180 }}
          >
            {logs.map((entry) => (
              <div
                key={entry.id}
                className="d-flex justify-content-between align-items-center border-bottom border-secondary pb-1"
              >
                <span>
                  <span className="text-secondary me-1">{entry.timestamp}</span>
                  <strong className="me-1">[{entry.teamName}]</strong>
                  <span>{entry.playerName}:</span> {entry.actionTitle}
                </span>
                <span className="badge text-bg-info ms-2">
                  {entry.scoreSnapshot.left}:{entry.scoreSnapshot.right}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <button
        type="button"
        className="btn btn-outline-secondary text-light w-100 py-2 mb-2"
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
          >
            СБРОС
          </button>
        </div>
        <div className="col-6">
          <button
            type="button"
            className="btn btn-success w-100 py-2 fw-semibold"
            onClick={onOpenFinishModal}
          >
            ЗАВЕРШИТЬ
          </button>
        </div>
      </div>
    </>
  );
};