import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getSelectedCommunityId } from "../../features/auth/session-store";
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

interface SignupGameDetailsProps {
  apiBaseUrl?: string;
  communityId?: string | null;
  gameId: string;
  token?: string;
  isAdmin?: boolean;
  onBack: () => void;
}

export const SignupGameDetails: React.FC<SignupGameDetailsProps> = ({
  apiBaseUrl,
  communityId,
  gameId,
  token,
  isAdmin = false,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);
  const [playerSearch, setPlayerSearch] = useState("");
  const [adminError, setAdminError] = useState<string | null>(null);
  const [busyEntryId, setBusyEntryId] = useState<string | null>(null);
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);

  const effectiveCommunityId =
    (communityId !== undefined ? communityId : getSelectedCommunityId())?.trim() || "all";

  const detailQuery = useQuery({
    queryKey: ["signup-game-details", gameId],
    queryFn: () => getSignupGameDetails(gameId, apiBaseUrl, token),
  });

  const role = detailQuery.data?.current_player_role;
  const canManage = isAdmin || role === "creator" || role === "administrator";

  const playersQuery = useQuery({
    queryKey: ["community-players", effectiveCommunityId],
    queryFn: () => getCommunityPlayers(effectiveCommunityId, apiBaseUrl, token),
    enabled: canManage && Boolean(effectiveCommunityId) && effectiveCommunityId !== "all",
  });

  const refreshState = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["signup-game-details", gameId] }),
      queryClient.invalidateQueries({ queryKey: ["signup-group-games", effectiveCommunityId] }),
    ]);
  };

  const signupMutation = useMutation({
    mutationFn: () => postGameSignup(gameId, apiBaseUrl, token),
    onSuccess: async () => {
      setConfirmCancel(false);
      await refreshState();
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => deleteGameSignup(gameId, apiBaseUrl, token),
    onSuccess: async () => {
      setConfirmCancel(false);
      await refreshState();
    },
  });

  const addPlayersMutation = useMutation({
    mutationFn: async (playerIds: string[]) => {
      for (const playerId of playerIds) {
        await postAdminAddSignupEntry(gameId, playerId, apiBaseUrl, token);
      }
    },
    onSuccess: async () => {
      setAdminError(null);
      setSelectedPlayerIds([]);
      setPlayerSearch("");
      await refreshState();
    },
    onError: (err) => {
      setAdminError((err as Error)?.message || "Ошибка добавления игроков");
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
      await patchSignupStatus(gameId, signupId, signupStatus, apiBaseUrl, token);
    },
    onSuccess: async () => {
      setAdminError(null);
      await refreshState();
    },
    onError: (err) => {
      setAdminError((err as Error)?.message || "Ошибка изменения статуса записи");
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
      await patchPaymentStatus(gameId, signupId, paymentStatus, apiBaseUrl, token);
    },
    onSuccess: async () => {
      setAdminError(null);
      await refreshState();
    },
    onError: (err) => {
      setAdminError((err as Error)?.message || "Ошибка изменения статуса оплаты");
    },
  });

  const removeEntryMutation = useMutation({
    mutationFn: (signupId: string) => deleteAdminSignupEntry(gameId, signupId, apiBaseUrl, token),
    onSuccess: async () => {
      setAdminError(null);
      await refreshState();
    },
    onError: (err) => {
      setAdminError((err as Error)?.message || "Ошибка удаления игрока");
    },
  });

  const allSignups = detailQuery.data?.signups ?? [];
  const communityPlayers = playersQuery.data ?? [];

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
  const isUserSignedUp = allSignups.some(
    (item) => item.tg_user_id === current_tg_user_id && item.signup_status !== "cancelled"
  );
  const userSignupStatus = allSignups.find((item) => item.tg_user_id === current_tg_user_id)
    ?.signup_status ?? null;

  const availablePlayers = useMemo(() => {
    const signedUpPlayerIds = new Set(allSignups.map((entry) => String(entry.player_id)));
    const q = playerSearch.trim().toLowerCase();
    return communityPlayers.filter((player) => {
      if (signedUpPlayerIds.has(player.id)) return false;
      if (!q) return true;
      const nameMatch = player.name.toLowerCase().includes(q);
      const userMatch = player.username ? player.username.toLowerCase().includes(q) : false;
      return nameMatch || userMatch;
    });
  }, [communityPlayers, allSignups, playerSearch]);

  const togglePlayerSelection = (playerId: string) => {
    setSelectedPlayerIds((prev) =>
      prev.includes(playerId) ? prev.filter((id) => id !== playerId) : [...prev, playerId]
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

  const handleAdminRemoveParticipant = async (participant: SignupParticipant) => {
    if (!canManage) return;
    setAdminError(null);
    setBusyEntryId(participant.id);
    try {
      await removeEntryMutation.mutateAsync(participant.id);
    } finally {
      setBusyEntryId(null);
    }
  };

  if (detailQuery.isLoading) {
    return (
      <div className="container py-2" style={{ fontVariantNumeric: "tabular-nums" }}>
        <button type="button" className="btn btn-sm btn-outline-secondary mb-2" onClick={onBack}>
          ← К списку игр
        </button>
        <div className="text-body-secondary py-3 small">Загрузка страницы записи...</div>
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="container py-2" style={{ fontVariantNumeric: "tabular-nums" }}>
        <button type="button" className="btn btn-sm btn-outline-secondary mb-2" onClick={onBack}>
          ← К списку игр
        </button>
        <div className="alert alert-danger py-2 small">
          {(detailQuery.error as Error)?.message || "Игра не найдена"}
        </div>
      </div>
    );
  }

  const { game, current_tg_user_id } = detailQuery.data;
  const actionError =
    adminError ||
    (signupMutation.error as Error | null)?.message ||
    (cancelMutation.error as Error | null)?.message ||
    (statusMutation.error as Error | null)?.message ||
    (paymentMutation.error as Error | null)?.message;

  const formatPaymentLabel = (status: PaymentStatus): string => {
    switch (status) {
      case "approved":
        return "Оплачено";
      case "pending":
        return "В обработке";
      case "rejected":
        return "Отклонено";
      case "unpaid":
      default:
        return "Не оплачено";
    }
  };

  const paymentBadgeVariant = (status: PaymentStatus): string => {
    switch (status) {
      case "approved":
        return "text-bg-success";
      case "pending":
        return "text-bg-warning text-dark";
      case "rejected":
        return "text-bg-danger";
      case "unpaid":
      default:
        return "text-bg-secondary";
    }
  };

  const renderParticipantRow = (
    participant: SignupParticipant,
    index: number,
    inReserve: boolean
  ) => {
    const rowClasses = participant.is_paid
      ? "bg-warning text-dark border border-warning fw-semibold"
      : "bg-body-secondary border border-secondary-subtle text-body";
    const isRowBusy = busyEntryId === participant.id;
    const isPaymentBusy = busyPaymentId === participant.id;

    return (
      <div
        key={participant.id}
        className={`d-flex align-items-center justify-content-between gap-2 px-2 py-1 rounded-2 ${rowClasses}`}
      >
        <div className="d-flex align-items-center gap-2 text-truncate small">
          <span className="fw-bold">{index + 1}.</span>
          <span className="text-truncate">{participant.player_name}</span>
          {inReserve && <span className="badge text-bg-secondary">Резерв</span>}
        </div>

        <div className="d-flex align-items-center gap-1 flex-shrink-0">
          {canManage ? (
            <>
              <button
                type="button"
                className={`btn btn-sm ${participant.signup_status === "confirmed" ? "btn-outline-success" : "btn-outline-primary"} border py-0 px-2`}
                title={
                  participant.signup_status === "confirmed"
                    ? "Переместить в резерв"
                    : "Переместить в основу"
                }
                aria-label={
                  participant.signup_status === "confirmed"
                    ? "Переместить в резерв"
                    : "Переместить в основу"
                }
                disabled={isRowBusy || statusMutation.isPending}
                onClick={() => handleAdminToggleStatus(participant)}
              >
                {participant.signup_status === "confirmed" ? "📋" : "⭐"}
              </button>

              <div className="dropdown d-inline-block">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary dropdown-toggle split-border-right py-0"
                  aria-label={formatPaymentLabel(participant.payment_status)}
                  disabled={isPaymentBusy || paymentMutation.isPending}
                >
                  <span className={`badge ${paymentBadgeVariant(participant.payment_status)}`}>
                    {formatPaymentLabel(participant.payment_status)}
                  </span>
                </button>
                <ul className="dropdown-menu dropdown-menu-end p-2">
                  {["unpaid", "pending", "approved", "rejected"].map((status) => (
                    <li key={status}>
                      <button
                        type="button"
                        className="dropdown-item py-1"
                        disabled={status === participant.payment_status || isPaymentBusy}
                        onClick={() =>
                          handleAdminChangePayment(participant, status as PaymentStatus)
                        }
                      >
                        {formatPaymentLabel(status as PaymentStatus)}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                className="btn btn-sm btn-outline-danger py-0 px-2"
                title="Удалить игрока из списка"
                aria-label="Удалить игрока из списка"
                disabled={isRowBusy || removeEntryMutation.isPending}
                onClick={() => handleAdminRemoveParticipant(participant)}
              >
                ×
              </button>
            </>
          ) : (
            <span className={`badge ${paymentBadgeVariant(participant.payment_status)}`}>
              {formatPaymentLabel(participant.payment_status)}
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="container py-2" style={{ fontVariantNumeric: "tabular-nums" }}>
      <div className="d-flex align-items-center justify-content-between mb-2">
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary py-1"
          onClick={() => {
            setConfirmCancel(false);
            onBack();
          }}
        >
          ← К списку игр
        </button>
        <span className="small text-body-secondary fw-semibold">Запись</span>
      </div>

      {/* Верхний блок: компактная информация об игре */}
      <div className="card bg-body-tertiary border mb-2">
        <div className="card-body p-3">
          <div className="fw-bold mb-2">{game.title || "Игра"}</div>
          <div className="row g-2 small">
            <div className="col-6">
              <div className="text-body-secondary">Группа</div>
              <div className="fw-semibold text-truncate">{game.community_name}</div>
            </div>
            <div className="col-6">
              <div className="text-body-secondary">Площадка</div>
              <div className="fw-semibold text-truncate">{game.venue_name}</div>
            </div>
            <div className="col-6">
              <div className="text-body-secondary">Дата и время</div>
              <div className="fw-semibold">
                {game.game_date} · {game.start_time.slice(0, 5)}–{game.end_time.slice(0, 5)}
              </div>
            </div>
            <div className="col-6">
              <div className="text-body-secondary">Стоимость и слоты</div>
              <div className="fw-semibold">
                {game.entry_fee} · {game.player_limit} мест
              </div>
            </div>
            <div className="col-6">
              <div className="text-body-secondary">Организатор</div>
              <div className="fw-semibold text-truncate">{game.organizer_name || "—"}</div>
            </div>
            <div className="col-6">
              <div className="text-body-secondary">Реквизиты</div>
              <div className="fw-semibold text-break">{game.payment_details || "—"}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Статус текущего пользователя (пользовательский режим) */}
      {!canManage && userSignupStatus && (
        <div className="small text-body-secondary mb-1">
          Ваш статус:{" "}
          <span className={`badge ${userSignupStatus === "confirmed" ? "text-bg-success" : userSignupStatus === "reserve" ? "text-bg-info text-dark" : "text-bg-secondary"}`}>
            {userSignupStatus === "confirmed" ? "В основе" : userSignupStatus === "reserve" ? "В резерве" : userSignupStatus}
          </span>
        </div>
      )}

      {/* Кнопка Записаться / Отменить запись с подтверждением */}
      <div className="mb-3">
        {actionError && <div className="alert alert-danger py-1 px-2 small mb-2">{actionError}</div>}

        {!isUserSignedUp ? (
          <button
            type="button"
            className="btn btn-primary btn-sm w-100 py-2 fw-semibold"
            disabled={signupMutation.isPending}
            onClick={() => signupMutation.mutate()}
          >
            {signupMutation.isPending ? "Записываем..." : "Записаться"}
          </button>
        ) : !confirmCancel ? (
          <button
            type="button"
            className="btn btn-outline-danger btn-sm w-100 py-2 fw-semibold"
            onClick={() => setConfirmCancel(true)}
          >
            Отменить запись
          </button>
        ) : (
          <div className="card bg-body-tertiary border-danger">
            <div className="card-body p-2">
              <div className="small fw-semibold mb-2">
                Подтвердить отмену записи? Запись будет удалена из базы, а первый из резерва перейдёт в основной список.
              </div>
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn btn-danger btn-sm flex-fill fw-semibold"
                  disabled={cancelMutation.isPending}
                  onClick={() => cancelMutation.mutate()}
                >
                  {cancelMutation.isPending ? "Удаляем..." : "Да, отменить"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm flex-fill"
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

      {/* Блок ручного добавления нескольких игроков из базы — только для админа */}
      {canManage && (
        <div className="card bg-body-tertiary border mb-3">
          <div className="card-body p-3">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <div className="fw-bold small">Добавить игроков из базы</div>
              {selectedPlayerIds.length > 0 && (
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 small text-decoration-none"
                  disabled={addPlayersMutation.isPending}
                  onClick={() => setSelectedPlayerIds([])}
                >
                  Сбросить ({selectedPlayerIds.length})
                </button>
              )}
            </div>

            <input
              type="search"
              className="form-control form-control-sm mb-2"
              placeholder="Поиск по имени или @username..."
              aria-label="Поиск игроков из базы"
              value={playerSearch}
              disabled={playersQuery.isLoading || addPlayersMutation.isPending}
              onChange={(e) => setPlayerSearch(e.target.value)}
            />

            <div
              className="border rounded-2 bg-body p-2 mb-2 d-flex flex-column gap-1"
              style={{ maxHeight: "180px", overflowY: "auto" }}
            >
              {playersQuery.isLoading ? (
                <div className="small text-body-secondary">Загрузка игроков...</div>
              ) : availablePlayers.length === 0 ? (
                <div className="small text-body-secondary">Нет доступных игроков</div>
              ) : (
                availablePlayers.map((player) => {
                  const checked = selectedPlayerIds.includes(player.id);
                  return (
                    <label
                      key={player.id}
                      className="form-check small d-flex align-items-center gap-2 mb-0 py-1 px-1 rounded-1"
                      style={{ cursor: "pointer" }}
                    >
                      <input
                        type="checkbox"
                        className="form-check-input mt-0"
                        checked={checked}
                        disabled={addPlayersMutation.isPending}
                        onChange={() => togglePlayerSelection(player.id)}
                      />
                      <span className="text-truncate">
                        {player.name}
                        {player.username ? ` (${player.username})` : ""}
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            <button
              type="button"
              className="btn btn-sm btn-primary w-100 fw-semibold"
              disabled={selectedPlayerIds.length === 0 || addPlayersMutation.isPending}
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
      )}

      {/* Второй блок: список записанных и резерв */}
      <div className="card bg-body-tertiary border">
        <div className="card-body p-3">
          <div className="d-flex justify-content-between align-items-center mb-2">
            <div className="fw-bold small">
              Записаны ({confirmedList.length}/{game.player_limit})
            </div>
          </div>

          {confirmedList.length === 0 ? (
            <div className="small text-body-secondary py-1">Пока никто не записан.</div>
          ) : (
            <div className="d-flex flex-column gap-1">
              {confirmedList.map((participant, idx) => renderParticipantRow(participant, idx, false))}
            </div>
          )}

          <div className="mt-3 pt-2 border-top">
            <div className="fw-bold small mb-2">Резерв ({reserveList.length})</div>
            {reserveList.length === 0 ? (
              <div className="small text-body-secondary">Резерв пуст.</div>
            ) : (
              <div className="d-flex flex-column gap-1">
                {reserveList.map((participant, idx) =>
                  renderParticipantRow(participant, confirmedList.length + idx, true)
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};