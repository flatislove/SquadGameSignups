import React, { useEffect, useState } from "react";
import { PRIMARY_BTN_STYLE, RUSSO_ONE_STYLE } from "../../pages/live_match/matchPage.types";

export type SuggestSignupKind = "suggested" | "plus_one";

export interface SuggestPlayerSubmission {
  playerName: string;
  signupKind: SuggestSignupKind;
  note?: string;
}

interface SuggestPlayerModalProps {
  isOpen: boolean;
  isSubmitting: boolean;
  error: string | null;
  allowPlusOne?: boolean;
  suggestedCount?: number;
  maxSuggestedPlayers?: number;
  onClearError: () => void;
  onClose: () => void;
  onSubmit: (playerName: string, options?: SuggestPlayerSubmission) => void;
}

export const SuggestPlayerModal: React.FC<SuggestPlayerModalProps> = ({
  isOpen,
  isSubmitting,
  error,
  allowPlusOne = true,
  suggestedCount = 0,
  maxSuggestedPlayers = 0,
  onClearError,
  onClose,
  onSubmit,
}) => {
  const [playerName, setPlayerName] = useState("");
  const [signupKind, setSignupKind] = useState<SuggestSignupKind>("suggested");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (isOpen) {
      setPlayerName("");
      setSignupKind("suggested");
      setNote("");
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

  const limitReached =
    maxSuggestedPlayers > 0 && suggestedCount >= maxSuggestedPlayers;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || limitReached) return;
    const trimmed = playerName.trim();
    if (!trimmed) return;
    const trimmedNote = note.trim();
    onSubmit(trimmed, {
      playerName: trimmed,
      signupKind,
      ...(trimmedNote ? { note: trimmedNote } : {}),
    });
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
              {signupKind === "plus_one" ? "Добавить гостя +1" : "Предложить игрока"}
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
            {limitReached && (
              <div className="alert alert-warning py-1 px-2 small mb-2" role="status">
                Достигнут лимит предложенных игроков ({maxSuggestedPlayers}).
              </div>
            )}

            {allowPlusOne && (
              <div className="btn-group w-100 mb-2" role="group" aria-label="Тип записи">
                <button
                  type="button"
                  className={`btn btn-sm ${
                    signupKind === "suggested"
                      ? "btn-outline-warning active"
                      : "btn-outline-secondary text-light"
                  }`}
                  disabled={isSubmitting}
                  onClick={() => setSignupKind("suggested")}
                >
                  Предложить
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${
                    signupKind === "plus_one"
                      ? "btn-outline-info active"
                      : "btn-outline-secondary text-light"
                  }`}
                  disabled={isSubmitting}
                  onClick={() => setSignupKind("plus_one")}
                >
                  Гость +1
                </button>
              </div>
            )}

            <label htmlFor="suggest-player-name" className="form-label small mb-1">
              Имя
            </label>
            <input
              id="suggest-player-name"
              type="text"
              className="form-control form-control-sm mb-2"
              placeholder="Введите имя игрока"
              required
              autoFocus
              disabled={isSubmitting || limitReached}
              value={playerName}
              onChange={(e) => {
                setPlayerName(e.target.value);
                if (error) onClearError();
              }}
            />

            <label htmlFor="suggest-player-note" className="form-label small mb-1">
              Комментарий (необязательно)
            </label>
            <input
              id="suggest-player-note"
              type="text"
              className="form-control form-control-sm"
              placeholder="Например: связующий, оплатит на месте"
              disabled={isSubmitting || limitReached}
              value={note}
              onChange={(e) => setNote(e.target.value)}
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
              disabled={!playerName.trim() || isSubmitting || limitReached}
            >
              {isSubmitting ? "Отправка..." : "Отправить"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
