import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  deleteAdminSignupEntry,
  deleteGameSignup,
  getCommunityPlayers,
  getSignupGameDetails,
  patchPaymentStatus,
  patchSignupStatus,
  postAdminAddSignupEntry,
  postGameSignup,
  type PaymentStatus,
  type SignupParticipant,
  type SignupStatus,
} from "../../features/signups/signups.api";
import type { AdminPlacementMode } from "./ManagementSignupDetailsPage.types";

interface UseManagementSignupActionsParams {
  gameId: string;
  effectiveCommunityId: string;
  effectiveApiBaseUrl?: string;
  effectiveToken?: string;
  effectiveInitData?: string;
  canManage: boolean;
  onResetCancel: () => void;
  onAfterAddSuccess: (addedIds: string[]) => void;
}

async function callAdminAddSignup(
  gameId: string,
  playerId: string,
  placement: AdminPlacementMode,
  apiBaseUrl?: string,
  token?: string
): Promise<unknown> {
  const fn = postAdminAddSignupEntry as unknown as (
    gId: string,
    pId: string,
    baseUrl?: string,
    authToken?: string,
    extra?: { placement?: AdminPlacementMode; force_confirmed?: boolean }
  ) => Promise<unknown>;

  if (placement === "auto") {
    return fn(gameId, playerId, apiBaseUrl, token);
  }
  return fn(gameId, playerId, apiBaseUrl, token, {
    placement,
    force_confirmed: placement === "confirmed_tail",
  });
}

export function useManagementSignupActions({
  gameId,
  effectiveCommunityId,
  effectiveApiBaseUrl,
  effectiveToken,
  effectiveInitData,
  canManage,
  onResetCancel,
  onAfterAddSuccess,
}: UseManagementSignupActionsParams) {
  const queryClient = useQueryClient();

  const [adminError, setAdminError] = useState<string | null>(null);
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null);
  const [busyEntryId, setBusyEntryId] = useState<string | null>(null);
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: [
      "signup-game-details",
      gameId,
      effectiveApiBaseUrl ?? "",
      effectiveToken ?? "",
    ],
    queryFn: () =>
      getSignupGameDetails(gameId, effectiveApiBaseUrl, effectiveToken),
    enabled:
      canManage &&
      Boolean(gameId) &&
      (Boolean(effectiveToken) || Boolean(effectiveInitData)),
  });

  const playersQuery = useQuery({
    queryKey: [
      "community-players",
      effectiveCommunityId,
      effectiveApiBaseUrl ?? "",
      effectiveToken ?? "",
    ],
    queryFn: () =>
      getCommunityPlayers(
        effectiveCommunityId,
        effectiveApiBaseUrl,
        effectiveToken
      ),
    enabled:
      canManage &&
      Boolean(effectiveCommunityId) &&
      effectiveCommunityId !== "all" &&
      Boolean(effectiveToken),
  });

  const refreshState = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["signup-game-details", gameId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["signup-group-games", effectiveCommunityId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["match-tracker-games", effectiveCommunityId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["management-games", effectiveCommunityId],
      }),
    ]);
  };

  const signupMutation = useMutation({
    mutationFn: () =>
      postGameSignup(gameId, effectiveApiBaseUrl, effectiveToken),
    onSuccess: async () => {
      setAdminError(null);
      onResetCancel();
      await refreshState();
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () =>
      deleteGameSignup(gameId, effectiveApiBaseUrl, effectiveToken),
    onSuccess: async () => {
      setAdminError(null);
      onResetCancel();
      await refreshState();
    },
  });

  const addPlayersMutation = useMutation({
    mutationFn: async ({
      playerIds,
      placement,
    }: {
      playerIds: string[];
      placement: AdminPlacementMode;
    }) => {
      const addedIds: string[] = [];
      for (const playerId of playerIds) {
        try {
          await callAdminAddSignup(
            gameId,
            playerId,
            placement,
            effectiveApiBaseUrl,
            effectiveToken
          );
          addedIds.push(playerId);
        } catch (err) {
          if (addedIds.length > 0) {
            onAfterAddSuccess(addedIds);
            await refreshState();
          }
          throw err;
        }
      }
      return addedIds;
    },
    onSuccess: async (addedIds) => {
      setAdminError(null);
      onAfterAddSuccess(addedIds);
      await refreshState();
    },
    onError: (err: unknown) => {
      setAdminError(
        err instanceof Error ? err.message : "Ошибка добавления игроков"
      );
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({
      signupId,
      signupStatus,
    }: {
      signupId: string;
      signupStatus: SignupStatus;
    }) => {
      await patchSignupStatus(
        gameId,
        signupId,
        signupStatus,
        effectiveApiBaseUrl,
        effectiveToken
      );
    },
    onSuccess: async () => {
      setAdminError(null);
      await refreshState();
    },
    onError: (err: unknown) => {
      setAdminError(
        err instanceof Error ? err.message : "Ошибка изменения статуса записи"
      );
    },
  });

  const paymentMutation = useMutation({
    mutationFn: async ({
      signupId,
      paymentStatus,
    }: {
      signupId: string;
      paymentStatus: PaymentStatus;
    }) => {
      return patchPaymentStatus(
        gameId,
        signupId,
        paymentStatus,
        effectiveApiBaseUrl,
        effectiveToken
      );
    },
    onSuccess: async (result: unknown) => {
      setAdminError(null);
      const resObj =
        result && typeof result === "object"
          ? (result as {
              paid_via_deposit?: boolean;
              new_balance?: number;
              refunded_amount?: number;
              payment_status?: string;
            })
          : null;

      if (typeof resObj?.refunded_amount === "number") {
        const balanceSuffix =
          typeof resObj.new_balance === "number"
            ? `, баланс: ${resObj.new_balance}`
            : "";
        setPaymentNotice(
          `Возврат ${resObj.refunded_amount} зачислен на депозит${balanceSuffix}.`
        );
      } else if (resObj?.paid_via_deposit) {
        const balanceSuffix =
          typeof resObj.new_balance === "number"
            ? `, остаток: ${resObj.new_balance}`
            : "";
        setPaymentNotice(`Оплата списана с депозита${balanceSuffix}.`);
      } else {
        setPaymentNotice(null);
      }

      await refreshState();
    },
    onError: (err: unknown) => {
      setPaymentNotice(null);
      setAdminError(
        err instanceof Error ? err.message : "Ошибка изменения статуса оплаты"
      );
    },
  });

  const removeEntryMutation = useMutation({
    mutationFn: (signupId: string) =>
      deleteAdminSignupEntry(
        gameId,
        signupId,
        effectiveApiBaseUrl,
        effectiveToken
      ),
    onSuccess: async () => {
      setAdminError(null);
      await refreshState();
    },
    onError: (err: unknown) => {
      setAdminError(
        err instanceof Error ? err.message : "Ошибка удаления игрока"
      );
    },
  });

  const handleAddPlayersManual = async (
    playerIds: string[],
    placement: AdminPlacementMode
  ) => {
    if (playerIds.length === 0 || !canManage) return;
    setAdminError(null);
    try {
      await addPlayersMutation.mutateAsync({ playerIds, placement });
    } catch {
      // Ошибка уже записана в adminError через onError
    }
  };

  const handleAdminSetStatus = async (
    participant: SignupParticipant,
    nextStatus: SignupStatus
  ) => {
    if (!canManage) return;
    setAdminError(null);
    setBusyEntryId(participant.id);
    try {
      await statusMutation.mutateAsync({
        signupId: participant.id,
        signupStatus: nextStatus,
      });
    } catch {
      // Ошибка уже записана в adminError через onError
    } finally {
      setBusyEntryId((prev) => (prev === participant.id ? null : prev));
    }
  };

  const handleAdminToggleStatus = async (participant: SignupParticipant) => {
    await handleAdminSetStatus(
      participant,
      participant.signup_status === "confirmed"
        ? ("reserve" as SignupStatus)
        : ("confirmed" as SignupStatus)
    );
  };

  const handleAdminChangePayment = async (
    participant: SignupParticipant,
    nextStatus: PaymentStatus
  ) => {
    if (!canManage) return;
    setAdminError(null);
    setPaymentNotice(null);
    setBusyPaymentId(participant.id);
    try {
      await paymentMutation.mutateAsync({
        signupId: participant.id,
        paymentStatus: nextStatus,
      });
    } catch {
      // Ошибка уже записана в adminError через onError
    } finally {
      setBusyPaymentId((prev) => (prev === participant.id ? null : prev));
    }
  };

  const handleAdminRemoveParticipant = async (
    participant: SignupParticipant
  ) => {
    if (!canManage) return;
    setAdminError(null);
    setBusyEntryId(participant.id);
    try {
      await removeEntryMutation.mutateAsync(participant.id);
    } catch {
      // Ошибка уже записана в adminError через onError
    } finally {
      setBusyEntryId((prev) => (prev === participant.id ? null : prev));
    }
  };

  const clearNotices = () => {
    setAdminError(null);
    setPaymentNotice(null);
  };

  return {
    detailQuery,
    playersQuery,
    adminError,
    paymentNotice,
    busyEntryId,
    busyPaymentId,
    signupMutation,
    cancelMutation,
    addPlayersMutation,
    statusMutation,
    paymentMutation,
    removeEntryMutation,
    clearNotices,
    handleAddPlayersManual,
    handleAdminSetStatus,
    handleAdminToggleStatus,
    handleAdminChangePayment,
    handleAdminRemoveParticipant,
  };
}
