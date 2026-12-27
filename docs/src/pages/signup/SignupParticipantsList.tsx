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
import type { ReceiptRecipientOption } from "./PaymentReceiptModal";

export type { ReceiptCheckResponse, ReceiptRecipientOption } from "./PaymentReceiptModal";

function normalizePaymentStatus(status?: PaymentStatus | string | null): PaymentStatus {
  switch (status) {
    case "approved":
    case "pending":
    case "rejected":
    case "unpaid":
      return status;
    default:
      return "unpaid";
  }
}

function resolveParticipantPaid(participant: SignupParticipant): boolean {
  if (participant.signup_status === "suggested" || participant.signup_status === "cancelled") {
    return false;
  }
  if (participant.payment_status) {
    return normalizePaymentStatus(participant.payment_status) === "approved";
  }
  return Boolean(participant.is_paid);
}

export function extractUnpaidReceiptRecipients(
  confirmedList: SignupParticipant[],
  reserveList: SignupParticipant[],
): ReceiptRecipientOption[] {
  const seen = new Set<string>();
  const result: ReceiptRecipientOption[] = [];

  for (const participant of [...confirmedList, ...reserveList]) {
    if (resolveParticipantPaid(participant)) continue;

    const targetId = String(participant.player_id || participant.id || "").trim();
    if (!targetId || seen.has(targetId)) continue;
    seen.add(targetId);

    const displayName =
      String(participant.player_name ?? "").trim() || `Игрок ${result.length + 1}`;

    result.push({
      id: targetId,
      name: displayName,
      payment_status: normalizePaymentStatus(participant.payment_status),
    });
  }

  return result;
}

export interface SignupParticipantsListProps {
  confirmedList: SignupParticipant[];
  reserveList: SignupParticipant[];
  suggestedList?: SignupParticipant[];
  playerLimit: number;
  canManage: boolean;
  busyEntryId?: string | null;
  busyPaymentId?: string | null;
  isStatusPending?: boolean;
  isPaymentPending?: boolean;
  isRemovePending?: boolean;
  onToggleStatus?: (participant: SignupParticipant) => void;
  onApproveSuggested?: (participant: SignupParticipant) => void;
  onChangePayment?: (
    participant: SignupParticipant,
    nextStatus: PaymentStatus,
  ) => void;
  onOpenPaymentModal?: (participant: SignupParticipant) => void;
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

const ApproveIcon: React.FC = () => (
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
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const PaymentActionIcon: React.FC<{ status: PaymentStatus }> = ({ status }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="2" y="5" width="20" height="14" rx="2" />
    <line x1="2" y1="10" x2="22" y2="10" />
    {status === "approved" && <polyline points="15 15 17 17 20 14" />}
    {status === "rejected" && (
      <>
        <line x1="15" y1="14" x2="19" y2="18" />
        <line x1="19" y1="14" x2="15" y2="18" />
      </>
    )}
    {status === "pending" && <circle cx="17" cy="16" r="1.5" />}
  </svg>
);

const PaymentOptionIcon: React.FC<{ status: PaymentStatus }> = ({ status }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {status === "approved" && <polyline points="20 6 9 17 4 12" />}
    {status === "pending" && <circle cx="12" cy="12" r="7" />}
    {status === "rejected" && (
      <>
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </>
    )}
    {status === "unpaid" && <line x1="5" y1="12" x2="19" y2="12" />}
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

const paymentIconButtonStyle = (status: PaymentStatus): React.CSSProperties => {
  switch (status) {
    case "approved":
      return {
        backgroundColor: "#198754",
        borderColor: DARK_INK_COLOR,
        color: "#ffffff",
      };
    case "pending":
      return {
        backgroundColor: ACCENT_COLOR,
        borderColor: DARK_INK_COLOR,
        color: DARK_INK_COLOR,
      };
    case "rejected":
      return {
        backgroundColor: "#dc3545",
        borderColor: DARK_INK_COLOR,
        color: "#ffffff",
      };
    case "unpaid":
    default:
      return {
        backgroundColor: "#1e2024",
        borderColor: "#6c757d",
        color: "#adb5bd",
      };
  }
};

function getSuggestedByLabel(participant: SignupParticipant): string {
  const raw = participant as SignupParticipant & {
    suggested_by_name?: string | null;
    suggested_by_player_name?: string | null;
  };
  const name = String(
    raw.suggested_by_name ?? raw.suggested_by_player_name ?? "",
  ).trim();
  return name ? `+1 от ${name}` : "+1";
}

export const SignupParticipantsList: React.FC<SignupParticipantsListProps> = ({
  confirmedList,
  reserveList,
  suggestedList = [],
  playerLimit,
  canManage,
  busyEntryId = null,
  busyPaymentId = null,
  isStatusPending = false,
  isPaymentPending = false,
  isRemovePending = false,
  onToggleStatus,
  onApproveSuggested,
  onChangePayment,
  onOpenPaymentModal,
  onRemoveParticipant,
}) => {
  const [openPaymentMenuId, setOpenPaymentMenuId] = useState<string | null>(
    null,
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
    const handleDocumentPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest(`[data-payment-menu-id="${openPaymentMenuId}"]`)) {
        setOpenPaymentMenuId(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleDocumentPointerDown);
    document.addEventListener("touchstart", handleDocumentPointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleDocumentPointerDown);
      document.removeEventListener("touchstart", handleDocumentPointerDown);
    };
  }, [openPaymentMenuId]);

  const renderParticipantRow = (
    participant: SignupParticipant,
    index: number,
    section: "confirmed" | "reserve" | "suggested",
  ) => {
    const isSuggested = section === "suggested";
    const paymentStatus = normalizePaymentStatus(participant.payment_status);
    const isPaid = !isSuggested && resolveParticipantPaid(participant);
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
    const paymentLabel = formatPaymentLabel(paymentStatus);
    const displayName =
      String(participant.player_name ?? "").trim() || `Игрок ${index + 1}`;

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
          <span className="text-truncate">{displayName}</span>
          {section === "reserve" && (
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
          {isSuggested && (
            <span
              className="badge border"
              style={{
                ...RUSSO_ONE_STYLE,
                backgroundColor: DARK_INK_COLOR,
                borderColor: ACCENT_COLOR,
                color: ACCENT_COLOR,
              }}
            >
              {getSuggestedByLabel(participant)}
            </span>
          )}
        </div>

        <div className="d-flex align-items-center gap-1 flex-shrink-0">
          {canManage ? (
            <>
              {isSuggested ? (
                <button
                  type="button"
                  className="btn btn-sm btn-success py-0 px-2 d-inline-flex align-items-center"
                  title="Одобрить предложенного игрока"
                  aria-label="Одобрить предложенного игрока"
                  disabled={isAnyRowBusy || isStatusPending || !onApproveSuggested}
                  onClick={() => onApproveSuggested?.(participant)}
                >
                  <ApproveIcon />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-sm bg-dark text-light border border-secondary-subtle py-0 px-2 d-inline-flex align-items-center"
                    title={
                      isConfirmed
                        ? "Переместить в резерв"
                        : "Переместить в основу"
                    }
                    aria-label={
                      isConfirmed
                        ? "Переместить в резерв"
                        : "Переместить в основу"
                    }
                    disabled={
                      isAnyRowBusy || isStatusPending || !onToggleStatus
                    }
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
                      className="btn btn-sm border py-0 px-2 d-inline-flex align-items-center"
                      style={paymentIconButtonStyle(paymentStatus)}
                      title={paymentLabel}
                      aria-expanded={isMenuOpen}
                      aria-label={paymentLabel}
                      disabled={
                        isAnyRowBusy || isPaymentPending || !onChangePayment
                      }
                      onClick={() =>
                        setOpenPaymentMenuId((prev) =>
                          prev === participant.id ? null : participant.id,
                        )
                      }
                    >
                      <PaymentActionIcon status={paymentStatus} />
                    </button>

                    {isMenuOpen && (
                      <div
                        className="position-absolute end-0 mt-1 rounded-2 bg-dark border border-secondary-subtle shadow p-1 d-flex flex-column gap-1"
                        style={{ zIndex: 20 }}
                      >
                        {PAYMENT_STATUSES.map((status) => {
                          const statusTitle = formatPaymentLabel(status);
                          return (
                            <button
                              key={status}
                              type="button"
                              className="btn btn-sm border d-inline-flex align-items-center justify-content-center py-1 px-2"
                              style={paymentIconButtonStyle(status)}
                              title={statusTitle}
                              aria-label={statusTitle}
                              disabled={
                                status === paymentStatus ||
                                isPaymentBusy
                              }
                              onClick={() => {
                                setOpenPaymentMenuId(null);
                                onChangePayment?.(participant, status);
                              }}
                            >
                              <PaymentOptionIcon status={status} />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}

              <button
                type="button"
                className="btn btn-sm btn-danger py-0 px-2 d-inline-flex align-items-center"
                title="Удалить игрока из списка"
                aria-label="Удалить игрока из списка"
                disabled={
                  isAnyRowBusy || isRemovePending || !onRemoveParticipant
                }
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
            !isSuggested &&
            (onOpenPaymentModal ? (
              <button
                type="button"
                className="btn btn-sm border py-0 px-2 d-inline-flex align-items-center"
                style={paymentIconButtonStyle(paymentStatus)}
                title={`Оплата: ${paymentLabel}`}
                aria-label={`Оплата: ${paymentLabel}`}
                disabled={isAnyRowBusy || isPaymentPending}
                onClick={() => onOpenPaymentModal(participant)}
              >
                <PaymentActionIcon status={paymentStatus} />
              </button>
            ) : (
              <span
                className="d-inline-flex align-items-center justify-content-center rounded-2 border px-2 py-1"
                style={paymentIconButtonStyle(paymentStatus)}
                title={paymentLabel}
                aria-label={paymentLabel}
              >
                <PaymentActionIcon status={paymentStatus} />
              </span>
            ))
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
              renderParticipantRow(participant, idx, "confirmed"),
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
                renderParticipantRow(participant, idx, "reserve"),
              )}
            </div>
          )}
        </div>

        {suggestedList.length > 0 && (
          <div className="mt-3 pt-2 border-top border-secondary-subtle">
            <div
              className="small text-uppercase mb-2"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              Предложенные ({suggestedList.length})
            </div>
            <div className="d-flex flex-column gap-1">
              {suggestedList.map((participant, idx) =>
                renderParticipantRow(participant, idx, "suggested"),
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
