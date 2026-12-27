import React, { useState } from "react";
import type {
  PaymentStatus,
  SignupParticipant,
  SignupStatus,
} from "../../features/signups/signups.api";
import { ACCENT_COLOR, RUSSO_ONE_STYLE } from "../../pages/live_match/matchPage.types";

interface ParticipantManageModalProps {
  participant: SignupParticipant | null;
  playerLimit: number;
  isBusy: boolean;
  onClose: () => void;
  onChangePayment: (
    participant: SignupParticipant,
    status: PaymentStatus
  ) => void;
  onMoveTo: (
    participant: SignupParticipant,
    target: SignupStatus | "confirmed_tail"
  ) => void;
  onShiftOrder: (
    participant: SignupParticipant,
    direction: "up" | "down"
  ) => void;
  onSendReminder?: (participant: SignupParticipant) => void;
  onSaveNote?: (participant: SignupParticipant, note: string) => void;
  onRemove: (participant: SignupParticipant) => void;
}

const PAYMENT_OPTIONS: Array<{ value: PaymentStatus; label: string }> = [
  { value: "paid" as PaymentStatus, label: "Оплачено" },
  { value: "pending" as PaymentStatus, label: "Проверяется" },
  { value: "unpaid" as PaymentStatus, label: "Не оплачено" },
  { value: "rejected" as PaymentStatus, label: "Отклонено" },
];

export const ParticipantManageModal: React.FC<ParticipantManageModalProps> = ({
  participant,
  playerLimit,
  isBusy,
  onClose,
  onChangePayment,
  onMoveTo,
  onShiftOrder,
  onSendReminder,
  onSaveNote,
  onRemove,
}) => {
  const [note, setNote] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!participant) return null;

  const rec = participant as unknown as Record<string, unknown>;
  const label =
    (typeof rec.name === "string" && rec.name) ||
    (typeof rec.display_name === "string" && rec.display_name) ||
    (participant.tg_user_id ? `TG ${participant.tg_user_id}` : participant.player_id);
  const currentPayment = String(participant.payment_status ?? "");

  return (
    <div
      className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
      style={{ backgroundColor: "rgba(0,0,0,0.72)", zIndex: 1060 }}
      role="dialog"
      aria-modal="true"
    >
      <div
        data-bs-theme="dark"
        className="card bg-dark text-light border border-secondary rounded-3 w-100"
        style={{ maxWidth: 420 }}
      >
        <div className="card-body p-3 d-grid gap-3">
          <div className="d-flex justify-content-between align-items-center">
            <div
              className="small text-uppercase text-truncate"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              {label}
            </div>
            <button
              type="button"
              className="btn-close btn-close-white"
              onClick={onClose}
            />
          </div>

          <div>
            <div className="small text-body-secondary mb-1">Оплата</div>
            <div className="d-flex flex-wrap gap-1">
              {PAYMENT_OPTIONS.map((opt) => (
                <button
                  key={String(opt.value)}
                  type="button"
                  disabled={isBusy}
                  className={`btn btn-sm ${
                    currentPayment === String(opt.value)
                      ? "btn-success"
                      : "btn-outline-secondary text-light"
                  }`}
                  onClick={() => onChangePayment(participant, opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="small text-body-secondary mb-1">Перемещение</div>
            <div className="d-flex flex-wrap gap-1">
              <button
                type="button"
                className="btn btn-sm btn-outline-light"
                disabled={isBusy}
                onClick={() =>
                  onMoveTo(participant, "confirmed" as SignupStatus)
                }
              >
                В основу
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-light"
                disabled={isBusy}
                onClick={() => onMoveTo(participant, "confirmed_tail")}
              >
                В конец основы ({playerLimit})
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-light"
                disabled={isBusy}
                onClick={() => onMoveTo(participant, "reserve" as SignupStatus)}
              >
                В резерв
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary text-light"
                disabled={isBusy}
                onClick={() => onShiftOrder(participant, "up")}
              >
                ↑ Выше
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary text-light"
                disabled={isBusy}
                onClick={() => onShiftOrder(participant, "down")}
              >
                ↓ Ниже
              </button>
            </div>
          </div>

          {onSaveNote && (
            <div>
              <label className="form-label small text-body-secondary mb-1">
                Заметка админа / гость
              </label>
              <div className="d-flex gap-1">
                <input
                  type="text"
                  className="form-control form-control-sm bg-body-tertiary text-light border-secondary"
                  value={note}
                  placeholder="Например: +1 друг, оплатит на месте"
                  onChange={(e) => setNote(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-outline-info"
                  disabled={isBusy}
                  onClick={() => onSaveNote(participant, note.trim())}
                >
                  Сохранить
                </button>
              </div>
            </div>
          )}

          <div className="d-flex justify-content-between align-items-center pt-2 border-top border-secondary-subtle">
            {onSendReminder ? (
              <button
                type="button"
                className="btn btn-sm btn-outline-warning"
                disabled={isBusy}
                onClick={() => onSendReminder(participant)}
              >
                Напомнить в ЛС
              </button>
            ) : (
              <span />
            )}

            {!confirmDelete ? (
              <button
                type="button"
                className="btn btn-sm btn-outline-danger"
                disabled={isBusy}
                onClick={() => setConfirmDelete(true)}
              >
                Удалить из списка
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={isBusy}
                onClick={() => onRemove(participant)}
              >
                Подтвердить удаление
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
