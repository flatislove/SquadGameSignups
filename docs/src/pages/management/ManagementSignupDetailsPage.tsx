import React, { useEffect, useMemo, useState } from "react";
import { isManagerRole } from "../../shared/community-role";
import { SubScreen } from "../../components/SubScreen";
import { useSignupSession } from "../../app/providers";
import {
  getSelectedCommunityId,
  getSessionToken,
} from "../../features/auth/session-store";
import { SignupParticipantsList } from "../signup/SignupParticipantsList";
import type {
  PaymentStatus,
  SignupParticipant,
  SignupStatus,
} from "../../features/signups/signups.api";
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";
import {
  CLOSED_GAME_STATUSES,
  STARTED_GAME_STATUSES,
  type AdminPlacementMode,
  type ManagementSignupDetailsPageProps,
} from "./ManagementSignupDetailsPage.types";
import { useManagementSignupActions } from "./useManagementSignupActions";
import { AddPlayersModal } from "./AddPlayersModal";
import {
  ParticipantManageModal,
  type PaymentChangeOptions,
} from "./ParticipantManageModal";

export const ManagementSignupDetailsPage: React.FC<
  ManagementSignupDetailsPageProps
> = ({ community, gameId, token, apiBaseUrl, onBack }) => {
  const session = useSignupSession();

  const [confirmCancel, setConfirmCancel] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [managedParticipant, setManagedParticipant] =
    useState<SignupParticipant | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const effectiveApiBaseUrl =
    (apiBaseUrl ?? session.apiBaseUrl ?? "").trim().replace(/\/+$/, "") ||
    undefined;
  const effectiveToken =
    (token && token.trim()) || getSessionToken() || undefined;
  const effectiveInitData = session.initDataRaw || undefined;
  const effectiveCommunityId =
    String(community.id || getSelectedCommunityId() || "").trim() || "all";
  const canManage = isManagerRole(community.role);

  const actions = useManagementSignupActions({
    gameId,
    effectiveCommunityId,
    effectiveApiBaseUrl,
    effectiveToken,
    effectiveInitData,
    canManage,
    onResetCancel: () => setConfirmCancel(false),
    onAfterAddSuccess: () => {
      setAddModalOpen(false);
    },
  });

  useEffect(() => {
    setConfirmCancel(false);
    setAddModalOpen(false);
    setManagedParticipant(null);
    actions.clearNotices();
  }, [gameId]);

  const allSignups = actions.detailQuery.data?.signups ?? [];
  const communityPlayers = actions.playersQuery.data ?? [];
  const currentTgUserId = actions.detailQuery.data?.current_tg_user_id ?? null;

  const syncedManagedParticipant = useMemo(() => {
    if (!managedParticipant) return null;
    return (
      allSignups.find((entry) => entry.id === managedParticipant.id) ??
      managedParticipant
    );
  }, [allSignups, managedParticipant]);

  const userSignup = useMemo(
    () =>
      currentTgUserId !== null
        ? allSignups.find(
            (item) =>
              item.tg_user_id === currentTgUserId &&
              item.signup_status !== "cancelled"
          ) ?? null
        : null,
    [allSignups, currentTgUserId]
  );

  const suggestedList = useMemo(
    () =>
      [...allSignups]
        .filter(
          (s) =>
            String(s.signup_status) === "suggested" ||
            Boolean((s as { is_suggested?: boolean }).is_suggested)
        )
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    [allSignups]
  );

  const confirmedList = useMemo(
    () =>
      [...allSignups]
        .filter(
          (s) =>
            s.signup_status === "confirmed" ||
            s.signup_status === "pending_payment"
        )
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    [allSignups]
  );

  const reserveList = useMemo(
    () =>
      [...allSignups]
        .filter((s) => s.signup_status === "reserve")
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    [allSignups]
  );

  const availablePlayers = useMemo(() => {
    const signedUpPlayerIds = new Set(
      allSignups
        .filter((entry) => entry.signup_status !== "cancelled")
        .map((entry) => String(entry.player_id))
    );
    return communityPlayers.filter((player) => !signedUpPlayerIds.has(player.id));
  }, [communityPlayers, allSignups]);

  const rawGameStatus = String(
    (actions.detailQuery.data?.game as { status?: string } | undefined)
      ?.status ?? ""
  )
    .trim()
    .toLowerCase();
  const isGameStarted = STARTED_GAME_STATUSES.has(rawGameStatus);
  const isGameClosed = CLOSED_GAME_STATUSES.has(rawGameStatus);
  const canSignupToGame = !isGameStarted && !isGameClosed;

  const isAnyMutationPending =
    actions.signupMutation.isPending ||
    actions.cancelMutation.isPending ||
    actions.statusMutation.isPending ||
    actions.skipPromotionMutation.isPending ||
    actions.paymentMutation.isPending ||
    actions.removeEntryMutation.isPending ||
    actions.addPlayersMutation.isPending;

  const handleBackClick = () => {
    setConfirmCancel(false);
    setAddModalOpen(false);
    setManagedParticipant(null);
    actions.clearNotices();
    onBack();
  };

  const handleApproveSuggested = async (
    participant: SignupParticipant,
    placement: AdminPlacementMode
  ) => {
    const placementKey = String(placement);
    if (placementKey === "wildcard") {
      await actions.handleAdminSetStatus(participant, "confirmed" as SignupStatus);
      return;
    }
    const targetStatus: SignupStatus =
      placementKey === "reserve"
        ? ("reserve" as SignupStatus)
        : ("confirmed" as SignupStatus);
    await actions.handleAdminSetStatus(participant, targetStatus);
  };

  const handleModalMoveTo = async (
    participant: SignupParticipant,
    target: SignupStatus | "confirmed_tail" | "wildcard"
  ) => {
    const nextStatus: SignupStatus =
      target === "confirmed_tail" || target === "wildcard"
        ? ("confirmed" as SignupStatus)
        : target;
    await actions.handleAdminSetStatus(participant, nextStatus);
    setManagedParticipant(null);
  };

  const handleModalChangePayment = async (
    participant: SignupParticipant,
    nextStatus: PaymentStatus,
    options?: PaymentChangeOptions
  ) => {
    await actions.handleAdminChangePayment(participant, nextStatus, options);
    setManagedParticipant((prev) =>
      prev && prev.id === participant.id
        ? {
            ...prev,
            payment_status: nextStatus,
            payment_due_at: options?.clearDueAt
              ? null
              : options?.paymentDueAt ?? prev.payment_due_at,
          }
        : prev
    );
  };

  const handleModalRemove = async (
    participant: SignupParticipant,
    options?: { rejectPlusOne?: boolean }
  ) => {
    await actions.handleAdminRemoveParticipant(participant, options);
    setManagedParticipant(null);
  };

  if (!canManage) {
    return (
      <SubScreen title="Запись" onBack={handleBackClick}>
        <div data-bs-theme="dark" className="alert alert-warning py-2 px-3 small">
          Управление записью доступно только организаторам и администраторам
          сообщества.
        </div>
      </SubScreen>
    );
  }

  if (actions.detailQuery.isLoading) {
    return (
      <SubScreen title="Запись" onBack={handleBackClick}>
        <div data-bs-theme="dark" className="text-body-secondary py-3 small">
          Загрузка записи на игру...
        </div>
      </SubScreen>
    );
  }

  if (actions.detailQuery.isError || !actions.detailQuery.data) {
    return (
      <SubScreen title="Запись" onBack={handleBackClick}>
        <div data-bs-theme="dark" className="alert alert-danger py-2 small">
          {(actions.detailQuery.error as Error)?.message || "Игра не найдена"}
        </div>
      </SubScreen>
    );
  }

  const { game } = actions.detailQuery.data;
  const isMainFull = confirmedList.length >= game.player_limit;
  const wildcardSlots = Number(game.wildcard_slots ?? 0) || 0;
  const allowVoluntaryReserve = Boolean(game.allow_voluntary_reserve);
  const paymentPolicyMode = game.payment_policy_mode ?? "none";

  const actionError =
    actions.adminError ||
    (actions.signupMutation.error as Error | null)?.message ||
    (actions.cancelMutation.error as Error | null)?.message ||
    (actions.statusMutation.error as Error | null)?.message ||
    (actions.skipPromotionMutation.error as Error | null)?.message ||
    (actions.paymentMutation.error as Error | null)?.message ||
    (actions.removeEntryMutation.error as Error | null)?.message;

  const blockTitle =
    game.community_name?.trim() ||
    community.title?.trim() ||
    (game.title && game.title.trim()) ||
    "Игра";
  const startLabel = game.start_time ? game.start_time.slice(0, 5) : "--:--";
  const endLabel = game.end_time ? game.end_time.slice(0, 5) : "--:--";
  const timeRange = `${startLabel}–${endLabel}`;

  return (
    <SubScreen title="Запись" onBack={handleBackClick}>
      <div
        data-bs-theme="dark"
        className="text-light"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        <div className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 mb-2">
          <div className="card-body p-3">
            <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
              <div
                className="text-uppercase text-truncate"
                style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
              >
                {blockTitle}
              </div>
              <div className="d-flex gap-1 flex-shrink-0">
                {wildcardSlots > 0 ? (
                  <span className="badge text-bg-warning">WC: {wildcardSlots}</span>
                ) : null}
                {paymentPolicyMode === "prepay_only" ? (
                  <span className="badge text-bg-info">Предоплата</span>
                ) : null}
              </div>
            </div>
            <div className="row g-2 small">
              <div className="col-6">
                <div className="text-body-secondary">Площадка</div>
                <div className="fw-semibold text-truncate">
                  {game.venue_name}
                </div>
              </div>
              <div className="col-6">
                <div className="text-body-secondary">Стоимость</div>
                <div className="fw-semibold">{game.entry_fee}</div>
              </div>
              <div className="col-6">
                <div className="text-body-secondary">Дата</div>
                <div className="fw-semibold">{game.game_date}</div>
              </div>
              <div className="col-6">
                <div className="text-body-secondary">Время</div>
                <div className="fw-semibold">{timeRange}</div>
              </div>
              <div className="col-6">
                <div className="text-body-secondary">Организатор</div>
                <div className="fw-semibold text-truncate">
                  {game.organizer_name || "—"}
                </div>
              </div>
              <div className="col-6">
                <div className="text-body-secondary">Реквизиты</div>
                <div className="fw-semibold text-break">
                  {game.payment_details || "—"}
                </div>
              </div>
            </div>
          </div>
        </div>

        {actions.paymentNotice && (
          <div className="alert alert-success py-1 px-2 small mb-2">
            {actions.paymentNotice}
          </div>
        )}

        {actionError && (
          <div
            className="alert alert-danger py-1 px-2 small mb-2"
            role="alert"
          >
            {actionError}
          </div>
        )}

        <div className="d-grid gap-2 mb-3">
          {!userSignup ? (
            canSignupToGame && (
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn flex-grow-1 py-2 text-uppercase"
                  style={PRIMARY_BTN_STYLE}
                  disabled={actions.signupMutation.isPending}
                  onClick={() => actions.signupMutation.mutate(undefined)}
                >
                  {actions.signupMutation.isPending
                    ? "Записываем..."
                    : isMainFull
                      ? "Записаться в резерв"
                      : "Записаться"}
                </button>
                {allowVoluntaryReserve && !isMainFull ? (
                  <button
                    type="button"
                    className="btn btn-outline-secondary text-light py-2 px-3 small"
                    disabled={actions.signupMutation.isPending}
                    onClick={() =>
                      actions.signupMutation.mutate({ voluntaryReserve: true })
                    }
                  >
                    В резерв
                  </button>
                ) : null}
              </div>
            )
          ) : !confirmCancel ? (
            !isGameClosed && (
              <button
                type="button"
                className="btn w-100 py-2 text-uppercase"
                style={PRIMARY_BTN_STYLE}
                disabled={actions.cancelMutation.isPending}
                onClick={() => setConfirmCancel(true)}
              >
                Отменить мою запись
              </button>
            )
          ) : (
            <div className="card bg-body-tertiary text-light border-danger rounded-3">
              <div className="card-body p-2">
                <div className="small fw-semibold mb-2">
                  Подтвердить отмену записи? Привязанные +1 не отменятся; первый
                  из резерва перейдёт в основной список.
                </div>
                <div className="d-flex gap-2">
                  <button
                    type="button"
                    className="btn btn-danger btn-sm flex-fill text-uppercase"
                    style={RUSSO_ONE_STYLE}
                    disabled={actions.cancelMutation.isPending}
                    onClick={() => actions.cancelMutation.mutate()}
                  >
                    {actions.cancelMutation.isPending
                      ? "Удаляем..."
                      : "Да, отменить"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm flex-fill text-uppercase"
                    style={RUSSO_ONE_STYLE}
                    disabled={actions.cancelMutation.isPending}
                    onClick={() => setConfirmCancel(false)}
                  >
                    Оставить
                  </button>
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            className="btn btn-outline-light py-2 text-uppercase small d-flex align-items-center justify-content-center gap-2"
            style={RUSSO_ONE_STYLE}
            disabled={isAnyMutationPending}
            onClick={() => setAddModalOpen(true)}
          >
            <span>Добавить игроков</span>
            {suggestedList.length > 0 && (
              <span className="badge text-bg-warning">
                {suggestedList.length} предл.
              </span>
            )}
          </button>
        </div>

        <SignupParticipantsList
          confirmedList={confirmedList}
          reserveList={reserveList}
          playerLimit={game.player_limit}
          canManage={true}
          busyEntryId={actions.busyEntryId}
          busyPaymentId={actions.busyPaymentId}
          isStatusPending={actions.statusMutation.isPending}
          isPaymentPending={actions.paymentMutation.isPending}
          isRemovePending={actions.removeEntryMutation.isPending}
          onToggleStatus={(p) => void actions.handleAdminToggleStatus(p)}
          onChangePayment={(p, nextStatus) => {
            setManagedParticipant(p);
            void handleModalChangePayment(p, nextStatus);
          }}
          onRemoveParticipant={(p) => {
            setManagedParticipant(p);
          }}
        />

        <AddPlayersModal
          open={addModalOpen}
          playerLimit={game.player_limit}
          suggestedList={suggestedList}
          availablePlayers={availablePlayers}
          busyEntryId={actions.busyEntryId}
          isLoadingPlayers={actions.playersQuery.isLoading}
          isSubmitting={actions.addPlayersMutation.isPending}
          onClose={() => setAddModalOpen(false)}
          onApproveSuggested={(participant, placement) =>
            void handleApproveSuggested(participant, placement)
          }
          onRejectSuggested={(participant) =>
            void actions.handleAdminRemoveParticipant(participant, {
              rejectPlusOne: true,
            })
          }
          onAddFromDb={(playerIds, placement) =>
            void actions.handleAddPlayersManual(playerIds, placement)
          }
        />

        <ParticipantManageModal
          participant={syncedManagedParticipant}
          playerLimit={game.player_limit}
          wildcardSlots={wildcardSlots}
          isBusy={
            syncedManagedParticipant !== null &&
            (actions.busyEntryId === syncedManagedParticipant.id ||
              actions.busyPaymentId === syncedManagedParticipant.id ||
              actions.statusMutation.isPending ||
              actions.skipPromotionMutation.isPending ||
              actions.paymentMutation.isPending ||
              actions.removeEntryMutation.isPending)
          }
          onClose={() => setManagedParticipant(null)}
          onChangePayment={(participant, status, options) =>
            void handleModalChangePayment(participant, status, options)
          }
          onMoveTo={(participant, target) =>
            void handleModalMoveTo(participant, target)
          }
          onShiftOrder={() => {
            // Подключите API перестановки позиции (roster_order), когда бэкенд будет готов
          }}
          onToggleSkipPromotion={(participant, skipNextPromotion) =>
            void actions.handleAdminSetSkipPromotion(
              participant,
              skipNextPromotion
            )
          }
          onRemove={(participant, options) =>
            void handleModalRemove(participant, options)
          }
        />
      </div>
    </SubScreen>
  );
};
