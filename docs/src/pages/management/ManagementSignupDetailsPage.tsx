import React, { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { UserCommunity } from "../../features/communities/communities.api";
import { isManagerRole } from "../../shared/community-role";
import { SubScreen } from "../../components/SubScreen";
import { useSignupSession } from "../../app/providers";
import {
  getSelectedCommunityId,
  getSessionToken,
} from "../../features/auth/session-store";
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
import { SignupParticipantsList } from "../signup/SignupParticipantsList";
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";

interface ManagementSignupDetailsPageProps {
  community: UserCommunity;
  gameId: string;
  token?: string;
  apiBaseUrl?: string;
  onBack: () => void;
}

const STARTED_GAME_STATUSES = new Set(["live", "started", "in_progress"]);
const CLOSED_GAME_STATUSES = new Set([
  "closed",
  "cancelled",
  "canceled",
  "finished",
]);

export const ManagementSignupDetailsPage: React.FC<
  ManagementSignupDetailsPageProps
> = ({ community, gameId, token, apiBaseUrl, onBack }) => {
  const queryClient = useQueryClient();
  const session = useSignupSession();

  const [confirmCancel, setConfirmCancel] = useState(false);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);
  const [playerSearch, setPlayerSearch] = useState("");
  const [adminError, setAdminError] = useState<string | null>(null);
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null);
  const [busyEntryId, setBusyEntryId] = useState<string | null>(null);
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setConfirmCancel(false);
    setSelectedPlayerIds([]);
    setPlayerSearch("");
    setAdminError(null);
    setPaymentNotice(null);
  }, [gameId]);

  const effectiveApiBaseUrl =
    (apiBaseUrl ?? session.apiBaseUrl ?? "").trim().replace(/\/+$/, "") ||
    undefined;
  const effectiveToken = (token && token.trim()) || getSessionToken() || undefined;
  const effectiveInitData = session.initDataRaw || undefined;
  const effectiveCommunityId =
    String(community.id || getSelectedCommunityId() || "").trim() || "all";
  const canManage = isManagerRole(community.role);

  const detailQuery = useQuery({
    queryKey: ["signup-game-details", gameId, effectiveToken ?? ""],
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
      setConfirmCancel(false);
      await refreshState();
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () =>
      deleteGameSignup(gameId, effectiveApiBaseUrl, effectiveToken),
    onSuccess: async () => {
      setConfirmCancel(false);
      await refreshState();
    },
  });

  const addPlayersMutation = useMutation({
    mutationFn: async (playerIds: string[]) => {
      const addedIds: string[] = [];
      for (const playerId of playerIds) {
        try {
          await postAdminAddSignupEntry(
            gameId,
            playerId,
            effectiveApiBaseUrl,
            effectiveToken
          );
          addedIds.push(playerId);
        } catch (err) {
          setSelectedPlayerIds((prev) =>
            prev.filter((id) => !addedIds.includes(id))
          );
          if (addedIds.length > 0) {
            await refreshState();
          }
          throw err;
        }
      }
      return addedIds;
    },
    onSuccess: async (addedIds) => {
      setAdminError(null);
      setSelectedPlayerIds((prev) =>
        prev.filter((id) => !addedIds.includes(id))
      );
      setPlayerSearch("");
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

  const allSignups = detailQuery.data?.signups ?? [];
  const communityPlayers = playersQuery.data ?? [];
  const currentTgUserId = detailQuery.data?.current_tg_user_id ?? null;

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
      allSignups.map((entry) => String(entry.player_id))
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
    (detailQuery.data?.game as { status?: string } | undefined)?.status ?? ""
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

  const handleAddPlayersManual = async () => {
    if (selectedPlayerIds.length === 0 || !canManage) return;
    setAdminError(null);
    await addPlayersMutation.mutateAsync(selectedPlayerIds);
  };

  const handleAdminToggleStatus = async (participant: SignupParticipant) => {
    if (!canManage) return;
    setAdminError(null);
    setBusyEntryId(participant.id);
    try {
      await statusMutation.mutateAsync({
        signupId: participant.id,
        signupStatus:
          participant.signup_status === "confirmed" ? "reserve" : "confirmed",
      });
    } finally {
      setBusyEntryId(null);
    }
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
    } finally {
      setBusyPaymentId(null);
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
    } finally {
      setBusyEntryId(null);
    }
  };

  const handleBackClick = () => {
    setConfirmCancel(false);
    setSelectedPlayerIds([]);
    setPlayerSearch("");
    setPaymentNotice(null);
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

  if (detailQuery.isLoading) {
    return (
      <SubScreen title="Запись" onBack={handleBackClick}>
        <div data-bs-theme="dark" className="text-body-secondary py-3 small">
          Загрузка записи на игру...
        </div>
      </SubScreen>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <SubScreen title="Запись" onBack={handleBackClick}>
        <div data-bs-theme="dark" className="alert alert-danger py-2 small">
          {(detailQuery.error as Error)?.message || "Игра не найдена"}
        </div>
      </SubScreen>
    );
  }

  const { game } = detailQuery.data;
  const isMainFull = confirmedList.length >= game.player_limit;
  const actionError =
    adminError ||
    (signupMutation.error as Error | null)?.message ||
    (cancelMutation.error as Error | null)?.message ||
    (statusMutation.error as Error | null)?.message ||
    (paymentMutation.error as Error | null)?.message ||
    (removeEntryMutation.error as Error | null)?.message;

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

        {paymentNotice && (
          <div className="alert alert-success py-1 px-2 small mb-2">
            {paymentNotice}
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
                disabled={signupMutation.isPending}
                onClick={() => signupMutation.mutate()}
              >
                {signupMutation.isPending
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
                disabled={cancelMutation.isPending}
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
                    disabled={cancelMutation.isPending}
                    onClick={() => cancelMutation.mutate()}
                  >
                    {cancelMutation.isPending ? "Удаляем..." : "Да, отменить"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm flex-fill text-uppercase"
                    style={RUSSO_ONE_STYLE}
                    disabled={cancelMutation.isPending}
                    onClick={() => setConfirmCancel(false)}
                  >
                    Оставить
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 mb-3">
          <div className="card-body p-3">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <div
                className="small text-uppercase"
                style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
              >
                Добавить игроков из базы
              </div>
              {selectedPlayerIds.length > 0 && (
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 small text-decoration-none"
                  style={{ color: ACCENT_COLOR }}
                  disabled={addPlayersMutation.isPending}
                  onClick={() => setSelectedPlayerIds([])}
                >
                  Сбросить ({selectedPlayerIds.length})
                </button>
              )}
            </div>

            <input
              type="search"
              className="form-control form-control-sm bg-dark text-light border-secondary-subtle mb-2"
              placeholder="Поиск по имени или @username..."
              aria-label="Поиск игроков из базы"
              value={playerSearch}
              disabled={playersQuery.isLoading || addPlayersMutation.isPending}
              onChange={(e) => setPlayerSearch(e.target.value)}
            />

            <div
              className="border border-secondary-subtle rounded-2 bg-dark p-2 mb-2 d-flex flex-column gap-1"
              style={{ maxHeight: "200px", overflowY: "auto" }}
            >
              {playersQuery.isLoading ? (
                <div className="small text-body-secondary">
                  Загрузка игроков...
                </div>
              ) : availablePlayers.length === 0 ? (
                <div className="small text-body-secondary">
                  Нет доступных игроков
                </div>
              ) : (
                availablePlayers.map((player) => {
                  const checked = selectedPlayerIds.includes(player.id);
                  const cleanUsername = player.username
                    ? `@${player.username.replace(/^@/, "")}`
                    : "";
                  return (
                    <div
                      key={player.id}
                      className="form-check form-switch d-flex align-items-center justify-content-between gap-2 m-0 py-1 px-2 rounded-1"
                    >
                      <label
                        htmlFor={`add-player-switch-${player.id}`}
                        className="form-check-label small text-truncate m-0 flex-grow-1"
                        style={{ cursor: "pointer" }}
                      >
                        {player.name}
                        {cleanUsername ? ` · ${cleanUsername}` : ""}
                      </label>
                      <input
                        id={`add-player-switch-${player.id}`}
                        type="checkbox"
                        role="switch"
                        aria-checked={checked}
                        className="form-check-input m-0 flex-shrink-0"
                        style={
                          checked
                            ? {
                                backgroundColor: ACCENT_COLOR,
                                borderColor: ACCENT_COLOR,
                              }
                            : undefined
                        }
                        checked={checked}
                        disabled={addPlayersMutation.isPending}
                        onChange={() => togglePlayerSelection(player.id)}
                      />
                    </div>
                  );
                })
              )}
            </div>

            <button
              type="button"
              className="btn btn-sm w-100 py-2 text-uppercase"
              style={PRIMARY_BTN_STYLE}
              disabled={
                selectedPlayerIds.length === 0 || addPlayersMutation.isPending
              }
              onClick={handleAddPlayersManual}
            >
              {addPlayersMutation.isPending
                ? "Добавляем..."
                : selectedPlayerIds.length > 0
                  ? `Добавить (${selectedPlayerIds.length})`
                  : "Добавить"}
            </button>
          </div>
        </div>

        <SignupParticipantsList
          confirmedList={confirmedList}
          reserveList={reserveList}
          playerLimit={game.player_limit}
          canManage={true}
          busyEntryId={busyEntryId}
          busyPaymentId={busyPaymentId}
          isStatusPending={statusMutation.isPending}
          isPaymentPending={paymentMutation.isPending}
          isRemovePending={removeEntryMutation.isPending}
          onToggleStatus={handleAdminToggleStatus}
          onChangePayment={handleAdminChangePayment}
          onRemoveParticipant={handleAdminRemoveParticipant}
        />
      </div>
    </SubScreen>
  );
};
