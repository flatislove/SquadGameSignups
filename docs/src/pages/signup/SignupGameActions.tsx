import React from "react";
import { PRIMARY_BTN_STYLE, RUSSO_ONE_STYLE } from "../../pages/live_match/matchPage.types";
import { UserPlusIcon } from "./signupGameDetails.helpers";

interface SignupGameActionsProps {
  isUserSignedUp: boolean;
  canSignupToGame: boolean;
  isGameStarted: boolean;
  isGameClosed: boolean;
  isMainFull: boolean;
  confirmCancel: boolean;
  lateCancelWarning: boolean;
  actionError: string | null;
  suggestError: string | null;
  suggestMessage: string | null;
  suggestOpen: boolean;
  signupPending: boolean;
  cancelPending: boolean;
  suggestPending: boolean;
  onSignup: () => void;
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
  confirmCancel,
  lateCancelWarning,
  actionError,
  suggestError,
  suggestMessage,
  suggestOpen,
  signupPending,
  cancelPending,
  suggestPending,
  onSignup,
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
        <div className="d-flex align-items-stretch gap-2">
          <button
            type="button"
            className="btn flex-grow-1 py-2 text-uppercase"
            style={PRIMARY_BTN_STYLE}
            disabled={signupPending}
            onClick={onSignup}
          >
            {signupPending ? "Записываем..." : isMainFull ? "Записаться в резерв" : "Записаться"}
          </button>
          <button
            type="button"
            className="btn btn-outline-secondary d-inline-flex align-items-center justify-content-center px-3"
            aria-label="Предложить игрока"
            title="Предложить игрока"
            disabled={isGameClosed || suggestPending}
            onClick={onOpenSuggest}
          >
            <UserPlusIcon />
          </button>
        </div>
      ) : (
        <div className="alert alert-secondary py-2 px-3 small mb-0">
          {isGameStarted ? "Игра уже стартовала — запись закрыта." : "Запись на эту игру недоступна."}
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
            aria-label="Предложить игрока"
            title="Предложить игрока"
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
            {lateCancelWarning
              ? "До начала игры осталось 3 часа или меньше — отмена будет отмечена как поздняя (возможен штраф/решение админа). Подтвердить?"
              : "Подтвердить отмену записи? Запись будет удалена из базы, а первый из резерва перейдёт в основной список."}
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
