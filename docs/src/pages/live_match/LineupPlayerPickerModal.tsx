import React, { useEffect } from "react";
import type { LineupTeam, SignupPlayer } from "../lineups/GameLineupsPage";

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
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <>
      <div className="modal-backdrop show" />
      <div
        className="modal fade show d-block"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onClick={onClose}
      >
        <div
          className="modal-dialog modal-dialog-centered px-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-content bg-dark text-light border border-secondary">
            <div className="modal-header border-secondary">
              <h5
                className="modal-title fs-6 fw-bold mb-0"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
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
                  style={{ maxHeight: "60vh" }}
                >
                  {signedUpPlayers.map((player) => {
                    const checked = selectedIds.includes(player.id);
                    return (
                      <label
                        key={player.id}
                        className={`d-flex align-items-center gap-2 border rounded px-3 py-2 user-select-none ${
                          checked
                            ? "border-info bg-body-tertiary"
                            : "border-secondary"
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="form-check-input mt-0"
                          checked={checked}
                          onChange={() => onTogglePlayer(player.id)}
                        />
                        <div className="min-w-0">
                          <div className="fw-semibold text-truncate">{player.name}</div>
                          {player.username && (
                            <div className="small text-secondary text-truncate">
                              {player.username}
                            </div>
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
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  onClick={onConfirm}
                >
                  Сохранить ({selectedIds.length})
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
