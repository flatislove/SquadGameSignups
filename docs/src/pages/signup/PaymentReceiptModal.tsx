import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { PaymentStatus } from "../../features/signups/signups.api";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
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
  raw_text?: string | null;
}

export interface ReceiptRecipientOption {
  id: string;
  name: string;
  payment_status?: PaymentStatus | string | null;
}

export interface ConfirmedReceiptPayload {
  amount: string;
  receiptNumber: string;
  rawText?: string;
  targetPlayerId?: string | null;
  targetPlayerName?: string | null;
}

export interface PaymentReceiptModalProps {
  open: boolean;
  response: ReceiptCheckResponse | null;
  paymentStatus: PaymentStatus;
  mode: "game" | "deposit";
  submitting?: boolean;
  currentUserName: string;
  currentPlayerId?: string | null;
  unpaidPlayers?: ReceiptRecipientOption[];
  onClose: () => void;
  onChangeFile: () => void;
  onConfirm: (payload: ConfirmedReceiptPayload) => Promise<void> | void;
}

function pickInitialAmount(response: ReceiptCheckResponse | null): string {
  const raw =
    response?.extracted_amount ??
    response?.recognized_amount ??
    response?.expected_amount ??
    "";
  if (raw === null || raw === undefined) return "";
  return String(raw).trim();
}

export const PaymentReceiptModal: React.FC<PaymentReceiptModalProps> = ({
  open,
  response,
  paymentStatus,
  mode,
  submitting = false,
  currentUserName,
  currentPlayerId = null,
  unpaidPlayers = [],
  onClose,
  onChangeFile,
  onConfirm,
}) => {
  const [amount, setAmount] = useState("");
  const [receiptNumber, setReceiptNumber] = useState("");
  const [targetPlayerId, setTargetPlayerId] = useState<string>("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    setAmount(pickInitialAmount(response));
    setReceiptNumber(String(response?.receipt_number ?? "").trim());

    const preferredId =
      currentPlayerId && unpaidPlayers.some((p) => p.id === currentPlayerId)
        ? currentPlayerId
        : unpaidPlayers[0]?.id ?? "";
    setTargetPlayerId(preferredId);
  }, [open, response, currentPlayerId, unpaidPlayers]);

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
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

  const selectedRecipient = useMemo(
    () => unpaidPlayers.find((p) => p.id === targetPlayerId) ?? null,
    [unpaidPlayers, targetPlayerId],
  );

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setLocalError(null);

    const normalizedAmount = amount.replace(",", ".").trim();
    const numericAmount = Number(normalizedAmount);
    if (!normalizedAmount || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      setLocalError("Укажите корректную сумму чека");
      return;
    }

    try {
      await onConfirm({
        amount: normalizedAmount,
        receiptNumber: receiptNumber.trim(),
        rawText: response?.raw_text ?? undefined,
        targetPlayerId: mode === "game" ? selectedRecipient?.id ?? currentPlayerId ?? null : null,
        targetPlayerName:
          mode === "game" ? selectedRecipient?.name ?? currentUserName : null,
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Не удалось подтвердить чек");
    }
  };

  const statusText =
    response?.message ||
    (response?.duplicate
      ? "Этот чек уже был загружен ранее."
      : paymentStatus === "approved"
        ? "Чек распознан и подтверждён."
        : "Проверьте данные чека перед подтверждением.");

  const content = (
    <div
      data-bs-theme="dark"
      className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
      style={{
        backgroundColor: "rgba(0, 0, 0, 0.78)",
        zIndex: 1960,
        fontVariantNumeric: "tabular-nums",
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Проверка чека"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 w-100"
        style={{ maxWidth: "460px" }}
      >
        <form className="card-body p-3 d-grid gap-3" onSubmit={handleSubmit}>
          <div className="d-flex justify-content-between align-items-start gap-2">
            <div>
              <div
                className="small text-uppercase"
                style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
              >
                {mode === "deposit" ? "Чек пополнения депозита" : "Чек за игру"}
              </div>
              <div className="small text-body-secondary mt-1">{statusText}</div>
            </div>
            <button
              type="button"
              className="btn-close btn-close-white"
              aria-label="Закрыть"
              disabled={submitting}
              onClick={onClose}
            />
          </div>

          {localError && (
            <div className="alert alert-danger py-2 px-3 small mb-0" role="alert">
              {localError}
            </div>
          )}

          {mode === "game" && unpaidPlayers.length > 0 && (
            <div>
              <label className="form-label small mb-1">За кого засчитать оплату</label>
              <select
                className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                value={targetPlayerId}
                disabled={submitting}
                onChange={(e) => setTargetPlayerId(e.target.value)}
              >
                {unpaidPlayers.map((player) => (
                  <option key={player.id} value={player.id}>
                    {player.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="form-label small mb-1">Сумма</label>
            <input
              type="text"
              inputMode="decimal"
              className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
              value={amount}
              disabled={submitting}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>

          <div>
            <label className="form-label small mb-1">Номер чека / операции</label>
            <input
              type="text"
              className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
              value={receiptNumber}
              disabled={submitting}
              onChange={(e) => setReceiptNumber(e.target.value)}
            />
          </div>

          {response?.raw_text && (
            <div>
              <div className="form-label small mb-1">Распознанный текст</div>
              <pre
                className="small bg-dark border border-secondary-subtle rounded-2 p-2 mb-0 text-body-secondary"
                style={{ maxHeight: "140px", overflowY: "auto", whiteSpace: "pre-wrap" }}
              >
                {response.raw_text}
              </pre>
            </div>
          )}

          <div className="d-flex flex-wrap justify-content-between gap-2 pt-1">
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              disabled={submitting}
              onClick={onChangeFile}
            >
              Заменить файл
            </button>
            <div className="d-flex gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                disabled={submitting}
                onClick={onClose}
              >
                Отмена
              </button>
              <button
                type="submit"
                className="btn btn-sm text-uppercase"
                style={{ ...PRIMARY_BTN_STYLE, color: DARK_INK_COLOR }}
                disabled={submitting}
              >
                {submitting ? "Сохранение..." : "Подтвердить"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );

  if (typeof document !== "undefined" && document.body) {
    return createPortal(content, document.body);
  }
  return content;
};

export default PaymentReceiptModal;
