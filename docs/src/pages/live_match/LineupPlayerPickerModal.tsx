import React, { useEffect, useMemo } from "react";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../live_match/matchPage.types";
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
    ensureRussoOneFontLoaded();
  }, []);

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

  const sortedPlayers = useMemo(
    () =>
      [...signedUpPlayers].sort((a, b) =>
        a.name.localeCompare(b.name, "ru", { sensitivity: "base" })
      ),
    [signedUpPlayers]
  );

  return (
    <div data-bs-theme="dark" className="text-light">
      <div className="modal-backdrop show" />
      <div
        className="modal fade show d-block"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onClick={() => onClose()}
      >
        <div
          className="modal-dialog modal-dialog-centered px-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-content bg-body-tertiary text-light border border-secondary-subtle rounded-3">
            <div className="modal-header border-secondary">
              <h5
                className="modal-title fs-6 text-uppercase mb-0"
                style={{ ...RUSSO_ONE_STYLE, fontVariantNumeric: "tabular-nums" }}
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

            <div className="modal-body bg-dark border-top border-secondary rounded-bottom-3">
              {sortedPlayers.length === 0 ? (
                <div className="small text-body-secondary mb-3">
                  Нет записавшихся игроков для выбора.
                </div>
              ) : (
                <div
                  className="d-grid gap-2 mb-3 overflow-auto"
                  style={{ maxHeight: "60vh" }}
                >
                  {sortedPlayers.map((player) => {
                    const checked = selectedIds.includes(player.id);
                    const cleanUsername = player.username
                      ? `@${player.username.replace(/^@/, "")}`
                      : "";
                    return (
                      <label
                        key={player.id}
                        className={`d-flex align-items-center gap-2 border rounded-3 px-3 py-2 user-select-none ${
                          checked
                            ? "border-warning bg-body-tertiary"
                            : "border-secondary bg-body-tertiary"
                        }`}
                        style={
                          checked
                            ? { borderColor: ACCENT_COLOR, color: "#f8f9fa" }
                            : undefined
                        }
                      >
                        <input
                          type="checkbox"
                          className="form-check-input mt-0 flex-shrink-0"
                          style={
                            checked
                              ? {
                                  backgroundColor: ACCENT_COLOR,
                                  borderColor: ACCENT_COLOR,
                                }
                              : undefined
                          }
                          checked={checked}
                          onChange={() => onTogglePlayer(player.id)}
                        />
                        <div className="flex-grow-1 min-w-0 overflow-hidden">
                          <div className="fw-semibold text-truncate">{player.name}</div>
                          {cleanUsername && (
                            <div
                              className="small text-truncate"
                              style={{ color: checked ? ACCENT_COLOR : "#adb5bd" }}
                            >
                              {cleanUsername}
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
                  className="btn flex-fill py-2 text-uppercase"
                  style={{
                    ...RUSSO_ONE_STYLE,
                    backgroundColor: "#1e2024",
                    borderColor: "#6c757d",
                    color: "#f8f9fa",
                  }}
                  onClick={onClose}
                >
                  Отмена
                </button>
                <button
                  type="button"
                  className="btn flex-fill py-2 text-uppercase"
                  style={{
                    ...PRIMARY_BTN_STYLE,
                    color: DARK_INK_COLOR,
                    fontVariantNumeric: "tabular-nums",
                  }}
                  onClick={onConfirm}
                >
                  Сохранить ({selectedIds.length})
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
