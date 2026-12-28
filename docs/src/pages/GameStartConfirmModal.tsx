import React, { useEffect } from "react";
import type { GameSummaryItem } from "../features/match-tracker/match-tracker.api";
import {
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
} from "../pages/live_match/matchPage.types";
import { formatTimeRange } from "./gamesList.helpers";

export interface GameStartConfirmModalProps {
  game: GameSummaryItem;
  isStarting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const GameStartConfirmModal: React.FC<GameStartConfirmModalProps> = ({
  game,
  isStarting,
  onCancel,
  onConfirm,
}) => {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isStarting) {
        onCancel();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isStarting, onCancel]);

  return (
    <div
      className="modal d-block"
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.72)" }}
      onClick={() => !isStarting && onCancel()}
    >
      <div
        className="modal-dialog modal-dialog-centered px-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-content bg-dark text-light border border-secondary rounded-3">
          <div className="modal-header border-secondary">
            <h5
              className="modal-title fs-6 text-uppercase mb-0"
              style={RUSSO_ONE_STYLE}
            >
              Подтверждение запуска
            </h5>
            <button
              type="button"
              className="btn-close btn-close-white"
              aria-label="Закрыть"
              disabled={isStarting}
              onClick={onCancel}
            />
          </div>
          <div className="modal-body small">
            Запустить игру{" "}
            <strong>{game.title || `Игра ${game.game_date}`}</strong> (
            {game.game_date} · {formatTimeRange(game.start_time, game.end_time)})?
          </div>
          <div className="modal-footer border-secondary">
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary text-uppercase"
              style={RUSSO_ONE_STYLE}
              disabled={isStarting}
              onClick={onCancel}
            >
              Отмена
            </button>
            <button
              type="button"
              className="btn btn-sm text-uppercase"
              style={PRIMARY_BTN_STYLE}
              disabled={isStarting}
              onClick={onConfirm}
            >
              {isStarting ? "Запуск..." : "Запустить"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
