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
  entryFee?: number | string | null;
  depositBalance?: number | string | null;
  onPayWithDeposit?: () => Promise<unknown>;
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

function parseAmount(value: number | string | null | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const cleaned = value
      .replace(/\s+/g, "")
      .replace(",", ".")
      .match(/-?\d+(?:\.\d+)?/);
    if (!cleaned) return 0;
    const parsed = Number(cleaned[0]);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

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
  entryFee = null,
  depositBalance = null,
  onPayWithDeposit,
  onPaymentStatusUpdated,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const depositFileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  const [uploadMode, setUploadMode] = useState<"game" | "deposit">("game");
  const [checkFile, setCheckFile] = useState<File | null>(null);
  const [checkUploadError, setCheckUploadError] = useState<string | null>(null);
  const [checkUploadInfo, setCheckUploadInfo] = useState<string | null>(null);
  const [checkUploadStatus, setCheckUploadStatus] = useState<
    "idle" | "uploading" | "success" | "error"
  >("idle");
  const [payingDeposit, setPayingDeposit] = useState(false);

  const [ocrModalOpen, setOcrModalOpen] = useState(false);
  const [ocrResponse, setOcrResponse] = useState<CheckDepositResponse | null>(
    null,
  );
  const [pendingPaymentStatus, setPendingPaymentStatus] =
    useState<PaymentStatus>("pending");
  const [confirmingReceipt, setConfirmingReceipt] = useState(false);

  const signupId = userSignup?.id ?? null;
  const playerId = userSignup?.player_id ?? null;
  const signupStatus = String(userSignup?.signup_status ?? "").toLowerCase();
  const isReserve = signupStatus === "reserve";
  const currentPaymentStatus = userSignup?.payment_status ?? null;
  const currentUserName = userSignup?.player_name ?? "вам";

  const feeAmount = parseAmount(entryFee);
  const balanceAmount = parseAmount(depositBalance);
  const hasEnoughDeposit = feeAmount > 0 && balanceAmount >= feeAmount;
  const canPayWithDeposit =
    !isReserve &&
    Boolean(onPayWithDeposit) &&
    currentPaymentStatus !== "approved" &&
    hasEnoughDeposit;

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
    setUploadMode("game");
    setCheckFile(null);
    setCheckUploadError(null);
    setCheckUploadInfo(null);
    setCheckUploadStatus("idle");
    setPayingDeposit(false);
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

  const handleDepositPayClick = async () => {
    if (!onPayWithDeposit) return;
    setPayingDeposit(true);
    setCheckUploadError(null);
    setCheckUploadInfo(null);
    try {
      await onPayWithDeposit();
      if (!mountedRef.current) return;
      setCheckUploadStatus("success");
      setCheckUploadInfo("Игра оплачена с депозита.");
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      setCheckUploadStatus("error");
      setCheckUploadError(
        err instanceof Error ? err.message : "Не удалось оплатить с депозита",
      );
    } finally {
      if (mountedRef.current) {
        setPayingDeposit(false);
      }
    }
  };

  const applyCheckResult = async (
    resp: CheckDepositResponse,
    override?: ConfirmedReceiptPayload,
  ) => {
    const isDepositReceipt = uploadMode === "deposit";
    const serverStatus = resolveServerPaymentStatus(resp);
    const hasManualDetails = Boolean(
      override?.amount.trim() || override?.receiptNumber.trim(),
    );
    const nextPaymentStatus: PaymentStatus =
      serverStatus === "approved"
        ? "approved"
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

    if (!isDepositReceipt) {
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
    } else if (isDepositReceipt) {
      setCheckUploadStatus("success");
      setCheckUploadInfo(
        `${
          metaLabel
            ? `Чек депозита отправлен (${metaLabel}). Ожидает подтверждения администратором группы.`
            : "Чек депозита отправлен. Ожидает подтверждения администратором группы."
        }${duplicateSuffix}`,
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

  const handleCheckFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    mode: "game" | "deposit",
  ) => {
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

    setUploadMode(mode);
    setCheckFile(file);
    setCheckUploadError(null);
    setCheckUploadInfo(null);
    setCheckUploadStatus("uploading");

    try {
      const resp = await postCheckDeposit(
        {
          communityId,
          playerId,
          gameId: mode === "game" ? gameId : undefined,
          gameSignupId: mode === "game" ? signupId : undefined,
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
        uploadMode === "game" &&
        checkFile &&
        chosenPlayerId &&
        chosenPlayerId !== playerId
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
        onChange={(e) => handleCheckFileChange(e, "game")}
      />
      <input
        ref={depositFileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="d-none"
        onChange={(e) => handleCheckFileChange(e, "deposit")}
      />

      {depositBalance !== null && depositBalance !== undefined && (
        <div className="d-flex align-items-center justify-content-between small text-body-secondary px-1">
          <span>Депозит группы: {balanceAmount}</span>
          {canPayWithDeposit && (
            <button
              type="button"
              className="btn btn-sm btn-warning text-dark fw-semibold py-0 px-2"
              disabled={payingDeposit}
              onClick={handleDepositPayClick}
            >
              {payingDeposit ? "Списание..." : `Оплатить с депозита (${feeAmount})`}
            </button>
          )}
        </div>
      )}

      {isReserve ? (
        <div className="alert alert-secondary py-1 px-2 small mb-0">
          Вы в резерве. Оплата и загрузка чека игры откроются после перевода в основной список.
        </div>
      ) : (
        <>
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
            {checkUploadStatus === "uploading" && uploadMode === "game"
              ? "Загрузка чека..."
              : currentPaymentStatus === "rejected"
                ? "Загрузить новый чек (PDF)"
                : "Загрузить чек (PDF)"}
          </button>
        </>
      )}

      <button
        type="button"
        className="btn btn-outline-warning btn-sm w-100 text-uppercase"
        disabled={checkUploadStatus === "uploading"}
        onClick={() => depositFileInputRef.current?.click()}
      >
        {checkUploadStatus === "uploading" && uploadMode === "deposit"
          ? "Загрузка чека депозита..."
          : "Пополнить депозит (чек)"}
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
        <div className="alert alert-danger py-1 px-2 small mb-0" role="alert">
          {checkUploadError}
        </div>
      )}

      {checkUploadStatus === "success" && checkUploadInfo && (
        <div className="alert alert-success py-1 px-2 small mb-0" role="status">
          {checkUploadInfo}
        </div>
      )}

      <PaymentReceiptModal
        open={ocrModalOpen}
        response={ocrResponse}
        paymentStatus={pendingPaymentStatus}
        mode={uploadMode}
        submitting={confirmingReceipt}
        currentUserName={currentUserName}
        currentPlayerId={playerId}
        unpaidPlayers={unpaidPlayers}
        onClose={() => {
          if (!confirmingReceipt) {
            setOcrModalOpen(false);
          }
        }}
        onChangeFile={() => {
          setOcrModalOpen(false);
          if (uploadMode === "deposit") {
            depositFileInputRef.current?.click();
          } else {
            fileInputRef.current?.click();
          }
        }}
        onConfirm={handleConfirmOcrModal}
      />
    </div>
  );
};
