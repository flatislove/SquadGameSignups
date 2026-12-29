import React, { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSignupSession } from "../../app/providers";
import {
  getSelectedCommunityId,
  getSessionToken,
  getTelegramUserId,
} from "../../features/auth/session-store";
import {
  deleteGameSignup,
  getSignupGameDetails,
  postGameSignup,
  postSuggestSignupPlayer,
  type PaymentStatus,
  type SignupParticipant,
  type SignupStatus,
} from "../../features/signups/signups.api";
import { PRIMARY_BTN_STYLE, ensureRussoOneFontLoaded } from "../../pages/live_match/matchPage.types";
import { ParticipantPaymentModal } from "./ParticipantPaymentModal";
import PaymentReceiptModal from "./PaymentReceiptModal";
import { SignupGameActions } from "./SignupGameActions";
import { SignupGameHeaderAndInfo } from "./SignupGameHeaderAndInfo";
import { SignupParticipantsList } from "./SignupParticipantsList";
import { SignupSuggestedList } from "./SignupSuggestedList";
import { SuggestPlayerModal } from "./SuggestPlayerModal";
import {
  BackChevronIcon,
  CLOSED_GAME_STATUSES,
  STARTED_GAME_STATUSES,
  formatApiErrorMessage,
} from "./signupGameDetails.helpers";
import { useSignupGamePayment } from "./useSignupGamePayment";

interface SignupGameDetailsProps {
  apiBaseUrl?: string;
  communityId?: string | null;
  gameId: string;
  token?: string;
  onBack: () => void;
}

function parseEntryFee(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const match = value.replace(/\s+/g, "").replace(",", ".").match(/-?\d+(?:\.\d+)?/);
    if (!match) return 0;
    const parsed = Number(match[0]);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function isPaidStatus(status: unknown, isPaid?: boolean): boolean {
  if (isPaid) return true;
  return status === "approved" || status === "deposit" || status === "waived";
}

export const SignupGameDetails: React.FC<SignupGameDetailsProps> = ({
  apiBaseUrl,
  communityId,
  gameId,
  token,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const session = useSignupSession();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [confirmCancel, setConfirmCancel] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestMessage, setSuggestMessage] = useState<string | null>(null);
  const [suggestError, setSuggestError] = useState<string | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setConfirmCancel(false);
    setSuggestOpen(false);
    setSuggestMessage(null);
    setSuggestError(null);
  }, [gameId]);

  const effectiveApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;
  const effectiveToken = (token && token.trim()) || getSessionToken() || undefined;
  const effectiveInitData = session.initDataRaw || undefined;
  const detailQueryKey = ["signup-game-details", gameId, effectiveToken ?? ""] as const;

  const detailQuery = useQuery({
    queryKey: detailQueryKey,
    queryFn: () => getSignupGameDetails(gameId, effectiveApiBaseUrl, effectiveToken),
    enabled: Boolean(gameId) && (Boolean(effectiveToken) || Boolean(effectiveInitData)),
  });

  const gameCommunityId = (
    detailQuery.data?.game as { community_id?: string | null } | undefined
  )?.community_id;

  const effectiveCommunityId =
    (communityId !== undefined ? communityId : getSelectedCommunityId())?.trim() ||
    (gameCommunityId ? String(gameCommunityId).trim() : "") ||
    "all";

  const refreshState = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["signup-game-details", gameId] }),
      queryClient.invalidateQueries({ queryKey: ["signup-group-games"] }),
      queryClient.invalidateQueries({ queryKey: ["user-deposit-balance"] }),
    ]);
  };

  const handlePaymentStatusUpdated = async (
    targetId: string,
    paymentStatus: PaymentStatus,
    meta?: { signupId?: string | null; playerId?: string | null },
  ) => {
    const matchedSignupId = meta?.signupId ?? null;
    const matchedPlayerId = meta?.playerId ?? null;

    queryClient.setQueryData(detailQueryKey, (prev: unknown) => {
      if (!prev || typeof prev !== "object") return prev;
      const typed = prev as { signups?: Array<Record<string, unknown>>; [key: string]: unknown };
      if (!Array.isArray(typed.signups)) return prev;
      return {
        ...typed,
        signups: typed.signups.map((item) => {
          const itemId = String(item.id ?? "");
          const itemPlayerId = String(item.player_id ?? "");
          const isMatch =
            (matchedSignupId && itemId === matchedSignupId) ||
            (matchedPlayerId && itemPlayerId === matchedPlayerId) ||
            itemId === targetId ||
            itemPlayerId === targetId;
          return isMatch
            ? {
                ...item,
                payment_status: paymentStatus,
                is_paid: isPaidStatus(paymentStatus),
              }
            : item;
        }),
      };
    });
    await refreshState();
  };

  const payment = useSignupGamePayment({
    gameId,
    apiBaseUrl: effectiveApiBaseUrl,
    communityId: effectiveCommunityId,
    token: effectiveToken,
    initData: effectiveInitData,
    onPaymentStatusUpdated: handlePaymentStatusUpdated,
    onRefreshState: refreshState,
  });

  const signupMutation = useMutation({
    mutationFn: (options?: { voluntaryReserve?: boolean }) =>
      postGameSignup(gameId, effectiveApiBaseUrl, effectiveToken, options),
    onSuccess: async () => {
      setConfirmCancel(false);
      setSuggestMessage(null);
      await refreshState();
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => deleteGameSignup(gameId, effectiveApiBaseUrl, effectiveToken),
    onSuccess: async () => {
      setConfirmCancel(false);
      setSuggestMessage(null);
      await refreshState();
    },
  });

  const suggestMutation = useMutation({
    mutationFn: (playerName: string) =>
      postSuggestSignupPlayer(gameId, { playerName }, effectiveApiBaseUrl, effectiveToken),
    onSuccess: async () => {
      setSuggestError(null);
      setSuggestMessage("Игрок отправлен на одобрение администратору.");
      setSuggestOpen(false);
      await refreshState();
    },
    onError: (err: unknown) => {
      setSuggestError(formatApiErrorMessage(err, "Не удалось предложить игрока"));
    },
  });

  const allSignups = detailQuery.data?.signups ?? [];
  const currentTgUserId = detailQuery.data?.current_tg_user_id ?? getTelegramUserId() ?? null;

  const userSignup = useMemo(
    () =>
      currentTgUserId !== null
        ? allSignups.find(
            (item) =>
              String(item.tg_user_id) === String(currentTgUserId) &&
              item.signup_status !== "cancelled" &&
              item.signup_status !== "suggested",
          ) ?? null
        : null,
    [allSignups, currentTgUserId],
  );

  const confirmedList = useMemo(
    () =>
      [...allSignups]
        .filter(
          (s) =>
            s.signup_status === "confirmed" ||
            s.signup_status === "pending_payment",
        )
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    [allSignups],
  );
  const reserveList = useMemo(
    () =>
      [...allSignups]
        .filter((s) => s.signup_status === "reserve")
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    [allSignups],
  );
  const suggestedList = useMemo(
    () =>
      [...allSignups]
        .filter((s) => s.signup_status === "suggested")
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    [allSignups],
  );

  const unpaidPlayers = useMemo(
    () =>
      [...confirmedList, ...reserveList]
        .filter((p) => !isPaidStatus(p.payment_status, p.is_paid))
        .map((p) => ({
          id: p.player_id,
          name: p.player_name,
          payment_status: p.payment_status,
        })),
    [confirmedList, reserveList],
  );

  if (detailQuery.isLoading || detailQuery.isError || !detailQuery.data) {
    return (
      <div
        data-bs-theme="dark"
        className="container py-2 text-light"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        <button
          type="button"
          className="btn btn-sm text-uppercase d-inline-flex align-items-center gap-1 mb-2"
          style={PRIMARY_BTN_STYLE}
          onClick={onBack}
        >
          <BackChevronIcon />
          <span>К списку игр</span>
        </button>
        {detailQuery.isLoading ? (
          <div className="text-body-secondary py-3 small">Загрузка страницы записи...</div>
        ) : (
          <div className="alert alert-danger py-2 small" role="alert">
            {formatApiErrorMessage(detailQuery.error, "Игра не найдена")}
          </div>
        )}
      </div>
    );
  }

  const { game } = detailQuery.data;
  const userSignupStatus: SignupStatus | null = userSignup?.signup_status ?? null;
  const userPaymentStatus = (userSignup?.payment_status ?? "unpaid") as PaymentStatus;
  const rawGameStatus = String((game as { status?: string } | undefined)?.status ?? "")
    .trim()
    .toLowerCase();
  const isGameStarted = STARTED_GAME_STATUSES.has(rawGameStatus);
  const isGameClosed = CLOSED_GAME_STATUSES.has(rawGameStatus);
  const entryFee = parseEntryFee((game as { entry_fee?: unknown }).entry_fee);
  const allowVoluntaryReserve = Boolean(game.allow_voluntary_reserve);
  const actionError = signupMutation.error
    ? formatApiErrorMessage(signupMutation.error, "Не удалось записаться на игру")
    : cancelMutation.error
      ? formatApiErrorMessage(cancelMutation.error, "Не удалось отменить запись")
      : null;

  return (
    <div
      data-bs-theme="dark"
      className="container py-2 text-light"
      style={{ fontVariantNumeric: "tabular-nums" }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,image/*"
        className="d-none"
        onChange={(e) => {
          const nextFile = e.target.files?.[0];
          if (nextFile && payment.pendingReceiptContext) {
            void payment.handleUploadReceipt({ ...payment.pendingReceiptContext, file: nextFile });
          }
          e.target.value = "";
        }}
      />

      <SignupGameHeaderAndInfo
        game={game}
        userSignupStatus={userSignupStatus}
        userPaymentStatus={userPaymentStatus}
        onBack={() => {
          setConfirmCancel(false);
          onBack();
        }}
      />

      <SignupGameActions
        isUserSignedUp={Boolean(userSignup)}
        canSignupToGame={!isGameStarted && !isGameClosed}
        isGameStarted={isGameStarted}
        isGameClosed={isGameClosed}
        isMainFull={confirmedList.length >= game.player_limit}
        allowVoluntaryReserve={allowVoluntaryReserve}
        confirmCancel={confirmCancel}
        actionError={actionError}
        suggestError={suggestError}
        suggestMessage={suggestMessage}
        suggestOpen={suggestOpen}
        signupPending={signupMutation.isPending}
        cancelPending={cancelMutation.isPending}
        suggestPending={suggestMutation.isPending}
        onSignup={() => signupMutation.mutate(undefined)}
        onSignupReserve={() => signupMutation.mutate({ voluntaryReserve: true })}
        onRequestCancel={() => setConfirmCancel(true)}
        onConfirmCancel={() => cancelMutation.mutate()}
        onKeepCancel={() => setConfirmCancel(false)}
        onOpenSuggest={() => {
          setSuggestError(null);
          setSuggestMessage(null);
          setSuggestOpen(true);
        }}
      />

      <SignupParticipantsList
        confirmedList={confirmedList}
        reserveList={reserveList}
        playerLimit={game.player_limit}
        canManage={false}
        onOpenPaymentModal={(participant: SignupParticipant) => payment.openPaymentFor(participant)}
      />

      <SignupSuggestedList suggestedList={suggestedList} />

      <SuggestPlayerModal
        isOpen={suggestOpen && !isGameClosed}
        isSubmitting={suggestMutation.isPending}
        error={suggestError}
        onClearError={() => setSuggestError(null)}
        onClose={() => {
          if (!suggestMutation.isPending) setSuggestOpen(false);
        }}
        onSubmit={(playerName) => {
          setSuggestError(null);
          suggestMutation.mutate(playerName);
        }}
      />

      <ParticipantPaymentModal
        open={Boolean(payment.paymentTarget) && !payment.receiptModalOpen}
        targetSignup={payment.paymentTarget}
        entryFee={entryFee}
        depositBalance={payment.depositBalance}
        submitting={payment.paymentSubmitting}
        error={payment.paymentError ?? payment.depositError}
        onClose={payment.closePaymentModal}
        onPayFromDeposit={payment.handlePayFromDeposit}
        onUploadReceipt={payment.handleUploadReceipt}
      />

      <PaymentReceiptModal
        open={payment.receiptModalOpen}
        response={payment.receiptResponse}
        paymentStatus={payment.receiptPaymentStatus}
        mode={payment.receiptMode}
        submitting={payment.receiptSubmitting}
        currentUserName={userSignup?.player_name || "вам"}
        currentPlayerId={userSignup?.player_id ?? null}
        unpaidPlayers={unpaidPlayers}
        onClose={payment.closeReceiptModal}
        onChangeFile={() => fileInputRef.current?.click()}
        onConfirm={payment.handleConfirmReceipt}
      />
    </div>
  );
};
