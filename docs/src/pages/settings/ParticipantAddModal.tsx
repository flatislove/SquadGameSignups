import React, { useEffect } from 'react';
import type { TelegramGroupRole } from '../../features/participants/participants.api';
import type { ProblemDetails } from '../../shared/api/http-client';
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
} from '../../pages/live_match/matchPage.types';
import {
  GENDER_OPTIONS,
  ROLE_OPTIONS,
  type ParticipantGender,
} from './participants.helpers';

interface ParticipantAddModalProps {
  isOpen: boolean;
  name: string;
  role: TelegramGroupRole;
  gender: ParticipantGender;
  telegramUsername: string;
  telegramId: string;
  isSaving: boolean;
  hasToken: boolean;
  hasInvalidTgId: boolean;
  error: ProblemDetails | null;
  onChangeName: (value: string) => void;
  onChangeRole: (value: TelegramGroupRole) => void;
  onChangeGender: (value: ParticipantGender) => void;
  onChangeTelegramUsername: (value: string) => void;
  onChangeTelegramId: (value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export const ParticipantAddModal: React.FC<ParticipantAddModalProps> = ({
  isOpen,
  name,
  role,
  gender,
  telegramUsername,
  telegramId,
  isSaving,
  hasToken,
  hasInvalidTgId,
  error,
  onChangeName,
  onChangeRole,
  onChangeGender,
  onChangeTelegramUsername,
  onChangeTelegramId,
  onSubmit,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSaving, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      data-bs-theme="dark"
      role="dialog"
      aria-modal="true"
      aria-labelledby="addParticipantModalTitle"
      className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3 overflow-auto"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.72)', zIndex: 1050 }}
      onClick={() => {
        if (!isSaving) onClose();
      }}
    >
      <div
        className="card bg-dark text-light border border-secondary-subtle rounded-3 shadow w-100 my-auto"
        style={{ maxWidth: '520px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="card-body">
          <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
            <h2
              id="addParticipantModalTitle"
              className="h6 text-uppercase m-0"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              Добавить участника
            </h2>
            <button
              type="button"
              className="btn-close btn-close-white"
              aria-label="Закрыть"
              disabled={isSaving}
              onClick={onClose}
            />
          </div>

          {error && (
            <div className="alert alert-danger py-2 px-3 small mb-3" role="alert">
              <div className="fw-semibold">{error.title}</div>
              {error.detail && <div className="mt-1">{error.detail}</div>}
            </div>
          )}

          {!hasToken && (
            <div className="alert alert-warning py-2 px-3 small mb-3" role="alert">
              Нет активной сессии для сохранения. Перезагрузите страницу или войдите заново.
            </div>
          )}

          <form onSubmit={onSubmit}>
            <div className="row g-2">
              <div className="col-12 col-sm-6">
                <label
                  htmlFor="participantName"
                  className="form-label small mb-1"
                >
                  Имя
                </label>
                <input
                  id="participantName"
                  type="text"
                  className="form-control bg-body-tertiary text-light border-secondary-subtle"
                  placeholder="Имя участника"
                  value={name}
                  disabled={isSaving}
                  onChange={(e) => onChangeName(e.target.value)}
                />
              </div>

              <div className="col-12 col-sm-6">
                <label
                  htmlFor="participantRole"
                  className="form-label small mb-1"
                >
                  Роль
                </label>
                <select
                  id="participantRole"
                  className="form-select bg-body-tertiary text-light border-secondary-subtle"
                  value={role}
                  disabled={isSaving}
                  onChange={(e) =>
                    onChangeRole(e.target.value as TelegramGroupRole)
                  }
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-12 col-sm-6">
                <label
                  htmlFor="participantGender"
                  className="form-label small mb-1"
                >
                  Пол
                </label>
                <select
                  id="participantGender"
                  className="form-select bg-body-tertiary text-light border-secondary-subtle"
                  value={gender}
                  disabled={isSaving}
                  onChange={(e) =>
                    onChangeGender(e.target.value as ParticipantGender)
                  }
                >
                  {GENDER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-12 col-sm-6">
                <label
                  htmlFor="participantUsername"
                  className="form-label small mb-1"
                >
                  Телеграм Username
                </label>
                <input
                  id="participantUsername"
                  type="text"
                  className="form-control bg-body-tertiary text-light border-secondary-subtle"
                  placeholder="@username"
                  value={telegramUsername}
                  disabled={isSaving}
                  onChange={(e) => onChangeTelegramUsername(e.target.value)}
                />
              </div>

              <div className="col-12">
                <label
                  htmlFor="participantTgId"
                  className="form-label small mb-1"
                >
                  Телеграм ID
                </label>
                <input
                  id="participantTgId"
                  type="text"
                  inputMode="numeric"
                  className={`form-control bg-body-tertiary text-light border-secondary-subtle ${
                    hasInvalidTgId ? 'is-invalid' : ''
                  }`}
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                  placeholder="Например, 123456789"
                  value={telegramId}
                  disabled={isSaving}
                  onChange={(e) => onChangeTelegramId(e.target.value)}
                />
                {hasInvalidTgId && (
                  <div className="invalid-feedback">
                    Введите положительное целое число.
                  </div>
                )}
              </div>
            </div>

            <div className="d-flex gap-2 mt-3">
              <button
                type="submit"
                className="btn flex-grow-1 py-2 text-uppercase"
                style={PRIMARY_BTN_STYLE}
                disabled={
                  isSaving || !name.trim() || hasInvalidTgId || !hasToken
                }
              >
                {isSaving ? 'Сохранение...' : 'Добавить участника'}
              </button>
              <button
                type="button"
                className="btn btn-outline-secondary py-2 px-3 text-uppercase"
                style={RUSSO_ONE_STYLE}
                disabled={isSaving}
                onClick={onClose}
              >
                Отмена
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
