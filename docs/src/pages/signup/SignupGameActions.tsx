import React from "react";
import { PRIMARY_BTN_STYLE, RUSSO_ONE_STYLE } from "../../pages/live_match/matchPage.types";
import { UserPlusIcon } from "./signupGameDetails.helpers";

interface SignupGameActionsProps {
  isUserSignedUp: boolean;
  canSignupToGame: boolean;
  isGameStarted: boolean;
  isGameClosed: boolean;
  isMainFull: boolean;
  allowVoluntaryReserve?: boolean;
  confirmCancel: boolean;
  actionError: string | null;
  suggestError: string | null;
  suggestMessage: string | null;
  suggestOpen: boolean;
  signupPending: boolean;
  cancelPending: boolean;
  suggestPending: boolean;
  onSignup: () => void;
  onSignupReserve?: () => void;
  onRequestCancel: () => void;
  onConfirmCancel: () => void;
  onKeepCancel: () => void;
  onOpenSuggest: () => void;
}

export const SignupGameActions: React.FC<SignupGameActionsProps> = ({
  isUserSignedUp,
  canSignupToGame,
  isGameStarted,
  isGameClosed,
  isMainFull,
  allowVoluntaryReserve = false,
  confirmCancel,
  actionError,
  suggestError,
  suggestMessage,
  suggestOpen,
  signupPending,
  cancelPending,
  suggestPending,
  onSignup,
  onSignupReserve,
  onRequestCancel,
  onConfirmCancel,
  onKeepCancel,
  onOpenSuggest,
}) => (
  <div className="mb-3">
    {actionError && (
      <div className="alert alert-danger py-1 px-2 small mb-2" role="alert">
        {actionError}
      </div>
    )}
    {suggestError && !suggestOpen && (
      <div className="alert alert-danger py-1 px-2 small mb-2" role="alert">
        {suggestError}
      </div>
    )}
    {suggestMessage && (
      <div className="alert alert-success py-1 px-2 small mb-2" role="status">
        {suggestMessage}
      </div>
    )}

    {!isUserSignedUp ? (
      canSignupToGame ? (
        <div className="d-grid gap-2">
          <div className="d-flex align-items-stretch gap-2">
            <button
              type="button"
              className="btn flex-grow-1 py-2 text-uppercase"
              style={PRIMARY_BTN_STYLE}
              disabled={signupPending}
              onClick={onSignup}
            >
              {signupPending
                ? "Записываем..."
                : isMainFull
                  ? "Записаться в резерв"
                  : "Записаться"}
            </button>
            <button
              type="button"
              className="btn btn-outline-secondary d-inline-flex align-items-center justify-content-center px-3"
              aria-label="Предложить игрока или +1"
              title="Предложить игрока или +1"
              disabled={isGameClosed || suggestPending}
              onClick={onOpenSuggest}
            >
              <UserPlusIcon />
            </button>
          </div>
          {allowVoluntaryReserve && !isMainFull && onSignupReserve ? (
            <button
              type="button"
              className="btn btn-outline-secondary text-light btn-sm py-1"
              disabled={signupPending}
              onClick={onSignupReserve}
            >
              Записаться в резерв
            </button>
          ) : null}
        </div>
      ) : (
        <div className="alert alert-secondary py-2 px-3 small mb-0">
          {isGameStarted
            ? "Игра уже стартовала — запись закрыта."
            : "Запись на эту игру недоступна."}
        </div>
      )
    ) : !confirmCancel ? (
      !isGameClosed && (
        <div className="d-flex align-items-stretch gap-2">
          <button
            type="button"
            className="btn flex-grow-1 py-2 text-uppercase"
            style={PRIMARY_BTN_STYLE}
            disabled={cancelPending}
            onClick={onRequestCancel}
          >
            Отменить запись
          </button>
          <button
            type="button"
            className="btn btn-outline-secondary d-inline-flex align-items-center justify-content-center px-3"
            aria-label="Предложить игрока или +1"
            title="Предложить игрока или +1"
            disabled={suggestPending}
            onClick={onOpenSuggest}
          >
            <UserPlusIcon />
          </button>
        </div>
      )
    ) : (
      <div className="card bg-body-tertiary text-light border-danger rounded-3">
        <div className="card-body p-2">
          <div className="small fw-semibold mb-2">
            Подтвердить отмену записи? Привязанные +1 сохраняются; следующий
            игрок из резерва перейдёт в основной список.
          </div>
          <div className="d-flex gap-2">
            <button
              type="button"
              className="btn btn-danger btn-sm flex-fill text-uppercase"
              style={RUSSO_ONE_STYLE}
              disabled={cancelPending}
              onClick={onConfirmCancel}
            >
              {cancelPending ? "Удаляем..." : "Да, отменить"}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm flex-fill text-uppercase"
              style={RUSSO_ONE_STYLE}
              disabled={cancelPending}
              onClick={onKeepCancel}
            >
              Оставить
            </button>
          </div>
        </div>
      </div>
    )}
  </div>
);
