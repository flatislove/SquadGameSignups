import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  postCheckDeposit,
  type CheckDepositResponse,
  type PaymentStatus,
  type SignupParticipant,
} from "../../features/signups/signups.api";
import {
  PaymentReceiptModal,
  type ConfirmedReceiptPayload,
} from "./PaymentReceiptModal";
import { extractUnpaidReceiptRecipients } from "./SignupParticipantsList";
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
  userSignup: SignupParticipant | null;
  confirmedList?: SignupParticipant[];
  reserveList?: SignupParticipant[];
  onPaymentStatusUpdated: (
    targetId: string,
    paymentStatus: PaymentStatus,
    meta?: {
      signupId?: string | null;
      playerId?: string | null;
      amount?: string;
      receiptNumber?: string;
    },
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

function formatRecognizedAmount(resp?: CheckDepositResponse): string | null {
  const rawAmount = resp?.extracted_amount ?? resp?.recognized_amount;
  if (rawAmount === null || rawAmount === undefined || rawAmount === "") {
    return null;
  }
  return `Сумма в чеке: ${rawAmount}`;
}

function formatReceiptMeta(resp?: CheckDepositResponse): string | null {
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

function resolveServerPaymentStatus(resp?: CheckDepositResponse): PaymentStatus {
  const resolved = String(resp?.payment_status ?? resp?.status ?? "pending")
    .trim()
    .toLowerCase() as PaymentStatus;
  return VALID_PAYMENT_STATUSES.includes(resolved) ? resolved : "pending";
}

function findSignupIdByPlayerId(
  playerId: string | null | undefined,
  confirmedList: SignupParticipant[],
  reserveList: SignupParticipant[],
  fallbackSignupId: string | null,
): string | null {
  if (!playerId) return fallbackSignupId;
  const all = [...confirmedList, ...reserveList];
  const matched = all.find(
    (p) => String(p.player_id ?? "") === String(playerId),
  );
  return matched?.id ?? fallbackSignupId;
}

export const SignupReceiptPanel: React.FC<SignupReceiptPanelProps> = ({
  apiBaseUrl,
  communityId,
  gameId,
  token,
  initData,
  userSignup,
  confirmedList = [],
  reserveList = [],
  onPaymentStatusUpdated,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  const [checkFile, setCheckFile] = useState<File | null>(null);
  const [checkUploadError, setCheckUploadError] = useState<string | null>(null);
  const [checkUploadInfo, setCheckUploadInfo] = useState<string | null>(null);
  const [checkUploadStatus, setCheckUploadStatus] = useState<
    "idle" | "uploading" | "success" | "error"
  >("idle");

  const [ocrModalOpen, setOcrModalOpen] = useState(false);
  const [ocrResponse, setOcrResponse] = useState<CheckDepositResponse | null>(
    null,
  );
  const [pendingPaymentStatus, setPendingPaymentStatus] =
    useState<PaymentStatus>("pending");
  const [confirmingReceipt, setConfirmingReceipt] = useState(false);

  const signupId = userSignup?.id ?? null;
  const playerId = userSignup?.player_id ?? null;
  const currentPaymentStatus = userSignup?.payment_status ?? null;
  const currentUserName = userSignup?.player_name ?? "вам";

  const unpaidPlayers = useMemo(
    () => extractUnpaidReceiptRecipients(confirmedList, reserveList),
    [confirmedList, reserveList],
  );

  useEffect(() => {
    mountedRef.current = true;
    ensureRussoOneFontLoaded();
    return () => {
      mountedRef.current = false;
    };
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
  }, [gameId, signupId]);

  if (!userSignup || !signupId) {
    return null;
  }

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

  const applyCheckResult = async (
    resp: CheckDepositResponse,
    override?: ConfirmedReceiptPayload,
  ) => {
    const serverStatus = resolveServerPaymentStatus(resp);
    const hasManualDetails = Boolean(
      override?.amount.trim() || override?.receiptNumber.trim(),
    );
    const nextPaymentStatus: PaymentStatus =
      serverStatus === "approved"
        ? "approved"
        : serverStatus === "rejected"
          ? "rejected"
          : override && hasManualDetails
            ? "pending"
            : serverStatus;

    const resolvedPlayerId =
      override?.targetPlayerId && override.targetPlayerId.trim()
        ? override.targetPlayerId.trim()
        : playerId;
    const resolvedSignupId = findSignupIdByPlayerId(
      resolvedPlayerId,
      confirmedList,
      reserveList,
      signupId,
    );
    const targetId = resolvedPlayerId || resolvedSignupId || signupId;
    const targetName =
      override?.targetPlayerName && override.targetPlayerName.trim()
        ? override.targetPlayerName.trim()
        : currentUserName;

    try {
      await onPaymentStatusUpdated(targetId, nextPaymentStatus, {
        signupId: resolvedSignupId,
        playerId: resolvedPlayerId,
        amount: override?.amount?.trim(),
        receiptNumber: override?.receiptNumber?.trim(),
      });
    } catch {
      // Не срываем уведомление о результате проверки чека при сбое фонового обновления кэша
    }

    if (!mountedRef.current) return;

    const effectiveAmount =
      override?.amount !== undefined ? override.amount : null;
    const effectiveNumber =
      override?.receiptNumber !== undefined ? override.receiptNumber : null;
    const effectiveText =
      override?.rawText !== undefined ? override.rawText : resp?.raw_text;

    const mergedResp: CheckDepositResponse = {
      ...resp,
      ...(effectiveText !== undefined ? { raw_text: effectiveText } : {}),
      ...(effectiveAmount !== null && effectiveAmount !== ""
        ? { extracted_amount: effectiveAmount, recognized_amount: effectiveAmount }
        : {}),
      ...(effectiveNumber !== null && effectiveNumber !== ""
        ? { receipt_number: effectiveNumber }
        : {}),
    };

    setOcrResponse(mergedResp);
    setPendingPaymentStatus(nextPaymentStatus);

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
          ? `Чек распознан, оплата зачислена для ${targetName}. ${metaLabel}.${duplicateSuffix}`
          : `Чек распознан, оплата зачислена для ${targetName}.${duplicateSuffix}`,
      );
    } else {
      setCheckUploadStatus("success");
      setCheckUploadInfo(
        `${
          metaLabel
            ? `Чек сохранён с данными: ${metaLabel}. Статус оплаты: на проверке.`
            : resp?.message || "Чек загружен. Статус оплаты: на проверке."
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

    if (!playerId || !communityId || communityId === "all") {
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
      const resp = await postCheckDeposit(
        {
          communityId,
          playerId,
          gameId,
          gameSignupId: signupId,
          file,
        },
        apiBaseUrl,
        token,
        initData,
      );

      if (!mountedRef.current) return;
      setOcrResponse(resp);
      setPendingPaymentStatus(resolveServerPaymentStatus(resp));
      setOcrModalOpen(true);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      const message =
        err instanceof Error ? err.message : "Ошибка при загрузке чека";
      setCheckUploadStatus("error");
      setCheckUploadInfo(null);
      setCheckUploadError(message);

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
      const chosenPlayerId =
        confirmed.targetPlayerId && confirmed.targetPlayerId.trim()
          ? confirmed.targetPlayerId.trim()
          : playerId;
      const chosenSignupId = findSignupIdByPlayerId(
        chosenPlayerId,
        confirmedList,
        reserveList,
        signupId,
      );

      let effectiveResp = ocrResponse;
      if (
        checkFile &&
        chosenPlayerId &&
        chosenPlayerId !== playerId &&
        resolveServerPaymentStatus(ocrResponse) === "approved"
      ) {
        effectiveResp = await postCheckDeposit(
          {
            communityId,
            playerId: chosenPlayerId,
            gameId,
            gameSignupId: chosenSignupId,
            file: checkFile,
          },
          apiBaseUrl,
          token,
          initData,
        );
      }

      if (!mountedRef.current) return;
      await applyCheckResult(effectiveResp, confirmed);
      if (mountedRef.current) {
        setOcrModalOpen(false);
      }
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      const message =
        err instanceof Error ? err.message : "Ошибка при зачислении оплаты";
      setCheckUploadStatus("error");
      setCheckUploadInfo(null);
      setCheckUploadError(message);
    } finally {
      if (mountedRef.current) {
        setConfirmingReceipt(false);
      }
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

      {currentPaymentStatus === "rejected" && (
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
          : currentPaymentStatus === "rejected"
            ? "Загрузить новый чек (JPG/PNG/WebP/PDF)"
            : "Загрузить чек (JPG/PNG/WebP/PDF)"}
      </button>

      {(checkFile || ocrResponse) && (
        <div className="d-flex align-items-center justify-content-between gap-2 small text-body-secondary">
          <span className="text-truncate">
            {checkFile ? `Файл: ${checkFile.name}` : "Результат проверки сохранён"}
          </span>
          <div className="d-flex align-items-center gap-2 shrink-0">
            {ocrResponse && (
              <button
                type="button"
                className="btn btn-link btn-sm p-0 text-decoration-none"
                style={{ color: ACCENT_COLOR }}
                onClick={() => setOcrModalOpen(true)}
              >
                Открыть данные
              </button>
            )}
            {checkFile && (
              <button
                type="button"
                className="btn btn-link btn-sm p-0 text-decoration-none text-secondary"
                onClick={resetLocalState}
              >
                Сбросить
              </button>
            )}
          </div>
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
        currentUserName={currentUserName}
        currentPlayerId={playerId}
        unpaidPlayers={unpaidPlayers}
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
