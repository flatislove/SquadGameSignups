import React, { useEffect, useMemo, useState } from "react";
import { isManagerRole } from "../../shared/community-role";
import { SubScreen } from "../../components/SubScreen";
import { useSignupSession } from "../../app/providers";
import {
  getSelectedCommunityId,
  getSessionToken,
} from "../../features/auth/session-store";
import { SignupParticipantsList } from "../signup/SignupParticipantsList";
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
import { SuggestedPlayersCard } from "./SuggestedPlayersCard";
import { AddPlayersFromDbCard } from "./AddPlayersFromDbCard";

export const ManagementSignupDetailsPage: React.FC<
  ManagementSignupDetailsPageProps
> = ({ community, gameId, token, apiBaseUrl, onBack }) => {
  const session = useSignupSession();

  const [confirmCancel, setConfirmCancel] = useState(false);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);
  const [addPlacement, setAddPlacement] = useState<AdminPlacementMode>("auto");
  const [playerSearch, setPlayerSearch] = useState("");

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
    onAfterAddSuccess: (addedIds) => {
      setSelectedPlayerIds((prev) =>
        prev.filter((id) => !addedIds.includes(id))
      );
      setPlayerSearch("");
    },
  });

  useEffect(() => {
    setConfirmCancel(false);
    setSelectedPlayerIds([]);
    setAddPlacement("auto");
    setPlayerSearch("");
    actions.clearNotices();
  }, [gameId]);

  const allSignups = actions.detailQuery.data?.signups ?? [];
  const communityPlayers = actions.playersQuery.data ?? [];
  const currentTgUserId = actions.detailQuery.data?.current_tg_user_id ?? null;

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
        .filter((s) => s.signup_status === "confirmed")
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
    const q = playerSearch.trim().toLowerCase();
    return communityPlayers.filter((player) => {
      if (signedUpPlayerIds.has(player.id)) return false;
      if (!q) return true;
      const nameMatch = player.name.toLowerCase().includes(q);
      const userMatch = player.username
        ? player.username.toLowerCase().includes(q)
        : false;
      return nameMatch || userMatch;
    });
  }, [communityPlayers, allSignups, playerSearch]);

  const rawGameStatus = String(
    (actions.detailQuery.data?.game as { status?: string } | undefined)
      ?.status ?? ""
  )
    .trim()
    .toLowerCase();
  const isGameStarted = STARTED_GAME_STATUSES.has(rawGameStatus);
  const isGameClosed = CLOSED_GAME_STATUSES.has(rawGameStatus);
  const canSignupToGame = !isGameStarted && !isGameClosed;

  const togglePlayerSelection = (playerId: string) => {
    setSelectedPlayerIds((prev) =>
      prev.includes(playerId)
        ? prev.filter((id) => id !== playerId)
        : [...prev, playerId]
    );
  };

  const handleBackClick = () => {
    setConfirmCancel(false);
    setSelectedPlayerIds([]);
    setAddPlacement("auto");
    setPlayerSearch("");
    actions.clearNotices();
    onBack();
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
  const actionError =
    actions.adminError ||
    (actions.signupMutation.error as Error | null)?.message ||
    (actions.cancelMutation.error as Error | null)?.message ||
    (actions.statusMutation.error as Error | null)?.message ||
    (actions.paymentMutation.error as Error | null)?.message ||
    (actions.removeEntryMutation.error as Error | null)?.message;

  const blockTitle =
    game.community_name?.trim() ||
    community.title?.trim() ||
    (game.title && game.title.trim()) ||
    "Игра";
  const timeRange = `${game.start_time.slice(0, 5)}–${game.end_time.slice(0, 5)}`;

  return (
    <SubScreen title="Запись" onBack={handleBackClick}>
      <div
        data-bs-theme="dark"
        className="text-light"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        <div className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 mb-2">
          <div className="card-body p-3">
            <div
              className="text-uppercase mb-2"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              {blockTitle}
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
          <div className="alert alert-danger py-1 px-2 small mb-2">
            {actionError}
          </div>
        )}

        <div className="mb-3">
          {!userSignup ? (
            canSignupToGame && (
              <button
                type="button"
                className="btn w-100 py-2 text-uppercase"
                style={PRIMARY_BTN_STYLE}
                disabled={actions.signupMutation.isPending}
                onClick={() => actions.signupMutation.mutate()}
              >
                {actions.signupMutation.isPending
                  ? "Записываем..."
                  : isMainFull
                    ? "Записаться в резерв"
                    : "Записаться"}
              </button>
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
                  Подтвердить отмену записи? Первый из резерва перейдёт в
                  основной список.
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
        </div>

        <SuggestedPlayersCard
          suggestedList={suggestedList}
          busyEntryId={actions.busyEntryId}
          isStatusPending={actions.statusMutation.isPending}
          isRemovePending={actions.removeEntryMutation.isPending}
          onSetStatus={(participant, nextStatus) =>
            void actions.handleAdminSetStatus(participant, nextStatus)
          }
          onRemove={(participant) =>
            void actions.handleAdminRemoveParticipant(participant)
          }
        />

        <AddPlayersFromDbCard
          availablePlayers={availablePlayers}
          selectedPlayerIds={selectedPlayerIds}
          addPlacement={addPlacement}
          playerSearch={playerSearch}
          isLoading={actions.playersQuery.isLoading}
          isSubmitting={actions.addPlayersMutation.isPending}
          onPlacementChange={setAddPlacement}
          onSearchChange={setPlayerSearch}
          onTogglePlayer={togglePlayerSelection}
          onClearSelection={() => setSelectedPlayerIds([])}
          onSubmit={() =>
            void actions.handleAddPlayersManual(selectedPlayerIds, addPlacement)
          }
        />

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
          onChangePayment={(p, nextStatus) =>
            void actions.handleAdminChangePayment(p, nextStatus)
          }
          onRemoveParticipant={(p) =>
            void actions.handleAdminRemoveParticipant(p)
          }
        />
      </div>
    </SubScreen>
  );
};
