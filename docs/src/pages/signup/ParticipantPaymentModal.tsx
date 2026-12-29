import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { SignupParticipant } from "../../features/signups/signups.api";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";
import { PAYMENT_STATUS_LABELS } from "./signupGameDetails.helpers";

export interface ParticipantPaymentModalProps {
  open: boolean;
  targetSignup: SignupParticipant | null;
  entryFee: number;
  depositBalance: number;
  paymentPolicyMode?: "none" | "deadline" | "prepay_only" | string;
  submitting?: boolean;
  error?: string | null;
  onClose: () => void;
  onPayFromDeposit: (target: SignupParticipant) => Promise<void> | void;
  onUploadReceipt: (payload: {
    target: SignupParticipant;
    mode: "game" | "deposit";
    file: File;
    amount?: number;
  }) => Promise<void> | void;
}

const EXTRA_PAYMENT_STATUS_LABELS: Record<string, string> = {
  deposit: "Оплачено с депозита",
  waived: "Без дедлайна",
  refunded: "Возврат",
};

function formatDeadline(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleString([], {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const ParticipantPaymentModal: React.FC<ParticipantPaymentModalProps> = ({
  open,
  targetSignup,
  entryFee,
  depositBalance,
  paymentPolicyMode = "none",
  submitting = false,
  error = null,
  onClose,
  onPayFromDeposit,
  onUploadReceipt,
}) => {
  const [tab, setTab] = useState<"deposit" | "receipt">("deposit");
  const [receiptMode, setReceiptMode] = useState<"game" | "deposit">("game");
  const [file, setFile] = useState<File | null>(null);
  const [topupAmount, setTopupAmount] = useState<string>("");
  const [localError, setLocalError] = useState<string | null>(null);

  const prevOpenRef = useRef(false);
  const prevTargetIdRef = useRef<string | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    const targetId = targetSignup?.id ?? null;
    const targetChanged = open && targetId !== null && targetId !== prevTargetIdRef.current;

    prevOpenRef.current = open;
    prevTargetIdRef.current = open ? targetId : null;

    if (!open || !targetSignup) return;

    if (justOpened || targetChanged) {
      setLocalError(null);
      setFile(null);
      setReceiptMode("game");
      setTopupAmount(entryFee > 0 ? String(entryFee) : "");
      if (justOpened) {
        setTab(entryFee > 0 && depositBalance >= entryFee ? "deposit" : "receipt");
      }
    }
  }, [open, targetSignup, entryFee, depositBalance]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open || submitting) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, submitting, onClose]);

  if (!open || !targetSignup) return null;

  const canPayFromDeposit = entryFee > 0 && depositBalance >= entryFee;
  const visibleError = localError || error;
  const rawStatus = String(targetSignup.payment_status ?? "unpaid").toLowerCase();
  const paymentStatusLabel =
    (PAYMENT_STATUS_LABELS as Record<string, string>)[rawStatus] ??
    EXTRA_PAYMENT_STATUS_LABELS[rawStatus] ??
    rawStatus;
  const isPlusOne =
    targetSignup.signup_kind === "plus_one" ||
    Boolean(targetSignup.invited_by_player_id);
  const deadlineLabel = formatDeadline(targetSignup.payment_due_at);

  const handleClose = () => {
    if (!submitting) onClose();
  };

  const handleReceiptSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setLocalError(null);

    if (!file || file.size === 0) {
      setLocalError("Выберите файл чека (PDF или изображение)");
      return;
    }

    let parsedAmount: number | undefined;
    if (receiptMode === "deposit") {
      parsedAmount = Number(topupAmount.replace(",", "."));
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        setLocalError("Укажите корректную сумму пополнения");
        return;
      }
    }

    await onUploadReceipt({
      target: targetSignup,
      mode: receiptMode,
      file,
      amount: parsedAmount,
    });
  };

  const content = (
    <div
      data-bs-theme="dark"
      className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
      style={{
        backgroundColor: "rgba(0, 0, 0, 0.78)",
        zIndex: 1950,
        fontVariantNumeric: "tabular-nums",
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Оплата участия"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 w-100"
        style={{ maxWidth: "440px" }}
      >
        <div className="card-body p-3 d-grid gap-3">
          <div className="d-flex justify-content-between align-items-start gap-2">
            <div>
              <div className="d-flex align-items-center gap-2">
                <div
                  className="small text-uppercase"
                  style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
                >
                  Оплата — {targetSignup.player_name}
                </div>
                {isPlusOne ? (
                  <span className="badge text-bg-secondary">+1</span>
                ) : null}
                {paymentPolicyMode === "prepay_only" ? (
                  <span className="badge text-bg-info">Предоплата</span>
                ) : null}
              </div>
              <div className="small text-body-secondary mt-1">
                Ваш депозит: <strong className="text-light">{depositBalance.toFixed(2)}</strong> ·
                Игра: <strong className="text-light">{entryFee.toFixed(2)}</strong>
              </div>
              <div className="small text-body-secondary">
                Статус участника: <strong className="text-light">{paymentStatusLabel}</strong>
              </div>
              {deadlineLabel ? (
                <div className="small text-warning">
                  Оплатить до: <strong>{deadlineLabel}</strong>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              className="btn-close btn-close-white"
              aria-label="Закрыть"
              disabled={submitting}
              onClick={handleClose}
            />
          </div>

          <div className="btn-group w-100" role="group">
            <button
              type="button"
              className={`btn btn-sm ${tab === "deposit" ? "" : "btn-outline-secondary"}`}
              style={tab === "deposit" ? { ...PRIMARY_BTN_STYLE, color: DARK_INK_COLOR } : undefined}
              disabled={submitting}
              onClick={() => {
                setLocalError(null);
                setTab("deposit");
              }}
            >
              С депозита
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === "receipt" ? "" : "btn-outline-secondary"}`}
              style={tab === "receipt" ? { ...PRIMARY_BTN_STYLE, color: DARK_INK_COLOR } : undefined}
              disabled={submitting}
              onClick={() => {
                setLocalError(null);
                setTab("receipt");
              }}
            >
              Чек / пополнение
            </button>
          </div>

          {visibleError && (
            <div className="alert alert-danger py-2 px-3 small mb-0" role="alert">
              {visibleError}
            </div>
          )}

          {tab === "deposit" ? (
            <div className="d-grid gap-2">
              <div className="small text-body-secondary">
                Списать <strong className="text-light">{entryFee.toFixed(2)}</strong> с вашего
                депозита за участника{" "}
                <strong className="text-light">{targetSignup.player_name}</strong>.
              </div>
              {!canPayFromDeposit && (
                <div className="alert alert-warning py-2 px-3 small mb-0">
                  Недостаточно средств на депозите. Переключитесь на «Чек / пополнение».
                </div>
              )}
              <button
                type="button"
                className="btn btn-sm py-2 text-uppercase"
                style={{ ...PRIMARY_BTN_STYLE, color: DARK_INK_COLOR }}
                disabled={!canPayFromDeposit || submitting}
                onClick={() => void onPayFromDeposit(targetSignup)}
              >
                {submitting ? "Списание..." : `Оплатить (${entryFee.toFixed(2)})`}
              </button>
            </div>
          ) : (
            <form className="d-grid gap-2" onSubmit={handleReceiptSubmit}>
              <div>
                <label className="form-label small mb-1">Назначение</label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                  value={receiptMode}
                  disabled={submitting}
                  onChange={(e) => setReceiptMode(e.target.value as "game" | "deposit")}
                >
                  <option value="game">Чек за игру ({targetSignup.player_name})</option>
                  <option value="deposit">Пополнить мой депозит по чеку</option>
                </select>
              </div>

              {receiptMode === "deposit" && (
                <div>
                  <label className="form-label small mb-1">Сумма пополнения</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                    placeholder="Например, 5000"
                    value={topupAmount}
                    disabled={submitting}
                    onChange={(e) => setTopupAmount(e.target.value)}
                  />
                </div>
              )}

              <div>
                <label className="form-label small mb-1">Файл чека (PDF / изображение)</label>
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  disabled={submitting}
                  onChange={(e) => {
                    setFile(e.target.files?.[0] ?? null);
                    e.target.value = "";
                  }}
                />
                {file && (
                  <div className="small text-body-secondary mt-1 text-truncate">
                    {file.name} ({Math.max(1, Math.round(file.size / 1024))} КБ)
                  </div>
                )}
              </div>

              <button
                type="submit"
                className="btn btn-sm py-2 text-uppercase mt-1"
                style={{ ...PRIMARY_BTN_STYLE, color: DARK_INK_COLOR }}
                disabled={submitting || !file}
              >
                {submitting ? "Загрузка..." : "Распознать чек"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined" && document.body) {
    return createPortal(content, document.body);
  }
  return content;
};

export default ParticipantPaymentModal;
