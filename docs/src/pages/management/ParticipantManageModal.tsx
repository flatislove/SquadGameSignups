import React, { useEffect, useState } from "react";
import type {
  PaymentStatus,
  SignupParticipant,
  SignupStatus,
} from "../../features/signups/signups.api";
import { ACCENT_COLOR, RUSSO_ONE_STYLE } from "../../pages/live_match/matchPage.types";

export interface PaymentChangeOptions {
  paymentDueAt?: string | null;
  clearDueAt?: boolean;
}

interface ParticipantManageModalProps {
  participant: SignupParticipant | null;
  playerLimit: number;
  wildcardSlots?: number;
  isBusy: boolean;
  onClose: () => void;
  onChangePayment: (
    participant: SignupParticipant,
    status: PaymentStatus,
    options?: PaymentChangeOptions
  ) => void;
  onMoveTo: (
    participant: SignupParticipant,
    target: SignupStatus | "confirmed_tail" | "wildcard"
  ) => void;
  onShiftOrder: (
    participant: SignupParticipant,
    direction: "up" | "down"
  ) => void;
  onToggleSkipPromotion?: (
    participant: SignupParticipant,
    skipNextPromotion: boolean
  ) => void;
  onSendReminder?: (participant: SignupParticipant) => void;
  onSaveNote?: (participant: SignupParticipant, note: string) => void;
  onRemove: (
    participant: SignupParticipant,
    options?: { rejectPlusOne?: boolean }
  ) => void;
}

const PAYMENT_OPTIONS: Array<{ value: PaymentStatus; label: string }> = [
  { value: "approved" as PaymentStatus, label: "Оплачено" },
  { value: "deposit" as PaymentStatus, label: "Депозит" },
  { value: "waived" as PaymentStatus, label: "Без дедлайна" },
  { value: "pending" as PaymentStatus, label: "Проверяется" },
  { value: "unpaid" as PaymentStatus, label: "Не оплачено" },
  { value: "refunded" as PaymentStatus, label: "Возврат" },
  { value: "rejected" as PaymentStatus, label: "Отклонено" },
];

function extractParticipantNote(participant: SignupParticipant): string {
  const rec = participant as unknown as Record<string, unknown>;
  if (typeof rec.note === "string") return rec.note;
  if (typeof rec.admin_note === "string") return rec.admin_note;
  return "";
}

function formatDueAtLabel(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export const ParticipantManageModal: React.FC<ParticipantManageModalProps> = ({
  participant,
  playerLimit,
  wildcardSlots = 0,
  isBusy,
  onClose,
  onChangePayment,
  onMoveTo,
  onShiftOrder,
  onToggleSkipPromotion,
  onSendReminder,
  onSaveNote,
  onRemove,
}) => {
  const [note, setNote] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!participant) return;
    setNote(extractParticipantNote(participant));
    setConfirmDelete(false);
  }, [participant]);

  useEffect(() => {
    if (!participant) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isBusy) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [participant, isBusy, onClose]);

  if (!participant) return null;

  const rec = participant as unknown as Record<string, unknown>;
  const label =
    (typeof rec.name === "string" && rec.name.trim()) ||
    (typeof rec.display_name === "string" && rec.display_name.trim()) ||
    (participant.tg_user_id ? `TG ${participant.tg_user_id}` : participant.player_id);
  const currentPayment = String(participant.payment_status ?? "");
  const rawKind = String(participant.signup_kind ?? "");
  const isPlusOne =
    rawKind === "plus_one" ||
    rawKind === "guest_plus_one" ||
    participant.signup_status === "suggested";
  const skipPromotion = Boolean(participant.skip_next_promotion);
  const dueTimeLabel = formatDueAtLabel(participant.payment_due_at);

  const extendDeadlineByHours = (hours: number) => {
    const nextIso = new Date(Date.now() + hours * 3600 * 1000).toISOString();
    const nextStatus = (
      currentPayment === "approved" ||
      currentPayment === "deposit" ||
      currentPayment === "waived"
        ? "unpaid"
        : currentPayment || "unpaid"
    ) as PaymentStatus;
    onChangePayment(participant, nextStatus, { paymentDueAt: nextIso });
  };

  return (
    <div
      className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
      style={{ backgroundColor: "rgba(0,0,0,0.72)", zIndex: 1060 }}
      role="dialog"
      aria-modal="true"
      onClick={() => {
        if (!isBusy) onClose();
      }}
    >
      <div
        data-bs-theme="dark"
        className="card bg-dark text-light border border-secondary rounded-3 w-100"
        style={{ maxWidth: 440, fontVariantNumeric: "tabular-nums" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="card-body p-3 d-grid gap-3">
          <div className="d-flex justify-content-between align-items-center gap-2">
            <div className="d-flex align-items-center gap-2 min-w-0">
              <div
                className="small text-uppercase text-truncate"
                style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
              >
                {label}
              </div>
              {isPlusOne ? (
                <span className="badge text-bg-secondary flex-shrink-0">+1</span>
              ) : null}
              {participant.is_wildcard ? (
                <span className="badge text-bg-warning flex-shrink-0">WC</span>
              ) : null}
            </div>
            <button
              type="button"
              className="btn-close btn-close-white flex-shrink-0"
              aria-label="Закрыть"
              disabled={isBusy}
              onClick={onClose}
            />
          </div>

          <div>
            <div className="d-flex justify-content-between align-items-center small text-body-secondary mb-1">
              <span>Оплата</span>
              {dueTimeLabel ? (
                <span className="text-warning">Дедлайн: {dueTimeLabel}</span>
              ) : null}
            </div>
            <div className="d-flex flex-wrap gap-1">
              {PAYMENT_OPTIONS.map((opt) => {
                const isSelected = currentPayment === String(opt.value);
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    disabled={isBusy}
                    aria-pressed={isSelected}
                    className={`btn btn-sm ${
                      isSelected
                        ? "btn-success"
                        : "btn-outline-secondary text-light"
                    }`}
                    onClick={() => onChangePayment(participant, opt.value)}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <div className="d-flex flex-wrap gap-1 mt-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-warning"
                disabled={isBusy}
                onClick={() => extendDeadlineByHours(1)}
              >
                +1 ч дедлайн
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-warning"
                disabled={isBusy}
                onClick={() => extendDeadlineByHours(3)}
              >
                +3 ч дедлайн
              </button>
              {dueTimeLabel ? (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary text-light"
                  disabled={isBusy}
                  onClick={() =>
                    onChangePayment(
                      participant,
                      (currentPayment || "unpaid") as PaymentStatus,
                      { clearDueAt: true }
                    )
                  }
                >
                  Снять дедлайн
                </button>
              ) : null}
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
              {wildcardSlots > 0 ? (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-warning"
                  disabled={isBusy}
                  onClick={() => onMoveTo(participant, "wildcard")}
                >
                  Wild Card ({wildcardSlots})
                </button>
              ) : null}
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
                className="btn btn-sm btn-outline-info"
                disabled={isBusy}
                onClick={() =>
                  onMoveTo(participant, "pending_payment" as SignupStatus)
                }
              >
                В оплату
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
            {onToggleSkipPromotion ? (
              <div className="form-check form-switch mt-2">
                <input
                  id={`skip-promo-${participant.id}`}
                  type="checkbox"
                  className="form-check-input"
                  checked={skipPromotion}
                  disabled={isBusy}
                  onChange={(e) =>
                    onToggleSkipPromotion(participant, e.target.checked)
                  }
                />
                <label
                  htmlFor={`skip-promo-${participant.id}`}
                  className="form-check-label small text-light"
                >
                  Пропустить следующий промоут из резерва
                </label>
              </div>
            ) : null}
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
                  disabled={isBusy}
                  placeholder="Например: +1 друг, оплатит на месте"
                  onChange={(e) => setNote(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-outline-info flex-shrink-0"
                  disabled={isBusy}
                  onClick={() => onSaveNote(participant, note.trim())}
                >
                  Сохранить
                </button>
              </div>
            </div>
          )}

          <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 pt-2 border-top border-secondary-subtle">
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
                {isPlusOne ? "Отклонить +1" : "Удалить из списка"}
              </button>
            ) : (
              <div className="d-flex gap-1">
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={isBusy}
                  onClick={() =>
                    onRemove(participant, { rejectPlusOne: isPlusOne })
                  }
                >
                  Подтвердить удаление
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary text-light"
                  disabled={isBusy}
                  onClick={() => setConfirmDelete(false)}
                >
                  Отмена
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
