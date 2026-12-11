import React from "react";
import type { PaymentStatus, SignupParticipant } from "../../features/signups/signups.api";

export interface ReceiptCheckResponse {
  success?: boolean;
  duplicate?: boolean;
  status?: PaymentStatus | string;
  payment_status?: PaymentStatus | string;
  auto_approved?: boolean;
  reason?: string;
  message?: string;
  receipt_number?: string | null;
  extracted_amount?: number | string | null;
  recognized_amount?: number | string | null;
  expected_amount?: number | string | null;
  new_balance?: number | null;
}

interface SignupParticipantsListProps {
  confirmedList: SignupParticipant[];
  reserveList: SignupParticipant[];
  playerLimit: number;
  canManage: boolean;
  busyEntryId: string | null;
  busyPaymentId: string | null;
  isStatusPending: boolean;
  isPaymentPending: boolean;
  isRemovePending: boolean;
  onToggleStatus: (participant: SignupParticipant) => void;
  onChangePayment: (participant: SignupParticipant, nextStatus: PaymentStatus) => void;
  onRemoveParticipant: (participant: SignupParticipant) => void;
}

const formatPaymentLabel = (status: PaymentStatus): string => {
  switch (status) {
    case "approved":
      return "Оплачено";
    case "pending":
      return "В обработке";
    case "rejected":
      return "Отклонено";
    case "unpaid":
    default:
      return "Не оплачено";
  }
};

const paymentBadgeVariant = (status: PaymentStatus): string => {
  switch (status) {
    case "approved":
      return "text-bg-success";
    case "pending":
      return "text-bg-warning text-dark";
    case "rejected":
      return "text-bg-danger";
    case "unpaid":
    default:
      return "text-bg-secondary";
  }
};

export const SignupParticipantsList: React.FC<SignupParticipantsListProps> = ({
  confirmedList,
  reserveList,
  playerLimit,
  canManage,
  busyEntryId,
  busyPaymentId,
  isStatusPending,
  isPaymentPending,
  isRemovePending,
  onToggleStatus,
  onChangePayment,
  onRemoveParticipant,
}) => {
  const renderParticipantRow = (
    participant: SignupParticipant,
    index: number,
    inReserve: boolean
  ) => {
    const isPaid =
      Boolean(participant.is_paid) || participant.payment_status === "approved";
    const rowClasses = isPaid
      ? "bg-warning text-dark border border-warning fw-semibold"
      : "bg-body-secondary border border-secondary-subtle text-body";
    const isRowBusy = busyEntryId === participant.id;
    const isPaymentBusy = busyPaymentId === participant.id;

    return (
      <div
        key={participant.id}
        className={`d-flex align-items-center justify-content-between gap-2 px-2 py-1 rounded-2 ${rowClasses}`}
      >
        <div className="d-flex align-items-center gap-2 text-truncate small">
          <span className="fw-bold">{index + 1}.</span>
          <span className="text-truncate">{participant.player_name}</span>
          {inReserve && <span className="badge text-bg-secondary">Резерв</span>}
        </div>

        <div className="d-flex align-items-center gap-1 flex-shrink-0">
          {canManage ? (
            <>
              <button
                type="button"
                className={`btn btn-sm ${participant.signup_status === "confirmed" ? "btn-outline-success" : "btn-outline-primary"} border py-0 px-2`}
                title={
                  participant.signup_status === "confirmed"
                    ? "Переместить в резерв"
                    : "Переместить в основу"
                }
                aria-label={
                  participant.signup_status === "confirmed"
                    ? "Переместить в резерв"
                    : "Переместить в основу"
                }
                disabled={isRowBusy || isStatusPending}
                onClick={() => onToggleStatus(participant)}
              >
                {participant.signup_status === "confirmed" ? "📋" : "⭐"}
              </button>

              <div className="dropdown d-inline-block">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary dropdown-toggle split-border-right py-0"
                  data-bs-toggle="dropdown"
                  aria-expanded="false"
                  aria-label={formatPaymentLabel(participant.payment_status)}
                  disabled={isPaymentBusy || isPaymentPending}
                >
                  <span className={`badge ${paymentBadgeVariant(participant.payment_status)}`}>
                    {formatPaymentLabel(participant.payment_status)}
                  </span>
                </button>
                <ul className="dropdown-menu dropdown-menu-end p-2">
                  {(["unpaid", "pending", "approved", "rejected"] as PaymentStatus[]).map(
                    (status) => (
                      <li key={status}>
                        <button
                          type="button"
                          className="dropdown-item py-1"
                          disabled={status === participant.payment_status || isPaymentBusy}
                          onClick={() => onChangePayment(participant, status)}
                        >
                          {formatPaymentLabel(status)}
                        </button>
                      </li>
                    )
                  )}
                </ul>
              </div>

              <button
                type="button"
                className="btn btn-sm btn-outline-danger py-0 px-2"
                title="Удалить игрока из списка"
                aria-label="Удалить игрока из списка"
                disabled={isRowBusy || isRemovePending}
                onClick={() => onRemoveParticipant(participant)}
              >
                ×
              </button>
            </>
          ) : (
            <span className={`badge ${paymentBadgeVariant(participant.payment_status)}`}>
              {formatPaymentLabel(participant.payment_status)}
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="card bg-body-tertiary border">
      <div className="card-body p-3">
        <div className="d-flex justify-content-between align-items-center mb-2">
          <div className="fw-bold small">
            Записаны ({confirmedList.length}/{playerLimit})
          </div>
        </div>

        {confirmedList.length === 0 ? (
          <div className="small text-body-secondary py-1">Пока никто не записан.</div>
        ) : (
          <div className="d-flex flex-column gap-1">
            {confirmedList.map((participant, idx) => renderParticipantRow(participant, idx, false))}
          </div>
        )}

        <div className="mt-3 pt-2 border-top">
          <div className="fw-bold small mb-2">Резерв ({reserveList.length})</div>
          {reserveList.length === 0 ? (
            <div className="small text-body-secondary">Резерв пуст.</div>
          ) : (
            <div className="d-flex flex-column gap-1">
              {reserveList.map((participant, idx) =>
                renderParticipantRow(participant, confirmedList.length + idx, true)
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
