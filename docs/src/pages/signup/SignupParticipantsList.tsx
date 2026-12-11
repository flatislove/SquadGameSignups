import React, { useEffect } from "react";
import type { PaymentStatus, SignupParticipant } from "../../features/signups/signups.api";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";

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

const paymentBadgeStyle = (status: PaymentStatus): React.CSSProperties => {
  switch (status) {
    case "approved":
      return {
        ...RUSSO_ONE_STYLE,
        backgroundColor: "#198754",
        border: `1px solid ${DARK_INK_COLOR}`,
        color: "#ffffff",
      };
    case "pending":
      return {
        ...RUSSO_ONE_STYLE,
        backgroundColor: ACCENT_COLOR,
        border: `1px solid ${DARK_INK_COLOR}`,
        color: DARK_INK_COLOR,
      };
    case "rejected":
      return {
        ...RUSSO_ONE_STYLE,
        backgroundColor: "#dc3545",
        border: `1px solid ${DARK_INK_COLOR}`,
        color: "#ffffff",
      };
    case "unpaid":
    default:
      return {
        ...RUSSO_ONE_STYLE,
        backgroundColor: DARK_INK_COLOR,
        border: "1px solid #6c757d",
        color: "#adb5bd",
      };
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
  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const renderParticipantRow = (
    participant: SignupParticipant,
    index: number,
    inReserve: boolean
  ) => {
    const isPaid =
      Boolean(participant.is_paid) || participant.payment_status === "approved";
    const rowClasses = isPaid
      ? "text-dark fw-semibold"
      : "bg-dark border border-secondary-subtle text-light";
    const rowStyle: React.CSSProperties | undefined = isPaid
      ? {
          backgroundColor: ACCENT_COLOR,
          border: `1px solid ${DARK_INK_COLOR}`,
          color: DARK_INK_COLOR,
        }
      : undefined;
    const isRowBusy = busyEntryId === participant.id;
    const isPaymentBusy = busyPaymentId === participant.id;

    return (
      <div
        key={participant.id}
        className={`d-flex align-items-center justify-content-between gap-2 px-2 py-1 rounded-2 ${rowClasses}`}
        style={rowStyle}
      >
        <div className="d-flex align-items-center gap-2 text-truncate small">
          <span
            style={{
              ...RUSSO_ONE_STYLE,
              color: isPaid ? DARK_INK_COLOR : ACCENT_COLOR,
            }}
          >
            {index + 1}.
          </span>
          <span className="text-truncate">{participant.player_name}</span>
          {inReserve && (
            <span
              className="badge border text-uppercase"
              style={{
                ...RUSSO_ONE_STYLE,
                backgroundColor: DARK_INK_COLOR,
                borderColor: "#6c757d",
                color: "#e9ecef",
              }}
            >
              Резерв
            </span>
          )}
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
                  <span
                    className="badge text-uppercase"
                    style={paymentBadgeStyle(participant.payment_status)}
                  >
                    {formatPaymentLabel(participant.payment_status)}
                  </span>
                </button>
                <ul className="dropdown-menu dropdown-menu-end bg-dark border-secondary-subtle p-2">
                  {(["unpaid", "pending", "approved", "rejected"] as PaymentStatus[]).map(
                    (status) => (
                      <li key={status}>
                        <button
                          type="button"
                          className="dropdown-item text-light py-1"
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
            <span
              className="badge text-uppercase"
              style={paymentBadgeStyle(participant.payment_status)}
            >
              {formatPaymentLabel(participant.payment_status)}
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      data-bs-theme="dark"
      className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3"
    >
      <div className="card-body p-3">
        <div className="d-flex justify-content-between align-items-center mb-2">
          <div
            className="small text-uppercase"
            style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
          >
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

        <div className="mt-3 pt-2 border-top border-secondary-subtle">
          <div
            className="small text-uppercase mb-2"
            style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
          >
            Резерв ({reserveList.length})
          </div>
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
