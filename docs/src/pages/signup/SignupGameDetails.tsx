import React, { useEffect, useMemo, useState } from "react";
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
  type PaymentStatus,
  type SignupStatus,
} from "../../features/signups/signups.api";
import { SignupParticipantsList } from "./SignupParticipantsList";
import { SignupReceiptPanel } from "./SignupReceiptPanel";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";

interface SignupGameDetailsProps {
  apiBaseUrl?: string;
  communityId?: string | null;
  gameId: string;
  token?: string;
  onBack: () => void;
}

const STARTED_GAME_STATUSES = new Set(["live", "started", "in_progress"]);
const CLOSED_GAME_STATUSES = new Set(["closed", "cancelled", "canceled", "finished"]);

const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: "Не оплачено",
  pending: "На проверке",
  approved: "Оплачено",
  rejected: "Отклонено",
};

const BackChevronIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <polyline points="15 18 9 12 15 6" />
  </svg>
);

function formatTimeSlice(value?: string | null): string {
  if (!value || typeof value !== "string") return "--:--";
  return value.trim().slice(0, 5) || "--:--";
}

function isWithinThreeHours(gameDate?: string, startTime?: string): boolean {
  if (!gameDate || !startTime) return false;
  const cleanTime = startTime.trim().slice(0, 8);
  const parts = cleanTime.split(":").map((n) => Number(n));
  if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) return false;
  const [hours, minutes, seconds = 0] = parts;
  const candidate = new Date(`${gameDate}T00:00:00`);
  if (Number.isNaN(candidate.getTime())) return false;
  candidate.setHours(hours, minutes, seconds, 0);
  const diffMs = candidate.getTime() - Date.now();
  return diffMs <= 3 * 60 * 60 * 1000;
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

  const [confirmCancel, setConfirmCancel] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestPlayerId, setSuggestPlayerId] = useState("");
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
      queryClient.invalidateQueries({ queryKey: ["signup-group-games", effectiveCommunityId] }),
      queryClient.invalidateQueries({ queryKey: ["signup-group-games", "all"] }),
    ]);
  };

  const signupMutation = useMutation({
    mutationFn: () => postGameSignup(gameId, effectiveApiBaseUrl, effectiveToken),
    onSuccess: async () => {
      setConfirmCancel(false);
      await refreshState();
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => deleteGameSignup(gameId, effectiveApiBaseUrl, effectiveToken),
    onSuccess: async () => {
      setConfirmCancel(false);
      await refreshState();
    },
  });

  const suggestMutation = useMutation({
    mutationFn: async (playerId: string) => {
      const base = (effectiveApiBaseUrl || "").replace(/\/+$/, "");
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (effectiveToken) {
        headers.Authorization = `Bearer ${effectiveToken}`;
      }
      if (effectiveInitData) {
        headers["X-Telegram-Init-Data"] = effectiveInitData;
      }
      const res = await fetch(`${base}/api/signups/${gameId}/suggestions`, {
        method: "POST",
        headers,
        body: JSON.stringify({ player_id: playerId }),
      });
      if (!res.ok) {
        let message = "Не удалось предложить игрока";
        try {
          const err = (await res.json()) as { detail?: string };
          if (err?.detail) message = err.detail;
        } catch {
          // ignore parse error
        }
        throw new Error(message);
      }
    },
    onSuccess: async () => {
      setSuggestError(null);
      setSuggestMessage("Игрок отправлен на одобрение администратору.");
      setSuggestPlayerId("");
      setSuggestOpen(false);
      await refreshState();
    },
    onError: (err: Error) => {
      setSuggestError(err.message || "Не удалось предложить игрока");
    },
  });

  const handlePaymentStatusUpdated = async (
    targetId: string,
    paymentStatus: PaymentStatus,
    meta?: { signupId?: string | null; playerId?: string | null },
  ) => {
    const matchedSignupId = meta?.signupId ?? null;
    const matchedPlayerId = meta?.playerId ?? null;

    queryClient.setQueryData(detailQueryKey, (prev: unknown) => {
      if (!prev || typeof prev !== "object") return prev;
      const typed = prev as {
        signups?: Array<Record<string, unknown>>;
        [key: string]: unknown;
      };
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
            ? { ...item, payment_status: paymentStatus, is_paid: paymentStatus === "approved" }
            : item;
        }),
      };
    });

    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["signup-game-details", gameId] }),
      queryClient.invalidateQueries({ queryKey: ["signup-group-games", effectiveCommunityId] }),
      queryClient.invalidateQueries({ queryKey: ["signup-group-games", "all"] }),
    ]);
  };

  const allSignups = detailQuery.data?.signups ?? [];
  const currentTgUserId = detailQuery.data?.current_tg_user_id ?? getTelegramUserId() ?? null;

  const userSignup = useMemo(
    () =>
      currentTgUserId !== null
        ? allSignups.find(
            (item) =>
              item.tg_user_id === currentTgUserId &&
              item.signup_status !== "cancelled" &&
              item.signup_status !== "suggested"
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
  const suggestedList = useMemo(
    () =>
      [...allSignups]
        .filter((s) => s.signup_status === "suggested")
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    [allSignups]
  );

  const isUserSignedUp = Boolean(userSignup);
  const userSignupStatus: SignupStatus | null = userSignup?.signup_status ?? null;
  const userPaymentStatus = (userSignup?.payment_status ?? "unpaid") as PaymentStatus;
  const isUserInReserve = userSignupStatus === "reserve";

  const rawGameStatus = String(
    (detailQuery.data?.game as { status?: string } | undefined)?.status ?? ""
  )
    .trim()
    .toLowerCase();
  const isGameStarted = STARTED_GAME_STATUSES.has(rawGameStatus);
  const isGameClosed = CLOSED_GAME_STATUSES.has(rawGameStatus);
  const canSignupToGame = !isGameStarted && !isGameClosed;

  if (detailQuery.isLoading) {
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
        <div className="text-body-secondary py-3 small">Загрузка страницы записи...</div>
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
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
        <div className="alert alert-danger py-2 small">
          {(detailQuery.error as Error)?.message || "Игра не найдена"}
        </div>
      </div>
    );
  }

  const { game } = detailQuery.data;
  const isMainFull = confirmedList.length >= game.player_limit;
  const lateCancelWarning =
    userSignupStatus === "confirmed" && isWithinThreeHours(game.game_date, game.start_time);

  const actionError =
    (signupMutation.error as Error | null)?.message ||
    (cancelMutation.error as Error | null)?.message;

  const blockTitle =
    game.community_name?.trim() ||
    (game.title && game.title.trim()) ||
    "Игра";

  const timeRange = `${formatTimeSlice(game.start_time)}–${formatTimeSlice(game.end_time)}`;

  return (
    <div
      data-bs-theme="dark"
      className="container py-2 text-light"
      style={{ fontVariantNumeric: "tabular-nums" }}
    >
      <div className="d-flex align-items-center justify-content-between mb-2">
        <button
          type="button"
          className="btn btn-sm text-uppercase d-inline-flex align-items-center gap-1 py-1"
          style={PRIMARY_BTN_STYLE}
          onClick={() => {
            setConfirmCancel(false);
            onBack();
          }}
        >
          <BackChevronIcon />
          <span>К списку игр</span>
        </button>
        <span
          className="small text-uppercase"
          style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
        >
          Запись
        </span>
      </div>

      {/* Верхний блок: компактная информация об игре */}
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
              <div className="fw-semibold text-truncate">{game.venue_name}</div>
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
              <div className="fw-semibold text-truncate">{game.organizer_name || "—"}</div>
            </div>
            <div className="col-6">
              <div className="text-body-secondary">Реквизиты</div>
              <div className="fw-semibold text-break">{game.payment_details || "—"}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Статус текущего пользователя */}
      {userSignupStatus && (
        <div className="d-flex flex-wrap align-items-center gap-2 small text-body-secondary mb-2">
          <span>
            Ваш статус:{" "}
            <span
              className="badge border text-uppercase"
              style={{
                ...RUSSO_ONE_STYLE,
                backgroundColor:
                  userSignupStatus === "confirmed"
                    ? ACCENT_COLOR
                    : userSignupStatus === "reserve"
                      ? "#0dcaf0"
                      : DARK_INK_COLOR,
                borderColor:
                  userSignupStatus === "confirmed" || userSignupStatus === "reserve"
                    ? DARK_INK_COLOR
                    : "#6c757d",
                color:
                  userSignupStatus === "confirmed" || userSignupStatus === "reserve"
                    ? DARK_INK_COLOR
                    : "#adb5bd",
              }}
            >
              {userSignupStatus === "confirmed"
                ? "В основе"
                : userSignupStatus === "reserve"
                  ? "В резерве"
                  : userSignupStatus === "suggested"
                    ? "Предложено"
                    : userSignupStatus}
            </span>
          </span>
          <span>
            Оплата:{" "}
            <span
              className={`badge border text-uppercase ${
                userPaymentStatus === "approved"
                  ? "text-bg-success border-success-subtle"
                  : userPaymentStatus === "rejected"
                    ? "text-bg-danger border-danger-subtle"
                    : userPaymentStatus === "pending"
                      ? "text-bg-warning border-warning-subtle"
                      : "text-bg-secondary border-secondary-subtle"
              }`}
            >
              {PAYMENT_STATUS_LABELS[userPaymentStatus] ?? userPaymentStatus}
            </span>
          </span>
        </div>
      )}

      {/* Кнопка Записаться / Отменить запись + +1 + загрузка чека */}
      <div className="mb-3">
        {actionError && <div className="alert alert-danger py-1 px-2 small mb-2">{actionError}</div>}
        {suggestError && <div className="alert alert-danger py-1 px-2 small mb-2">{suggestError}</div>}
        {suggestMessage && (
          <div className="alert alert-success py-1 px-2 small mb-2">{suggestMessage}</div>
        )}

        {!isUserSignedUp ? (
          canSignupToGame ? (
            <div className="d-flex flex-column gap-2">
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
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm align-self-start"
                onClick={() => setSuggestOpen((v) => !v)}
              >
                +1 предложить игрока
              </button>
            </div>
          ) : (
            <div className="alert alert-secondary py-2 px-3 small mb-0">
              {isGameStarted
                ? "Игра уже стартовала — запись закрыта."
                : "Запись на эту игру недоступна."}
            </div>
          )
        ) : !confirmCancel ? (
          <div className="d-flex flex-column gap-2">
            {!isGameClosed && (
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn flex-fill py-2 text-uppercase"
                  style={PRIMARY_BTN_STYLE}
                  disabled={cancelMutation.isPending}
                  onClick={() => setConfirmCancel(true)}
                >
                  Отменить запись
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary py-2 px-3"
                  onClick={() => setSuggestOpen((v) => !v)}
                >
                  +1
                </button>
              </div>
            )}

            {isUserInReserve ? (
              <div className="alert alert-info py-2 px-3 small mb-0">
                Вы в резерве — загрузка чека откроется после перевода в основной список.
              </div>
            ) : (
              <SignupReceiptPanel
                apiBaseUrl={effectiveApiBaseUrl}
                communityId={effectiveCommunityId}
                gameId={gameId}
                token={effectiveToken}
                initData={effectiveInitData}
                userSignup={userSignup}
                confirmedList={confirmedList}
                reserveList={reserveList}
                onPaymentStatusUpdated={handlePaymentStatusUpdated}
              />
            )}
          </div>
        ) : (
          <div className="card bg-body-tertiary text-light border-danger rounded-3">
            <div className="card-body p-2">
              <div className="small fw-semibold mb-2">
                {lateCancelWarning
                  ? "До начала игры осталось 3 часа или меньше — отмена будет отмечена как поздняя (возможен штраф/решение админа). Подтвердить?"
                  : "Подтвердить отмену записи? Запись будет удалена из базы, а первый из резерва перейдёт в основной список."}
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

        {suggestOpen && !isGameClosed && (
          <div className="card bg-body-tertiary text-light border-secondary-subtle rounded-3 mt-2">
            <div className="card-body p-2 d-flex flex-column gap-2">
              <div className="small fw-semibold">Предложить игрока (+1)</div>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="UUID игрока из группы"
                value={suggestPlayerId}
                onChange={(e) => setSuggestPlayerId(e.target.value)}
              />
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn btn-sm btn-warning text-dark fw-semibold"
                  disabled={!suggestPlayerId.trim() || suggestMutation.isPending}
                  onClick={() => suggestMutation.mutate(suggestPlayerId.trim())}
                >
                  {suggestMutation.isPending ? "Отправка..." : "Отправить на одобрение"}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  onClick={() => setSuggestOpen(false)}
                >
                  Отмена
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Второй блок: список записанных и резерв */}
      <SignupParticipantsList
        confirmedList={confirmedList}
        reserveList={reserveList}
        playerLimit={game.player_limit}
        canManage={false}
      />

      {/* Предложенные игроки видны всем участникам группы */}
      {suggestedList.length > 0 && (
        <div className="card bg-body-tertiary text-light border-secondary-subtle rounded-3 mt-3">
          <div className="card-body p-3">
            <div className="small text-uppercase fw-semibold mb-2 text-warning">
              Предложенные игроки ({suggestedList.length})
            </div>
            <ul className="list-group list-group-flush small">
              {suggestedList.map((entry) => (
                <li
                  key={entry.id}
                  className="list-group-item bg-transparent text-light px-0 py-1 d-flex justify-content-between align-items-center"
                >
                  <span>{entry.player_name}</span>
                  <span className="badge text-bg-warning text-dark">На одобрении</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};