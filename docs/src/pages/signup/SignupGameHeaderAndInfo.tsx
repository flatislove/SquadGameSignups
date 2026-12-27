import React from "react";
import type { PaymentStatus, SignupStatus } from "../../features/signups/signups.api";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
} from "../../pages/live_match/matchPage.types";
import { BackChevronIcon, PAYMENT_STATUS_LABELS, formatTimeSlice } from "./signupGameDetails.helpers";

interface SignupGameHeaderAndInfoProps {
  game: {
    title?: string | null;
    community_name?: string | null;
    venue_name: string;
    entry_fee: number | string;
    game_date: string;
    start_time: string;
    end_time: string;
    organizer_name?: string | null;
    payment_details?: string | null;
  };
  userSignupStatus: SignupStatus | null;
  userPaymentStatus: PaymentStatus;
  onBack: () => void;
}

export const SignupGameHeaderAndInfo: React.FC<SignupGameHeaderAndInfoProps> = ({
  game,
  userSignupStatus,
  userPaymentStatus,
  onBack,
}) => {
  const blockTitle = game.community_name?.trim() || (game.title && game.title.trim()) || "Игра";
  const timeRange = `${formatTimeSlice(game.start_time)}–${formatTimeSlice(game.end_time)}`;
  const rawPaymentStatus = String(userPaymentStatus ?? "unpaid").toLowerCase();
  const paymentStatusLabel =
    (PAYMENT_STATUS_LABELS as Record<string, string>)[rawPaymentStatus] ?? userPaymentStatus;

  return (
    <>
      <div className="d-flex align-items-center justify-content-between mb-2">
        <button
          type="button"
          className="btn btn-sm text-uppercase d-inline-flex align-items-center gap-1 py-1"
          style={PRIMARY_BTN_STYLE}
          onClick={onBack}
        >
          <BackChevronIcon />
          <span>К списку игр</span>
        </button>
        <span className="small text-uppercase" style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}>
          Запись
        </span>
      </div>

      <div className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 mb-2">
        <div className="card-body p-3">
          <div className="text-uppercase mb-2" style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}>
            {blockTitle}
          </div>
          <div className="row g-2 small">
            <div className="col-6">
              <div className="text-body-secondary">Площадка</div>
              <div className="fw-semibold text-truncate">{game.venue_name}</div>
            </div>
            <div className="col-6">
              <div className="text-body-secondary">Стоимость</div>
              <div className="fw-semibold">{game.entry_fee}</div>
            </div>
            <div className="col-6">
              <div className="text-body-secondary">Дата</div>
              <div className="fw-semibold">{game.game_date}</div>
            </div>
            <div className="col-6">
              <div className="text-body-secondary">Время</div>
              <div className="fw-semibold">{timeRange}</div>
            </div>
            <div className="col-6">
              <div className="text-body-secondary">Организатор</div>
              <div className="fw-semibold text-truncate">{game.organizer_name || "—"}</div>
            </div>
            <div className="col-6">
              <div className="text-body-secondary">Реквизиты</div>
              <div className="fw-semibold text-break">{game.payment_details || "—"}</div>
            </div>
          </div>
        </div>
      </div>

      {userSignupStatus && (
        <div className="d-flex flex-wrap align-items-center gap-2 small text-body-secondary mb-2">
          <span>
            Ваш статус:{" "}
            <span
              className="badge border text-uppercase"
              style={{
                ...RUSSO_ONE_STYLE,
                backgroundColor:
                  userSignupStatus === "confirmed"
                    ? ACCENT_COLOR
                    : userSignupStatus === "reserve"
                      ? "#0dcaf0"
                      : DARK_INK_COLOR,
                borderColor:
                  userSignupStatus === "confirmed" || userSignupStatus === "reserve"
                    ? DARK_INK_COLOR
                    : "#6c757d",
                color:
                  userSignupStatus === "confirmed" || userSignupStatus === "reserve"
                    ? DARK_INK_COLOR
                    : "#adb5bd",
              }}
            >
              {userSignupStatus === "confirmed"
                ? "В основе"
                : userSignupStatus === "reserve"
                  ? "В резерве"
                  : userSignupStatus === "suggested"
                    ? "Предложено"
                    : userSignupStatus}
            </span>
          </span>
          <span>
            Оплата:{" "}
            <span
              className={`badge border text-uppercase ${
                rawPaymentStatus === "approved"
                  ? "text-bg-success border-success-subtle"
                  : rawPaymentStatus === "rejected"
                    ? "text-bg-danger border-danger-subtle"
                    : rawPaymentStatus === "pending"
                      ? "text-bg-warning border-warning-subtle"
                      : "text-bg-secondary border-secondary-subtle"
              }`}
            >
              {paymentStatusLabel}
            </span>
          </span>
        </div>
      )}
    </>
  );
};
