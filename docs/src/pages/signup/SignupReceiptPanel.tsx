import React, { useEffect, useRef, useState } from "react";
import { apiRequest } from "../../shared/api/http-client";
import type {
  PaymentStatus,
  SignupParticipant,
} from "../../features/signups/signups.api";
import type { ReceiptCheckResponse } from "./SignupParticipantsList";
import {
  PaymentReceiptModal,
  type ConfirmedReceiptPayload,
} from "./PaymentReceiptModal";
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";

interface SignupReceiptPanelProps {
  apiBaseUrl?: string;
  communityId: string;
  gameId: string;
  token?: string;
  initData?: string;
  userSignup: SignupParticipant;
  onPaymentStatusUpdated: (
    signupId: string,
    paymentStatus: PaymentStatus,
  ) => Promise<unknown>;
}

const ALLOWED_RECEIPT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
const VALID_PAYMENT_STATUSES: PaymentStatus[] = [
  "unpaid",
  "pending",
  "approved",
  "rejected",
];

function formatRecognizedAmount(resp?: ReceiptCheckResponse): string | null {
  const rawAmount = resp?.extracted_amount ?? resp?.recognized_amount;
  if (rawAmount === null || rawAmount === undefined || rawAmount === "") {
    return null;
  }
  return `Сумма в чеке: ${rawAmount}`;
}

function formatReceiptMeta(resp?: ReceiptCheckResponse): string | null {
  const parts: string[] = [];
  const amountLabel = formatRecognizedAmount(resp);
  if (amountLabel) {
    parts.push(amountLabel);
  }
  if (resp?.receipt_number && String(resp.receipt_number).trim()) {
    parts.push(`№ ${String(resp.receipt_number).trim()}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export const SignupReceiptPanel: React.FC<SignupReceiptPanelProps> = ({
  apiBaseUrl,
  communityId,
  gameId,
  token,
  initData,
  userSignup,
  onPaymentStatusUpdated,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [checkFile, setCheckFile] = useState<File | null>(null);
  const [checkUploadError, setCheckUploadError] = useState<string | null>(null);
  const [checkUploadInfo, setCheckUploadInfo] = useState<string | null>(null);
  const [checkUploadStatus, setCheckUploadStatus] = useState<
    "idle" | "uploading" | "success" | "error"
  >("idle");

  const [ocrModalOpen, setOcrModalOpen] = useState(false);
  const [ocrResponse, setOcrResponse] = useState<ReceiptCheckResponse | null>(
    null,
  );
  const [pendingPaymentStatus, setPendingPaymentStatus] =
    useState<PaymentStatus>("pending");
  const [confirmingReceipt, setConfirmingReceipt] = useState(false);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setCheckFile(null);
    setCheckUploadError(null);
    setCheckUploadInfo(null);
    setCheckUploadStatus("idle");
    setOcrModalOpen(false);
    setOcrResponse(null);
    setPendingPaymentStatus("pending");
    setConfirmingReceipt(false);
  }, [gameId, userSignup.id]);

  const resetLocalState = () => {
    setCheckFile(null);
    setCheckUploadStatus("idle");
    setCheckUploadError(null);
    setCheckUploadInfo(null);
    setOcrModalOpen(false);
    setOcrResponse(null);
    setPendingPaymentStatus("pending");
    setConfirmingReceipt(false);
  };

  const applyServerCheckResult = async (
    resp: ReceiptCheckResponse,
    override?: ConfirmedReceiptPayload,
  ) => {
    const resolvedStatus = String(
      resp?.payment_status ?? resp?.status ?? "pending",
    )
      .trim()
      .toLowerCase() as PaymentStatus;
    const nextPaymentStatus: PaymentStatus = VALID_PAYMENT_STATUSES.includes(
      resolvedStatus,
    )
      ? resolvedStatus
      : "pending";

    try {
      await onPaymentStatusUpdated(userSignup.id, nextPaymentStatus);
    } catch {
      // Не срываем уведомление о результате проверки чека при сбое фонового обновления кэша
    }

    const effectiveAmount =
      override?.amount !== undefined ? override.amount : null;
    const effectiveNumber =
      override?.receiptNumber !== undefined ? override.receiptNumber : null;

    const mergedResp: ReceiptCheckResponse = {
      ...resp,
      ...(effectiveAmount !== null && effectiveAmount !== ""
        ? { extracted_amount: effectiveAmount, recognized_amount: effectiveAmount }
        : {}),
      ...(effectiveNumber !== null && effectiveNumber !== ""
        ? { receipt_number: effectiveNumber }
        : {}),
    };

    const metaLabel = formatReceiptMeta(mergedResp);
    const duplicateSuffix = resp?.duplicate ? " Повторный чек." : "";

    if (nextPaymentStatus === "rejected") {
      setCheckUploadStatus("error");
      setCheckUploadError(
        `${resp?.reason || resp?.message || "Чек не прошёл проверку. Загрузите корректный чек."}${duplicateSuffix}`,
      );
    } else if (nextPaymentStatus === "approved") {
      setCheckUploadStatus("success");
      setCheckUploadInfo(
        metaLabel
          ? `Чек распознан и оплата подтверждена. ${metaLabel}.${duplicateSuffix}`
          : `Чек распознан и оплата подтверждена.${duplicateSuffix}`,
      );
    } else {
      setCheckUploadStatus("success");
      setCheckUploadInfo(
        `${
          resp?.message ||
          (metaLabel
            ? `Чек загружен. ${metaLabel}. Статус оплаты: на проверке.`
            : "Чек загружен. Статус оплаты: на проверке.")
        }${duplicateSuffix}`,
      );
    }
  };

  const handleCheckFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const mime = (file.type || "").toLowerCase();
    const isAllowed =
      ALLOWED_RECEIPT_TYPES.has(mime) || file.name.toLowerCase().endsWith(".pdf");
    if (!isAllowed) {
      setCheckFile(null);
      setCheckUploadStatus("error");
      setCheckUploadInfo(null);
      setCheckUploadError(
        "Неподдерживаемый формат файла. Разрешены: JPG, PNG, WebP, PDF",
      );
      return;
    }

    if (file.size > MAX_RECEIPT_BYTES) {
      setCheckFile(null);
      setCheckUploadStatus("error");
      setCheckUploadInfo(null);
      setCheckUploadError("Файл слишком большой. Максимальный размер: 10 МБ");
      return;
    }

    if (!userSignup.player_id || communityId === "all") {
      setCheckFile(null);
      setCheckUploadStatus("error");
      setCheckUploadInfo(null);
      setCheckUploadError(
        "Не удалось определить игрока или сообщество для загрузки чека",
      );
      return;
    }

    setCheckFile(file);
    setCheckUploadError(null);
    setCheckUploadInfo(null);
    setCheckUploadStatus("uploading");

    try {
      const formData = new FormData();
      formData.append("file", file);

      const query = new URLSearchParams({
        community_id: communityId,
        player_id: userSignup.player_id,
        game_id: gameId,
      }).toString();

      const resp = await apiRequest<ReceiptCheckResponse>(
        `/finance/check-deposit?${query}`,
        {
          method: "POST",
          apiBaseUrl,
          token,
          initData,
          body: formData,
        },
      );

      const resolvedStatus = String(
        resp?.payment_status ?? resp?.status ?? "pending",
      )
        .trim()
        .toLowerCase() as PaymentStatus;
      const nextPaymentStatus: PaymentStatus = VALID_PAYMENT_STATUSES.includes(
        resolvedStatus,
      )
        ? resolvedStatus
        : "pending";

      setOcrResponse(resp);
      setPendingPaymentStatus(nextPaymentStatus);
      setOcrModalOpen(true);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Ошибка при загрузке чека";
      setCheckUploadStatus("error");
      setCheckUploadInfo(null);
      setCheckUploadError(message);

      // Показываем попап даже при ошибке запроса, чтобы пользователь мог проверить/ввести данные вручную
      setOcrResponse({
        message,
        reason: message,
        payment_status: "pending",
      });
      setPendingPaymentStatus("pending");
      setOcrModalOpen(true);
    }
  };

  const handleConfirmOcrModal = async (confirmed: ConfirmedReceiptPayload) => {
    if (!ocrResponse) return;
    setConfirmingReceipt(true);
    try {
      await applyServerCheckResult(ocrResponse, confirmed);
      setOcrModalOpen(false);
    } finally {
      setConfirmingReceipt(false);
    }
  };

  return (
    <div data-bs-theme="dark" className="d-flex flex-column gap-2 text-light">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="d-none"
        onChange={handleCheckFileChange}
      />

      {userSignup.payment_status === "rejected" && (
        <div className="alert alert-danger py-1 px-2 small mb-0">
          Чек отклонён. Загрузите новый чек для повторной проверки.
        </div>
      )}

      <button
        type="button"
        className="btn w-100 py-2 text-uppercase"
        style={PRIMARY_BTN_STYLE}
        disabled={checkUploadStatus === "uploading"}
        onClick={() => fileInputRef.current?.click()}
      >
        {checkUploadStatus === "uploading"
          ? "Загрузка чека..."
          : userSignup.payment_status === "rejected"
            ? "Загрузить новый чек (JPG/PNG/WebP/PDF)"
            : "Загрузить чек (JPG/PNG/WebP/PDF)"}
      </button>

      {checkFile && (
        <div className="d-flex align-items-center justify-content-between small text-body-secondary">
          <span className="text-truncate">Файл: {checkFile.name}</span>
          <button
            type="button"
            className="btn btn-link btn-sm p-0 text-decoration-none"
            style={{ color: ACCENT_COLOR }}
            onClick={resetLocalState}
          >
            Сбросить
          </button>
        </div>
      )}

      {checkUploadStatus === "error" && checkUploadError && (
        <div className="alert alert-danger py-1 px-2 small mb-0">
          {checkUploadError}
        </div>
      )}

      {checkUploadStatus === "success" && checkUploadInfo && (
        <div className="alert alert-success py-1 px-2 small mb-0">
          {checkUploadInfo}
        </div>
      )}

      <PaymentReceiptModal
        open={ocrModalOpen}
        response={ocrResponse}
        paymentStatus={pendingPaymentStatus}
        submitting={confirmingReceipt}
        onClose={() => setOcrModalOpen(false)}
        onChangeFile={() => {
          setOcrModalOpen(false);
          fileInputRef.current?.click();
        }}
        onConfirm={handleConfirmOcrModal}
      />
    </div>
  );
};
