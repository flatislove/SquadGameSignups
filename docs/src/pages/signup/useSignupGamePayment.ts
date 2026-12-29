import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { PaymentStatus, SignupParticipant } from "../../features/signups/signups.api";
import { createIdempotencyKey } from "../../shared/api/http-client";
import type { ConfirmedReceiptPayload, ReceiptCheckResponse } from "./PaymentReceiptModal";
import {
  buildAuthHeaders,
  formatApiErrorMessage,
  joinApiUrl,
} from "./signupGameDetails.helpers";

interface UseSignupGamePaymentParams {
  gameId: string;
  apiBaseUrl?: string;
  communityId: string;
  token?: string;
  initData?: string;
  onPaymentStatusUpdated: (
    targetId: string,
    paymentStatus: PaymentStatus,
    meta?: { signupId?: string | null; playerId?: string | null },
  ) => Promise<void>;
  onRefreshState: () => Promise<void>;
}

export interface PendingReceiptContext {
  target: SignupParticipant;
  mode: "game" | "deposit";
  file: File;
  amount?: number;
}

const ALLOWED_RECEIPT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

export function validateReceiptFile(file: File): string | null {
  const mime = (file.type || "").toLowerCase();
  const isAllowed =
    ALLOWED_RECEIPT_TYPES.has(mime) || file.name.toLowerCase().endsWith(".pdf");
  if (!isAllowed) {
    return "Неподдерживаемый формат файла. Разрешены: JPG, PNG, WebP, PDF";
  }
  if (file.size <= 0 || file.size > MAX_RECEIPT_BYTES) {
    return "Файл пустой или превышает 10 МБ";
  }
  return null;
}

function buildMultipartAuthHeaders(
  token?: string,
  initData?: string,
): Record<string, string> {
  const raw = buildAuthHeaders(token, initData);
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key.toLowerCase() !== "content-type") {
      headers[key] = value;
    }
  }
  return headers;
}

export function useSignupGamePayment({
  gameId,
  apiBaseUrl,
  communityId,
  token,
  initData,
  onPaymentStatusUpdated,
  onRefreshState,
}: UseSignupGamePaymentParams) {
  const queryClient = useQueryClient();
  const mountedRef = useRef(true);

  const [paymentTarget, setPaymentTarget] = useState<SignupParticipant | null>(null);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [receiptResponse, setReceiptResponse] = useState<ReceiptCheckResponse | null>(null);
  const [receiptPaymentStatus, setReceiptPaymentStatus] = useState<PaymentStatus>("pending");
  const [receiptMode, setReceiptMode] = useState<"game" | "deposit">("game");
  const [receiptSubmitting, setReceiptSubmitting] = useState(false);
  const [pendingReceiptContext, setPendingReceiptContext] =
    useState<PendingReceiptContext | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setPaymentTarget(null);
    setPaymentError(null);
    setReceiptModalOpen(false);
    setReceiptResponse(null);
    setPendingReceiptContext(null);
  }, [gameId]);

  const depositQuery = useQuery({
    queryKey: ["user-deposit-balance", communityId, token ?? ""],
    enabled: Boolean(paymentTarget) && Boolean(token || initData),
    queryFn: async () => {
      const qs =
        communityId && communityId !== "all"
          ? `?community_id=${encodeURIComponent(communityId)}`
          : "";
      const res = await fetch(joinApiUrl(apiBaseUrl, `/api/finance/deposit${qs}`), {
        headers: buildAuthHeaders(token, initData),
      });
      if (!res.ok) {
        throw new Error((await res.text()) || "Не удалось загрузить баланс депозита");
      }
      const data = (await res.json()) as { balance?: number | string };
      const num = Number(data.balance ?? 0);
      return Number.isFinite(num) ? num : 0;
    },
  });

  const openPaymentFor = (participant: SignupParticipant) => {
    setPaymentError(null);
    setPaymentTarget(participant);
  };

  const closeReceiptModal = () => {
    if (receiptSubmitting) return;
    setReceiptModalOpen(false);
    setReceiptResponse(null);
    setPendingReceiptContext(null);
  };

  const closePaymentModal = () => {
    if (paymentSubmitting || receiptSubmitting) return;
    setPaymentError(null);
    setPaymentTarget(null);
    setReceiptModalOpen(false);
    setPendingReceiptContext(null);
    setReceiptResponse(null);
  };

  const handlePayFromDeposit = async (target: SignupParticipant) => {
    if (paymentSubmitting) return;
    setPaymentError(null);
    setPaymentSubmitting(true);
    try {
      const res = await fetch(
        joinApiUrl(apiBaseUrl, `/api/signups/games/${gameId}/pay-deposit`),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": createIdempotencyKey(),
            ...buildAuthHeaders(token, initData),
          },
          body: JSON.stringify({
            signup_id: target.id,
            target_player_id: target.player_id,
            signup_kind: target.signup_kind,
            community_id: communityId !== "all" ? communityId : undefined,
          }),
        },
      );
      if (!res.ok) throw new Error((await res.text()) || "Не удалось списать депозит");

      const body = (await res.json().catch(() => ({}))) as {
        payment_status?: PaymentStatus;
      };
      const nextStatus: PaymentStatus = body.payment_status ?? "deposit";

      await onPaymentStatusUpdated(target.id, nextStatus, {
        signupId: target.id,
        playerId: target.player_id,
      });
      await queryClient.invalidateQueries({ queryKey: ["user-deposit-balance"] });
      if (mountedRef.current) {
        closePaymentModal();
      }
    } catch (err) {
      if (mountedRef.current) {
        setPaymentError(formatApiErrorMessage(err, "Не удалось оплатить с депозита"));
      }
    } finally {
      if (mountedRef.current) {
        setPaymentSubmitting(false);
      }
    }
  };

  const handleUploadReceipt = async (payload: PendingReceiptContext) => {
    if (paymentSubmitting) return;
    const validationError = validateReceiptFile(payload.file);
    if (validationError) {
      setPaymentError(validationError);
      return;
    }

    setPaymentError(null);
    setPaymentSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("file", payload.file);
      formData.append("mode", payload.mode);
      formData.append("signup_id", payload.target.id);
      formData.append("target_player_id", payload.target.player_id);
      if (payload.target.signup_kind) {
        formData.append("signup_kind", payload.target.signup_kind);
      }
      if (payload.amount !== undefined) formData.append("amount", String(payload.amount));
      if (communityId !== "all") formData.append("community_id", communityId);

      const endpoint =
        payload.mode === "deposit"
          ? "/api/finance/deposit/receipt-check"
          : `/api/signups/games/${gameId}/receipt-check`;

      const res = await fetch(joinApiUrl(apiBaseUrl, endpoint), {
        method: "POST",
        headers: buildMultipartAuthHeaders(token, initData),
        body: formData,
      });
      if (!res.ok) throw new Error((await res.text()) || "Не удалось распознать чек");

      const data = (await res.json()) as ReceiptCheckResponse & {
        payment_status?: PaymentStatus;
      };
      if (!mountedRef.current) return;
      setPendingReceiptContext(payload);
      setReceiptMode(payload.mode);
      setReceiptResponse(data);
      setReceiptPaymentStatus(
        (data.payment_status as PaymentStatus | undefined) ??
          (data.success ? "approved" : "pending"),
      );
      setReceiptModalOpen(true);
    } catch (err) {
      if (mountedRef.current) {
        setPaymentError(formatApiErrorMessage(err, "Ошибка загрузки чека"));
      }
    } finally {
      if (mountedRef.current) {
        setPaymentSubmitting(false);
      }
    }
  };

  const handleConfirmReceipt = async (payload: ConfirmedReceiptPayload) => {
    if (receiptSubmitting) return;
    const target = pendingReceiptContext?.target ?? paymentTarget;
    if (!target) return;

    setReceiptSubmitting(true);
    setPaymentError(null);
    try {
      const endpoint =
        receiptMode === "deposit"
          ? "/api/finance/deposit/receipt-confirm"
          : `/api/signups/games/${gameId}/receipt-confirm`;

      const targetPlayerId = payload.targetPlayerId ?? target.player_id;
      const res = await fetch(joinApiUrl(apiBaseUrl, endpoint), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": createIdempotencyKey(),
          ...buildAuthHeaders(token, initData),
        },
        body: JSON.stringify({
          mode: receiptMode,
          signup_id: target.id,
          target_player_id: targetPlayerId,
          signup_kind: target.signup_kind,
          community_id: communityId !== "all" ? communityId : undefined,
          amount: payload.amount,
          receipt_number: payload.receiptNumber,
          raw_text: payload.rawText,
        }),
      });
      if (!res.ok) throw new Error((await res.text()) || "Не удалось применить чек");

      const body = (await res.json().catch(() => ({}))) as {
        payment_status?: PaymentStatus;
      };
      const nextStatus: PaymentStatus = body.payment_status ?? "approved";

      if (receiptMode === "game") {
        await Promise.all([
          onPaymentStatusUpdated(target.id, nextStatus, {
            signupId: target.id,
            playerId: targetPlayerId,
          }),
          queryClient.invalidateQueries({ queryKey: ["user-deposit-balance"] }),
        ]);
      } else {
        await Promise.all([
          onRefreshState(),
          queryClient.invalidateQueries({ queryKey: ["user-deposit-balance"] }),
        ]);
      }

      if (mountedRef.current) {
        setReceiptModalOpen(false);
        setPendingReceiptContext(null);
        setReceiptResponse(null);
        setPaymentTarget(null);
      }
    } catch (err) {
      const message = formatApiErrorMessage(err, "Не удалось применить чек");
      if (mountedRef.current) {
        setPaymentError(message);
      }
      throw new Error(message);
    } finally {
      if (mountedRef.current) {
        setReceiptSubmitting(false);
      }
    }
  };

  return {
    depositBalance: depositQuery.data ?? 0,
    depositLoading: depositQuery.isLoading,
    depositError: depositQuery.isError
      ? formatApiErrorMessage(depositQuery.error, "Не удалось загрузить баланс депозита")
      : null,
    paymentTarget,
    paymentSubmitting,
    paymentError,
    receiptModalOpen,
    receiptResponse,
    receiptPaymentStatus,
    receiptMode,
    receiptSubmitting,
    pendingReceiptContext,
    openPaymentFor,
    closePaymentModal,
    closeReceiptModal,
    setReceiptModalOpen,
    handlePayFromDeposit,
    handleUploadReceipt,
    handleConfirmReceipt,
  };
}
