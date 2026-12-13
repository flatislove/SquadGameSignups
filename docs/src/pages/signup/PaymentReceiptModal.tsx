import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { PaymentStatus } from "../../features/signups/signups.api";
import type { ReceiptCheckResponse } from "./SignupParticipantsList";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";

export interface ConfirmedReceiptPayload {
  amount: string;
  receiptNumber: string;
  rawText: string;
}

interface PaymentReceiptModalProps {
  open: boolean;
  response: ReceiptCheckResponse | null;
  paymentStatus: PaymentStatus;
  submitting?: boolean;
  onClose: () => void;
  onChangeFile: () => void;
  onConfirm: (payload: ConfirmedReceiptPayload) => void | Promise<void>;
}

function extractInitialAmount(resp: ReceiptCheckResponse | null): string {
  const val = resp?.extracted_amount ?? resp?.recognized_amount;
  if (val === null || val === undefined) return "";
  return String(val);
}

function extractInitialText(resp: ReceiptCheckResponse | null): string {
  if (!resp) return "";
  const candidates = [resp.raw_text, resp.message, resp.reason];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) {
      return c.trim();
    }
  }
  return "";
}

export const PaymentReceiptModal: React.FC<PaymentReceiptModalProps> = ({
  open,
  response,
  paymentStatus,
  submitting = false,
  onClose,
  onChangeFile,
  onConfirm,
}) => {
  const [amount, setAmount] = useState("");
  const [receiptNumber, setReceiptNumber] = useState("");
  const [rawText, setRawText] = useState("");

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    if (!open || !response) return;
    setAmount(extractInitialAmount(response));
    setReceiptNumber(
      response.receipt_number ? String(response.receipt_number) : "",
    );
    setRawText(extractInitialText(response));
  }, [open, response]);

  if (!open || !response) return null;

  const isPartialOrIssue =
    paymentStatus === "rejected" ||
    Boolean(response.reason) ||
    (paymentStatus !== "approved" && !amount.trim() && !rawText.trim());

  const modalContent = (
    <div
      data-bs-theme="dark"
      className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
      style={{
        backgroundColor: "rgba(0, 0, 0, 0.78)",
        zIndex: 2000,
        fontVariantNumeric: "tabular-nums",
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Результат распознавания чека"
    >
      <div
        className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 w-100"
        style={{ maxWidth: "460px" }}
      >
        <div className="card-body p-3 d-grid gap-2">
          <div className="d-flex justify-content-between align-items-center gap-2">
            <span
              className="small text-uppercase"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              Распознанные данные чека
            </span>
            <button
              type="button"
              className="btn-close btn-close-white"
              aria-label="Закрыть"
              disabled={submitting}
              onClick={onClose}
            />
          </div>

          {isPartialOrIssue && (
            <div className="alert alert-warning py-2 px-3 small mb-0">
              {response.reason ||
                response.message ||
                "Не удалось полностью распознать чек. Проверьте или введите данные вручную."}
            </div>
          )}

          {response.duplicate && (
            <div className="alert alert-info py-1 px-2 small mb-0">
              Внимание: отмечен как повторный чек.
            </div>
          )}

          <div className="row g-2">
            <div className="col-6">
              <label className="form-label small mb-1">Сумма</label>
              <input
                type="text"
                inputMode="decimal"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                placeholder="Не распознана"
                value={amount}
                disabled={submitting}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="col-6">
              <label className="form-label small mb-1">Номер чека</label>
              <input
                type="text"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                placeholder="Не распознан"
                value={receiptNumber}
                disabled={submitting}
                onChange={(e) => setReceiptNumber(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="form-label small mb-1">Текст / детали чека</label>
            <textarea
              rows={5}
              className="form-control form-control-sm bg-dark text-light border-secondary-subtle small"
              placeholder="Распознанный текст отсутствует"
              value={rawText}
              disabled={submitting}
              onChange={(e) => setRawText(e.target.value)}
            />
          </div>

          <div className="d-flex gap-2 mt-1">
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary flex-fill text-uppercase"
              style={RUSSO_ONE_STYLE}
              disabled={submitting}
              onClick={onChangeFile}
            >
              Другой файл
            </button>
            <button
              type="button"
              className="btn btn-sm flex-fill text-uppercase"
              style={{
                ...PRIMARY_BTN_STYLE,
                color: DARK_INK_COLOR,
              }}
              disabled={submitting}
              onClick={() =>
                void onConfirm({
                  amount: amount.trim(),
                  receiptNumber: receiptNumber.trim(),
                  rawText,
                })
              }
            >
              {submitting ? "Применяем..." : "Применить"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined" && document.body) {
    return createPortal(modalContent, document.body);
  }

  return modalContent;
};
