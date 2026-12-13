import React, { useEffect, useState } from "react";
import type {
  PaymentStatus,
  SignupParticipant,
} from "../../features/signups/signups.api";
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
  busyEntryId?: string | null;
  busyPaymentId?: string | null;
  isStatusPending?: boolean;
  isPaymentPending?: boolean;
  isRemovePending?: boolean;
  onToggleStatus?: (participant: SignupParticipant) => void;
  onChangePayment?: (
    participant: SignupParticipant,
    nextStatus: PaymentStatus
  ) => void;
  onRemoveParticipant?: (participant: SignupParticipant) => void;
}

const PAYMENT_STATUSES: PaymentStatus[] = [
  "unpaid",
  "pending",
  "approved",
  "rejected",
];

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

const MoveRosterIcon: React.FC<{ toReserve: boolean }> = ({ toReserve }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {toReserve ? (
      <>
        <line x1="12" y1="5" x2="12" y2="19" />
        <polyline points="19 12 12 19 5 12" />
      </>
    ) : (
      <>
        <line x1="12" y1="19" x2="12" y2="5" />
        <polyline points="5 12 12 5 19 12" />
      </>
    )}
  </svg>
);

const RemoveIcon: React.FC = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

export const SignupParticipantsList: React.FC<SignupParticipantsListProps> = ({
  confirmedList,
  reserveList,
  playerLimit,
  canManage,
  busyEntryId = null,
  busyPaymentId = null,
  isStatusPending = false,
  isPaymentPending = false,
  isRemovePending = false,
  onToggleStatus,
  onChangePayment,
  onRemoveParticipant,
}) => {
  const [openPaymentMenuId, setOpenPaymentMenuId] = useState<string | null>(
    null
  );

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    if (busyPaymentId) {
      setOpenPaymentMenuId(null);
    }
  }, [busyPaymentId]);

  useEffect(() => {
    if (!openPaymentMenuId) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenPaymentMenuId(null);
      }
    };
    const handleDocumentClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest(`[data-payment-menu-id="${openPaymentMenuId}"]`)) {
        setOpenPaymentMenuId(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("click", handleDocumentClick);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("click", handleDocumentClick);
    };
  }, [openPaymentMenuId]);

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
    const isAnyRowBusy = isRowBusy || isPaymentBusy;
    const isConfirmed = participant.signup_status === "confirmed";
    const isMenuOpen = openPaymentMenuId === participant.id;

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
              fontVariantNumeric: "tabular-nums",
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
                className="btn btn-sm bg-dark text-light border border-secondary-subtle py-0 px-2 d-inline-flex align-items-center"
                title={
                  isConfirmed ? "Переместить в резерв" : "Переместить в основу"
                }
                aria-label={
                  isConfirmed ? "Переместить в резерв" : "Переместить в основу"
                }
                disabled={isAnyRowBusy || isStatusPending || !onToggleStatus}
                onClick={() => onToggleStatus?.(participant)}
              >
                <MoveRosterIcon toReserve={isConfirmed} />
              </button>

              <div
                className="position-relative d-inline-block"
                data-payment-menu-id={participant.id}
              >
                <button
                  type="button"
                  className="btn btn-sm bg-dark text-light border border-secondary-subtle dropdown-toggle py-0 px-1"
                  aria-expanded={isMenuOpen}
                  aria-label={`Оплата: ${formatPaymentLabel(participant.payment_status)}`}
                  disabled={isAnyRowBusy || isPaymentPending || !onChangePayment}
                  onClick={() =>
                    setOpenPaymentMenuId((prev) =>
                      prev === participant.id ? null : participant.id
                    )
                  }
                >
                  <span
                    className="badge text-uppercase"
                    style={paymentBadgeStyle(participant.payment_status)}
                  >
                    {isPaymentBusy
                      ? "..."
                      : formatPaymentLabel(participant.payment_status)}
                  </span>
                </button>

                {isMenuOpen && (
                  <div
                    className="position-absolute end-0 mt-1 rounded-2 bg-dark border border-secondary-subtle shadow p-1"
                    style={{ zIndex: 20, minWidth: "150px" }}
                  >
                    {PAYMENT_STATUSES.map((status) => (
                      <button
                        key={status}
                        type="button"
                        className="btn btn-sm w-100 text-start text-light py-1 px-2"
                        disabled={
                          status === participant.payment_status || isPaymentBusy
                        }
                        onClick={() => {
                          setOpenPaymentMenuId(null);
                          onChangePayment?.(participant, status);
                        }}
                      >
                        {formatPaymentLabel(status)}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                className="btn btn-sm btn-danger py-0 px-2 d-inline-flex align-items-center"
                title="Удалить игрока из списка"
                aria-label="Удалить игрока из списка"
                disabled={isAnyRowBusy || isRemovePending || !onRemoveParticipant}
                onClick={() => {
                  if (openPaymentMenuId === participant.id) {
                    setOpenPaymentMenuId(null);
                  }
                  onRemoveParticipant?.(participant);
                }}
              >
                <RemoveIcon />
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
      style={{ fontVariantNumeric: "tabular-nums" }}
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
          <div className="small text-body-secondary py-1">
            Пока никто не записан.
          </div>
        ) : (
          <div className="d-flex flex-column gap-1">
            {confirmedList.map((participant, idx) =>
              renderParticipantRow(participant, idx, false)
            )}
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
                renderParticipantRow(
                  participant,
                  confirmedList.length + idx,
                  true
                )
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
