import React, { useEffect, useId } from "react";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
  type SubstitutionRecord,
} from "./matchPage.types";

export interface FinishMatchModalProps {
  matchNumber: number;
  leftTeamId: string;
  rightTeamId: string;
  finalScoreLeft: string;
  finalScoreRight: string;
  substitutions?: SubstitutionRecord[];
  isSubmitting: boolean;
  errorMessage: string | null;
  getTeamName: (teamId: string) => string;
  onChangeFinalScoreLeft: (value: string) => void;
  onChangeFinalScoreRight: (value: string) => void;
  onToggleSubPlayedMostOfGame?: (subId: string, playedMostOfGame: boolean) => void;
  onClose: () => void;
  onConfirm: () => void;
}

function sanitizeScoreInput(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === "") return "";
  if (!/^-?\d+$/.test(trimmed)) return "";
  const parsed = Number.parseInt(trimmed, 10);
  if (Number.isNaN(parsed)) return "";
  return String(Math.max(0, parsed));
}

export const FinishMatchModal: React.FC<FinishMatchModalProps> = ({
  matchNumber,
  leftTeamId,
  rightTeamId,
  finalScoreLeft,
  finalScoreRight,
  substitutions = [],
  isSubmitting,
  errorMessage,
  getTeamName,
  onChangeFinalScoreLeft,
  onChangeFinalScoreRight,
  onToggleSubPlayedMostOfGame,
  onClose,
  onConfirm,
}) => {
  const leftInputId = useId();
  const rightInputId = useId();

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
      if (e.key === "Escape" && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSubmitting, onClose]);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSubmitting) {
      onConfirm();
    }
  };

  return (
    <div data-bs-theme="dark" className="text-light">
      <div className="modal-backdrop show" />
      <div
        className="modal fade show d-block"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onClick={() => !isSubmitting && onClose()}
      >
        <div
          className="modal-dialog modal-dialog-centered px-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-content bg-body-tertiary text-light border border-secondary-subtle rounded-3">
            <div className="modal-header border-secondary">
              <h5
                className="modal-title fs-6 text-uppercase mb-0"
                style={RUSSO_ONE_STYLE}
              >
                Завершение матча №{matchNumber}
              </h5>
              <button
                type="button"
                className="btn-close btn-close-white"
                aria-label="Закрыть"
                disabled={isSubmitting}
                onClick={onClose}
              />
            </div>

            <form
              onSubmit={handleFormSubmit}
              className="modal-body bg-dark border-top border-secondary rounded-bottom-3"
            >
              <div className="small text-body-secondary mb-3">
                Подтвердите завершение
              </div>

              <div className="row g-2 mb-3">
                <div className="col-6">
                  <label
                    htmlFor={leftInputId}
                    className="form-label small text-body-secondary text-uppercase"
                    style={RUSSO_ONE_STYLE}
                  >
                    {getTeamName(leftTeamId)}
                  </label>
                  <input
                    id={leftInputId}
                    type="number"
                    min={0}
                    inputMode="numeric"
                    disabled={isSubmitting}
                    className="form-control form-control-lg bg-body-tertiary text-light border-secondary text-center"
                    style={{
                      ...RUSSO_ONE_STYLE,
                      fontVariantNumeric: "tabular-nums",
                    }}
                    value={finalScoreLeft}
                    onChange={(e) =>
                      onChangeFinalScoreLeft(sanitizeScoreInput(e.target.value))
                    }
                  />
                </div>
                <div className="col-6">
                  <label
                    htmlFor={rightInputId}
                    className="form-label small text-body-secondary text-uppercase"
                    style={RUSSO_ONE_STYLE}
                  >
                    {getTeamName(rightTeamId)}
                  </label>
                  <input
                    id={rightInputId}
                    type="number"
                    min={0}
                    inputMode="numeric"
                    disabled={isSubmitting}
                    className="form-control form-control-lg bg-body-tertiary text-light border-secondary text-center"
                    style={{
                      ...RUSSO_ONE_STYLE,
                      fontVariantNumeric: "tabular-nums",
                    }}
                    value={finalScoreRight}
                    onChange={(e) =>
                      onChangeFinalScoreRight(sanitizeScoreInput(e.target.value))
                    }
                  />
                </div>
              </div>

              {substitutions.length > 0 && (
                <div className="bg-body-tertiary border border-secondary-subtle rounded-3 p-3 mb-3">
                  <div
                    className="small text-uppercase mb-2"
                    style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
                  >
                    Большую часть игры играл заменяющий
                  </div>
                  <div className="d-grid gap-2">
                    {substitutions.map((sub) => {
                      const switchId = `sub-most-${sub.id}`;
                      return (
                        <div
                          key={sub.id}
                          className="bg-dark border border-secondary rounded p-2"
                        >
                          <div className="small mb-1">
                            <strong>{sub.incomingPlayerName}</strong> вместо{" "}
                            <span>{sub.outgoingPlayerName}</span>{" "}
                            <span className="text-body-secondary">
                              ({getTeamName(sub.teamId)})
                            </span>
                          </div>
                          <div className="d-flex align-items-center justify-content-between gap-2">
                            <span className="small text-body-secondary">
                              {sub.playedMostOfGame
                                ? "Большую часть игры: заменяющий"
                                : "Большую часть игры: основа"}
                            </span>
                            <div className="form-check form-switch m-0">
                              <input
                                id={switchId}
                                type="checkbox"
                                role="switch"
                                className="form-check-input"
                                style={{
                                  backgroundColor: sub.playedMostOfGame
                                    ? ACCENT_COLOR
                                    : undefined,
                                  borderColor: sub.playedMostOfGame
                                    ? ACCENT_COLOR
                                    : undefined,
                                }}
                                checked={sub.playedMostOfGame}
                                disabled={isSubmitting}
                                onChange={(e) =>
                                  onToggleSubPlayedMostOfGame?.(
                                    sub.id,
                                    e.target.checked
                                  )
                                }
                              />
                            </div>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={1}
                            aria-label={`Большую часть игры играл заменяющий ${sub.incomingPlayerName}`}
                            className="form-range mt-1 mb-0"
                            disabled={isSubmitting}
                            value={sub.playedMostOfGame ? 1 : 0}
                            onChange={(e) =>
                              onToggleSubPlayedMostOfGame?.(
                                sub.id,
                                Number(e.target.value) === 1
                              )
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {errorMessage && (
                <div className="alert alert-danger py-2 small mb-3">
                  {errorMessage}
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
                  disabled={isSubmitting}
                  onClick={onClose}
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="btn flex-fill py-2 text-uppercase"
                  style={{
                    ...PRIMARY_BTN_STYLE,
                    color: DARK_INK_COLOR,
                  }}
                  disabled={isSubmitting}
                >
                  {isSubmitting
                    ? "Отправка..."
                    : errorMessage
                      ? "Повторить отправку"
                      : "Подтвердить"}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
