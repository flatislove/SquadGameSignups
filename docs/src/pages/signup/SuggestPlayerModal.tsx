import React, { useEffect, useState } from "react";
import { PRIMARY_BTN_STYLE, RUSSO_ONE_STYLE } from "../../pages/live_match/matchPage.types";

interface SuggestPlayerModalProps {
  isOpen: boolean;
  isSubmitting: boolean;
  error: string | null;
  onClearError: () => void;
  onClose: () => void;
  onSubmit: (playerName: string) => void;
}

export const SuggestPlayerModal: React.FC<SuggestPlayerModalProps> = ({
  isOpen,
  isSubmitting,
  error,
  onClearError,
  onClose,
  onSubmit,
}) => {
  const [playerName, setPlayerName] = useState("");

  useEffect(() => {
    if (isOpen) {
      setPlayerName("");
      onClearError();
    }
  }, [isOpen, onClearError]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || isSubmitting) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const trimmed = playerName.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
  };

  return (
    <div
      data-bs-theme="dark"
      className="modal d-block"
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.65)", zIndex: 1940 }}
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="modal-dialog modal-dialog-centered"
        onClick={(e) => e.stopPropagation()}
      >
        <form
          className="modal-content bg-body-tertiary text-light border border-secondary-subtle"
          onSubmit={handleSubmit}
        >
          <div className="modal-header border-secondary-subtle py-2 px-3">
            <h5 className="modal-title fs-6 text-uppercase" style={RUSSO_ONE_STYLE}>
              Предложить игрока
            </h5>
            <button
              type="button"
              className="btn-close btn-close-white"
              aria-label="Закрыть"
              disabled={isSubmitting}
              onClick={onClose}
            />
          </div>
          <div className="modal-body p-3">
            {error && (
              <div className="alert alert-danger py-1 px-2 small mb-2" role="alert">
                {error}
              </div>
            )}
            <label htmlFor="suggest-player-name" className="form-label small mb-1">
              Имя
            </label>
            <input
              id="suggest-player-name"
              type="text"
              className="form-control form-control-sm"
              placeholder="Введите имя игрока"
              required
              autoFocus
              disabled={isSubmitting}
              value={playerName}
              onChange={(e) => {
                setPlayerName(e.target.value);
                if (error) onClearError();
              }}
            />
          </div>
          <div className="modal-footer border-secondary-subtle py-2 px-3">
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              disabled={isSubmitting}
              onClick={onClose}
            >
              Отмена
            </button>
            <button
              type="submit"
              className="btn btn-sm fw-semibold"
              style={PRIMARY_BTN_STYLE}
              disabled={!playerName.trim() || isSubmitting}
            >
              {isSubmitting ? "Отправка..." : "Отправить"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
