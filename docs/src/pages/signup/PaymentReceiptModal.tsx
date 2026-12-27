import React, { useEffect, useMemo, useRef, useState } from "react";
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

export interface ReceiptRecipientOption {
  id: string;
  name: string;
  payment_status?: PaymentStatus | string | null;
}

export interface ConfirmedReceiptPayload {
  amount: string;
  receiptNumber: string;
  rawText: string;
  targetPlayerId?: string | null;
  targetPlayerName?: string | null;
}

interface PaymentReceiptModalProps {
  open: boolean;
  response: ReceiptCheckResponse | null;
  paymentStatus: PaymentStatus;
  mode?: "game" | "deposit";
  submitting?: boolean;
  currentUserName?: string;
  currentPlayerId?: string | null;
  unpaidPlayers?: ReceiptRecipientOption[];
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
  mode = "game",
  submitting = false,
  currentUserName = "вам",
  currentPlayerId = null,
  unpaidPlayers = [],
  onClose,
  onChangeFile,
  onConfirm,
}) => {
  const [amount, setAmount] = useState("");
  const [receiptNumber, setReceiptNumber] = useState("");
  const [rawText, setRawText] = useState("");
  const [selectingOther, setSelectingOther] = useState(false);
  const [selectedOtherId, setSelectedOtherId] = useState<string>("");
  const prevOpenRef = useRef(false);
  const prevResponseRef = useRef<ReceiptCheckResponse | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    if (!open || submitting) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, submitting, onClose]);

  const filteredUnpaidPlayers = useMemo(() => {
    return unpaidPlayers.filter((p) => {
      const st = String(p.payment_status ?? "unpaid").toLowerCase();
      return st !== "approved";
    });
  }, [unpaidPlayers]);

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    const responseChanged = open && response !== prevResponseRef.current;

    prevOpenRef.current = open;
    prevResponseRef.current = response;

    if (!open || !response) return;
    if (!justOpened && !responseChanged) return;

    setAmount(extractInitialAmount(response));
    setReceiptNumber(
      response.receipt_number ? String(response.receipt_number) : "",
    );
    setRawText(extractInitialText(response));
    setSelectingOther(false);
    setSelectedOtherId(filteredUnpaidPlayers[0]?.id ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, response]);

  useEffect(() => {
    if (!open) return;
    if (!selectedOtherId && filteredUnpaidPlayers.length > 0) {
      setSelectedOtherId(filteredUnpaidPlayers[0].id);
    } else if (
      selectedOtherId &&
      !filteredUnpaidPlayers.some((p) => p.id === selectedOtherId)
    ) {
      setSelectedOtherId(filteredUnpaidPlayers[0]?.id ?? "");
    }
  }, [open, filteredUnpaidPlayers, selectedOtherId]);

  if (!open || !response) return null;

  const isDuplicate = Boolean(response.duplicate);
  const isPartialOrIssue =
    paymentStatus === "rejected" ||
    Boolean(response.reason) ||
    response.success === false;

  const isVerifiedSuccess =
    !isDuplicate &&
    !isPartialOrIssue &&
    (paymentStatus === "approved" || response.success === true);

  const displayUserName = (currentUserName || "").trim() || "вам";
  const targetLabel = mode === "deposit" ? "пополнение депозита" : "оплату";
  const hasAnyManualInput = Boolean(
    amount.trim() || receiptNumber.trim() || rawText.trim(),
  );

  const handleConfirmForSelf = () => {
    if (isDuplicate) return;
    if (!isVerifiedSuccess && !hasAnyManualInput) return;
    void onConfirm({
      amount: amount.trim(),
      receiptNumber: receiptNumber.trim(),
      rawText: rawText.trim(),
      targetPlayerId: currentPlayerId,
      targetPlayerName: displayUserName,
    });
  };

  const handleConfirmForOther = () => {
    if (isDuplicate || mode !== "game") return;
    const chosen = filteredUnpaidPlayers.find((p) => p.id === selectedOtherId);
    if (!chosen) return;
    void onConfirm({
      amount: amount.trim(),
      receiptNumber: receiptNumber.trim(),
      rawText: rawText.trim(),
      targetPlayerId: chosen.id,
      targetPlayerName: chosen.name,
    });
  };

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
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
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

          {isDuplicate && (
            <div className="alert alert-info py-2 px-3 small mb-0" role="alert">
              {response.reason ||
                response.message ||
                "Внимание: чек отмечен как повторный. Зачисление заблокировано."}
            </div>
          )}

          {!isDuplicate && isPartialOrIssue && (
            <div className="alert alert-warning py-2 px-3 small mb-0" role="alert">
              {response.reason ||
                response.message ||
                "Не удалось полностью распознать чек. Проверьте или введите данные вручную."}
            </div>
          )}

          {isVerifiedSuccess && (
            <div className="alert alert-success py-2 px-3 small mb-0" role="status">
              <div className="fw-semibold">Чек прошёл проверку.</div>
              <div className="mt-1">
                Зачислить {targetLabel} для <strong>{displayUserName}</strong>?
              </div>
            </div>
          )}

          <div className="row g-2">
            <div className="col-6">
              <label htmlFor="receipt-amount-input" className="form-label small mb-1">
                Сумма
              </label>
              <input
                id="receipt-amount-input"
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
              <label htmlFor="receipt-number-input" className="form-label small mb-1">
                Номер чека
              </label>
              <input
                id="receipt-number-input"
                type="text"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                placeholder="Не распознан"
                value={receiptNumber}
                disabled={submitting}
                onChange={(e) => setReceiptNumber(e.target.value)}
              />
            </div>
          </div>

          {!isVerifiedSuccess && (
            <div>
              <label htmlFor="receipt-raw-text" className="form-label small mb-1">
                Текст / детали чека
              </label>
              <textarea
                id="receipt-raw-text"
                rows={4}
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle small"
                placeholder="Распознанный текст отсутствует"
                value={rawText}
                disabled={submitting}
                onChange={(e) => setRawText(e.target.value)}
              />
            </div>
          )}

          {isVerifiedSuccess && selectingOther && mode === "game" && (
            <div className="border border-secondary-subtle rounded-2 p-2 bg-dark d-grid gap-2">
              <div className="d-flex justify-content-between align-items-center">
                <span className="small fw-semibold">
                  Выберите участника без проставленной оплаты:
                </span>
                <button
                  type="button"
                  className="btn btn-link btn-sm text-decoration-none p-0 text-secondary"
                  disabled={submitting}
                  onClick={() => setSelectingOther(false)}
                >
                  Назад
                </button>
              </div>

              {filteredUnpaidPlayers.length === 0 ? (
                <div className="small text-secondary py-1">
                  У всех участников уже проставлена оплата.
                </div>
              ) : (
                <div
                  className="d-grid gap-1"
                  style={{ maxHeight: "170px", overflowY: "auto" }}
                >
                  {filteredUnpaidPlayers.map((player) => {
                    const checked = player.id === selectedOtherId;
                    return (
                      <label
                        key={player.id}
                        className={`d-flex align-items-center justify-content-between px-2 py-1 rounded-2 border small ${
                          checked
                            ? "border-warning bg-body-tertiary text-light"
                            : "border-secondary-subtle text-light"
                        }`}
                        style={{ cursor: "pointer" }}
                      >
                        <span className="d-flex align-items-center gap-2 text-truncate">
                          <input
                            type="radio"
                            name="receiptTargetPlayer"
                            className="form-check-input mt-0"
                            checked={checked}
                            disabled={submitting}
                            onChange={() => setSelectedOtherId(player.id)}
                          />
                          <span className="text-truncate">{player.name}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                className="btn btn-sm text-uppercase"
                style={{
                  ...PRIMARY_BTN_STYLE,
                  color: DARK_INK_COLOR,
                }}
                disabled={submitting || !selectedOtherId || isDuplicate}
                onClick={handleConfirmForOther}
              >
                {submitting ? "Зачисляем..." : "Зачислить выбранному"}
              </button>
            </div>
          )}

          {isVerifiedSuccess && !selectingOther ? (
            <div className="d-grid gap-2 mt-1">
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary text-uppercase"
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
                  disabled={submitting || isDuplicate}
                  onClick={handleConfirmForSelf}
                >
                  {submitting
                    ? "Зачисляем..."
                    : mode === "deposit"
                      ? "Зачислить депозит"
                      : "Зачислить оплату"}
                </button>
              </div>

              {mode === "game" && (
                <div className="d-flex justify-content-center">
                  <button
                    type="button"
                    className="btn btn-link btn-sm text-secondary text-decoration-underline py-0"
                    style={{ fontSize: "0.78rem" }}
                    disabled={submitting}
                    onClick={() => setSelectingOther(true)}
                  >
                    Зачислить оплату другому человеку
                  </button>
                </div>
              )}
            </div>
          ) : (
            !selectingOther && (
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
                  disabled={submitting || isDuplicate || !hasAnyManualInput}
                  onClick={handleConfirmForSelf}
                >
                  {submitting ? "Применяем..." : "Применить"}
                </button>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined" && document.body) {
    return createPortal(modalContent, document.body);
  }

  return modalContent;
};
