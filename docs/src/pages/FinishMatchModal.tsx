import React from "react";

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
  return (
    <div
      className="modal fade show d-block bg-dark bg-opacity-75"
      role="dialog"
      aria-modal="true"
      onClick={() => !isSubmitting && onClose()}
    >
      <div
        className="modal-dialog modal-dialog-centered px-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-content bg-dark text-light border border-secondary">
          <div className="modal-header border-secondary">
            <h5 className="modal-title fs-6 fw-bold mb-0">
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

          <div className="modal-body">
            <div className="small text-secondary mb-3">
              Счёт подставлен — при необходимости измените и подтвердите завершение.
            </div>

            <div className="row g-2 mb-3">
              <div className="col-6">
                <label className="form-label small text-secondary">
                  {getTeamName(leftTeamId)}
                </label>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  className="form-control form-control-lg bg-dark text-light border-secondary text-center fw-bold"
                  value={finalScoreLeft}
                  onChange={(e) => onChangeFinalScoreLeft(e.target.value)}
                />
              </div>
              <div className="col-6">
                <label className="form-label small text-secondary">
                  {getTeamName(rightTeamId)}
                </label>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  className="form-control form-control-lg bg-dark text-light border-secondary text-center fw-bold"
                  value={finalScoreRight}
                  onChange={(e) => onChangeFinalScoreRight(e.target.value)}
                />
              </div>
            </div>

            {errorMessage && (
              <div className="alert alert-danger py-2 small mb-3">{errorMessage}</div>
            )}

            <div className="d-flex gap-2">
              <button
                type="button"
                className="btn btn-outline-secondary text-light flex-fill py-2"
                disabled={isSubmitting}
                onClick={onClose}
              >
                Отмена
              </button>
              <button
                type="button"
                className="btn btn-success flex-fill py-2 fw-semibold"
                disabled={isSubmitting}
                onClick={onConfirm}
              >
                {isSubmitting
                  ? "Отправка..."
                  : errorMessage
                    ? "Повторить отправку"
                    : "Подтвердить"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};