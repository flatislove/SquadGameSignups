import React from "react";
import { PRIMARY_BTN_STYLE, RUSSO_ONE_STYLE } from "../live_match/matchPage.types";

export interface LineupsAutoSplitModalProps {
  teamCountInput: string;
  playersPerTeamInput: string;
  availablePlayersCount: number;
  isValid: boolean;
  isBalancing: boolean;
  onChangeTeamCount: (value: string) => void;
  onChangePlayersPerTeam: (value: string) => void;
  onConfirm: () => void;
  onClose: () => void;
}

export const LineupsAutoSplitModal: React.FC<LineupsAutoSplitModalProps> = ({
  teamCountInput,
  playersPerTeamInput,
  availablePlayersCount,
  isValid,
  isBalancing,
  onChangeTeamCount,
  onChangePlayersPerTeam,
  onConfirm,
  onClose,
}) => {
  return (
    <div
      className="modal d-block"
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.72)" }}
      onClick={onClose}
    >
      <div
        className="modal-dialog modal-dialog-centered"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-content bg-dark text-light border border-secondary">
          <div className="modal-header border-secondary">
            <h5 className="modal-title text-uppercase" style={RUSSO_ONE_STYLE}>
              Параметры автоделения
            </h5>
            <button
              type="button"
              className="btn-close btn-close-white"
              aria-label="Закрыть"
              onClick={onClose}
            />
          </div>
          <div className="modal-body d-grid gap-3">
            <div>
              <label
                htmlFor="auto-split-team-count"
                className="form-label small text-body-secondary"
              >
                Количество команд
              </label>
              <input
                id="auto-split-team-count"
                type="number"
                min={2}
                max={20}
                className="form-control bg-body-tertiary text-light border-secondary"
                value={teamCountInput}
                onChange={(e) => onChangeTeamCount(e.target.value)}
              />
            </div>
            <div>
              <label
                htmlFor="auto-split-players-per-team"
                className="form-label small text-body-secondary"
              >
                Количество игроков в одной команде
              </label>
              <input
                id="auto-split-players-per-team"
                type="number"
                min={1}
                max={30}
                className="form-control bg-body-tertiary text-light border-secondary"
                value={playersPerTeamInput}
                onChange={(e) => onChangePlayersPerTeam(e.target.value)}
              />
            </div>
            <div className="small text-body-secondary">
              Доступно игроков (без резерва): {availablePlayersCount}
            </div>
          </div>
          <div className="modal-footer border-secondary">
            <button
              type="button"
              className="btn btn-outline-secondary text-uppercase"
              onClick={onClose}
            >
              Отмена
            </button>
            <button
              type="button"
              className="btn text-uppercase"
              style={PRIMARY_BTN_STYLE}
              disabled={!isValid || isBalancing}
              onClick={onConfirm}
            >
              {isBalancing ? "Подбор..." : "Подобрать составы"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
