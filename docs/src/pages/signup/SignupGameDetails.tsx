import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getSelectedCommunityId } from "../../features/auth/session-store";
import {
  deleteGameSignup,
  getSignupGameDetails,
  postGameSignup,
  postMarkSignupPaid,
  type SignupParticipant,
} from "../../features/signups/signups.api";

interface SignupGameDetailsProps {
  apiBaseUrl?: string;
  communityId?: string | null;
  gameId: string;
  token?: string;
  onBack: () => void;
}

export const SignupGameDetails: React.FC<SignupGameDetailsProps> = ({
  apiBaseUrl,
  communityId,
  gameId,
  token,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const effectiveCommunityId =
    (communityId !== undefined ? communityId : getSelectedCommunityId())?.trim() || "all";

  const detailQuery = useQuery({
    queryKey: ["signup-game-details", gameId],
    queryFn: () => getSignupGameDetails(gameId, apiBaseUrl, token),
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

  const payMutation = useMutation({
    mutationFn: (signupId: string) => postMarkSignupPaid(gameId, signupId, apiBaseUrl, token),
    onSuccess: async () => {
      await refreshState();
    },
  });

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

  const { game, signups, current_tg_user_id } = detailQuery.data;
  const mainList = signups.slice(0, game.player_limit);
  const reserveList = signups.slice(game.player_limit);
  const isUserSignedUp = signups.some((item) => item.tg_user_id === current_tg_user_id);
  const actionError =
    (signupMutation.error as Error | null)?.message ||
    (cancelMutation.error as Error | null)?.message ||
    (payMutation.error as Error | null)?.message;

  const renderParticipantRow = (
    participant: SignupParticipant,
    index: number,
    inReserve: boolean
  ) => {
    const rowClasses = participant.is_paid
      ? "bg-warning text-dark border border-warning fw-semibold"
      : "bg-body-secondary border border-secondary-subtle text-body";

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

        <button
          type="button"
          className="btn btn-sm btn-light border py-0 px-2 flex-shrink-0"
          title={participant.is_paid ? "Оплачено" : "Нажмите, чтобы отметить оплату"}
          aria-label={participant.is_paid ? "Оплачено" : "Отметить оплату"}
          disabled={participant.is_paid || payMutation.isPending}
          onClick={() => payMutation.mutate(participant.id)}
        >
          {participant.is_paid ? "💳" : "🪙"}
        </button>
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

      {/* Второй блок: список записанных и резерв */}
      <div className="card bg-body-tertiary border">
        <div className="card-body p-3">
          <div className="d-flex justify-content-between align-items-center mb-2">
            <div className="fw-bold small">
              Записаны ({mainList.length}/{game.player_limit})
            </div>
          </div>

          {mainList.length === 0 ? (
            <div className="small text-body-secondary py-1">Пока никто не записан.</div>
          ) : (
            <div className="d-flex flex-column gap-1">
              {mainList.map((participant, idx) => renderParticipantRow(participant, idx, false))}
            </div>
          )}

          <div className="mt-3 pt-2 border-top">
            <div className="fw-bold small mb-2">Резерв ({reserveList.length})</div>
            {reserveList.length === 0 ? (
              <div className="small text-body-secondary">Резерв пуст.</div>
            ) : (
              <div className="d-flex flex-column gap-1">
                {reserveList.map((participant, idx) =>
                  renderParticipantRow(participant, game.player_limit + idx, true)
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};