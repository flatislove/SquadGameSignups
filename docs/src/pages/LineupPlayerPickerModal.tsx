import React from "react";
import type { LineupTeam, SignupPlayer } from "./GameLineupsPage";

export interface LineupPlayerPickerModalProps {
  team: LineupTeam;
  signedUpPlayers: SignupPlayer[];
  selectedIds: string[];
  onTogglePlayer: (playerId: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}

export const LineupPlayerPickerModal: React.FC<LineupPlayerPickerModalProps> = ({
  team,
  signedUpPlayers,
  selectedIds,
  onTogglePlayer,
  onClose,
  onConfirm,
}) => {
  return (
    <div
      className="modal fade show d-block bg-dark bg-opacity-75"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="modal-dialog modal-dialog-centered px-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-content bg-dark text-light border border-secondary">
          <div className="modal-header border-secondary">
            <h5 className="modal-title fs-6 fw-bold mb-0">
              Игроки для «{team.name}» ({selectedIds.length})
            </h5>
            <button
              type="button"
              className="btn-close btn-close-white"
              aria-label="Закрыть"
              onClick={onClose}
            />
          </div>

          <div className="modal-body">
            {signedUpPlayers.length === 0 ? (
              <div className="small text-secondary mb-3">
                Нет записавшихся игроков для выбора.
              </div>
            ) : (
              <div
                className="d-grid gap-2 mb-3 overflow-auto"
                style={{ maxHeight: 280 }}
              >
                {signedUpPlayers.map((player) => {
                  const checked = selectedIds.includes(player.id);
                  return (
                    <label
                      key={player.id}
                      className="d-flex align-items-center gap-2 border border-secondary rounded px-3 py-2 user-select-none"
                    >
                      <input
                        type="checkbox"
                        className="form-check-input mt-0"
                        checked={checked}
                        onChange={() => onTogglePlayer(player.id)}
                      />
                      <div>
                        <div className="fw-semibold">{player.name}</div>
                        {player.username && (
                          <div className="small text-secondary">{player.username}</div>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="d-flex gap-2">
              <button
                type="button"
                className="btn btn-outline-secondary text-light flex-fill py-2"
                onClick={onClose}
              >
                Отмена
              </button>
              <button
                type="button"
                className="btn btn-primary flex-fill py-2 fw-semibold"
                onClick={onConfirm}
              >
                Сохранить ({selectedIds.length})
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};