import React, { useEffect, useId } from "react";

export interface FinishMatchModalProps {
  matchNumber: number;
  leftTeamId: string;
  rightTeamId: string;
  finalScoreLeft: string;
  finalScoreRight: string;
  isSubmitting: boolean;
  errorMessage: string | null;
  getTeamName: (teamId: string) => string;
  onChangeFinalScoreLeft: (value: string) => void;
  onChangeFinalScoreRight: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}

const ACCENT_COLOR = "#d98a00";
const DARK_INK_COLOR = "#1e2024";
const RUSSO_ONE_STYLE: React.CSSProperties = {
  fontFamily: '"Russo One", sans-serif',
  fontWeight: 400,
};

const PRIMARY_BTN_STYLE: React.CSSProperties = {
  ...RUSSO_ONE_STYLE,
  backgroundColor: ACCENT_COLOR,
  borderColor: ACCENT_COLOR,
  color: DARK_INK_COLOR,
};

function ensureRussoOneFontLoaded(): void {
  if (typeof document === "undefined") {
    return;
  }
  const linkId = "google-font-russo-one";
  if (document.getElementById(linkId)) {
    return;
  }
  const link = document.createElement("link");
  link.id = linkId;
  link.rel = "stylesheet";
  link.href =
    "https://fonts.googleapis.com/css2?family=Russo+One&subset=cyrillic&display=swap";
  document.head.appendChild(link);
}

function sanitizeScoreInput(raw: string): string {
  if (raw === "") return "";
  const parsed = Number(raw);
  if (Number.isNaN(parsed)) return "";
  return String(Math.max(0, Math.floor(parsed)));
}

export const FinishMatchModal: React.FC<FinishMatchModalProps> = ({
  matchNumber,
  leftTeamId,
  rightTeamId,
  finalScoreLeft,
  finalScoreRight,
  isSubmitting,
  errorMessage,
  getTeamName,
  onChangeFinalScoreLeft,
  onChangeFinalScoreRight,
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
                Счёт подставлен — при необходимости измените и подтвердите завершение.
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
                    style={{ ...RUSSO_ONE_STYLE, fontVariantNumeric: "tabular-nums" }}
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
                    style={{ ...RUSSO_ONE_STYLE, fontVariantNumeric: "tabular-nums" }}
                    value={finalScoreRight}
                    onChange={(e) =>
                      onChangeFinalScoreRight(sanitizeScoreInput(e.target.value))
                    }
                  />
                </div>
              </div>

              {errorMessage && (
                <div className="alert alert-danger py-2 small mb-3">{errorMessage}</div>
              )}

              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn flex-fill py-2 text-uppercase"
                  style={PRIMARY_BTN_STYLE}
                  disabled={isSubmitting}
                  onClick={onClose}
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="btn flex-fill py-2 text-uppercase"
                  style={PRIMARY_BTN_STYLE}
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
