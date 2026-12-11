import React, { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSignupSession } from "../../app/providers";
import { getSelectedCommunityId, getSessionToken } from "../../features/auth/session-store";
import { apiRequest } from "../../shared/api/http-client";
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
import {
  SignupParticipantsList,
  type ReceiptCheckResponse,
} from "./SignupParticipantsList";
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
  isAdmin?: boolean;
  onBack: () => void;
}

const ALLOWED_RECEIPT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
const STARTED_GAME_STATUSES = new Set(["live", "started", "in_progress"]);
const CLOSED_GAME_STATUSES = new Set(["closed", "cancelled", "canceled", "finished"]);
const VALID_PAYMENT_STATUSES: PaymentStatus[] = [
  "unpaid",
  "pending",
  "approved",
  "rejected",
];

export const SignupGameDetails: React.FC<SignupGameDetailsProps> = ({
  apiBaseUrl,
  communityId,
  gameId,
  token,
  isAdmin = false,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const session = useSignupSession();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [confirmCancel, setConfirmCancel] = useState(false);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);
  const [playerSearch, setPlayerSearch] = useState("");
  const [adminError, setAdminError] = useState<string | null>(null);
  const [busyEntryId, setBusyEntryId] = useState<string | null>(null);
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);

  const [checkFile, setCheckFile] = useState<File | null>(null);
  const [checkUploadError, setCheckUploadError] = useState<string | null>(null);
  const [checkUploadInfo, setCheckUploadInfo] = useState<string | null>(null);
  const [checkUploadStatus, setCheckUploadStatus] = useState<
    "idle" | "uploading" | "success" | "error"
  >("idle");

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const effectiveApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;
  const effectiveToken = (token && token.trim()) || getSessionToken() || undefined;
  const effectiveInitData = session.initDataRaw || undefined;
  const effectiveCommunityId =
    (communityId !== undefined ? communityId : getSelectedCommunityId())?.trim() || "all";

  const detailQuery = useQuery({
    queryKey: ["signup-game-details", gameId, effectiveToken ?? ""],
    queryFn: () => getSignupGameDetails(gameId, effectiveApiBaseUrl, effectiveToken),
    enabled: Boolean(gameId) && (Boolean(effectiveToken) || Boolean(effectiveInitData)),
  });

  const role = detailQuery.data?.current_player_role;
  const canManage = isAdmin || role === "creator" || role === "administrator";

  const playersQuery = useQuery({
    queryKey: ["community-players", effectiveCommunityId, effectiveToken ?? ""],
    queryFn: () =>
      getCommunityPlayers(effectiveCommunityId, effectiveApiBaseUrl, effectiveToken),
    enabled:
      canManage &&
      Boolean(effectiveCommunityId) &&
      effectiveCommunityId !== "all" &&
      Boolean(effectiveToken),
  });

  const refreshState = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["signup-game-details", gameId] }),
      queryClient.invalidateQueries({ queryKey: ["signup-group-games", effectiveCommunityId] }),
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

  const addPlayersMutation = useMutation({
    mutationFn: async (playerIds: string[]) => {
      for (const playerId of playerIds) {
        await postAdminAddSignupEntry(gameId, playerId, effectiveApiBaseUrl, effectiveToken);
      }
    },
    onSuccess: async () => {
      setAdminError(null);
      setSelectedPlayerIds([]);
      setPlayerSearch("");
      await refreshState();
    },
    onError: (err: unknown) => {
      setAdminError(err instanceof Error ? err.message : "Ошибка добавления игроков");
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
        effectiveToken,
      );
    },
    onSuccess: async () => {
      setAdminError(null);
      await refreshState();
    },
    onError: (err: unknown) => {
      setAdminError(err instanceof Error ? err.message : "Ошибка изменения статуса записи");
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
      await patchPaymentStatus(
        gameId,
        signupId,
        paymentStatus,
        effectiveApiBaseUrl,
        effectiveToken,
      );
    },
    onSuccess: async () => {
      setAdminError(null);
      await refreshState();
    },
    onError: (err: unknown) => {
      setAdminError(err instanceof Error ? err.message : "Ошибка изменения статуса оплаты");
    },
  });

  const removeEntryMutation = useMutation({
    mutationFn: (signupId: string) =>
      deleteAdminSignupEntry(gameId, signupId, effectiveApiBaseUrl, effectiveToken),
    onSuccess: async () => {
      setAdminError(null);
      await refreshState();
    },
    onError: (err: unknown) => {
      setAdminError(err instanceof Error ? err.message : "Ошибка удаления игрока");
    },
  });

  const allSignups = detailQuery.data?.signups ?? [];
  const communityPlayers = playersQuery.data ?? [];
  const currentTgUserId = detailQuery.data?.current_tg_user_id ?? null;

  const userSignup = useMemo(
    () =>
      currentTgUserId !== null
        ? allSignups.find(
            (item) => item.tg_user_id === currentTgUserId && item.signup_status !== "cancelled"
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

  const isUserSignedUp = Boolean(userSignup);
  const userSignupStatus = userSignup?.signup_status ?? null;

  const rawGameStatus = String(
    (detailQuery.data?.game as { status?: string } | undefined)?.status ?? ""
  )
    .trim()
    .toLowerCase();
  const isGameStarted = STARTED_GAME_STATUSES.has(rawGameStatus);
  const isGameClosed = CLOSED_GAME_STATUSES.has(rawGameStatus);
  const canSignupToGame = !isGameStarted && !isGameClosed;

  const handleCheckFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
      setCheckUploadError("Неподдерживаемый формат файла. Разрешены: JPG, PNG, WebP, PDF");
      return;
    }

    if (file.size > MAX_RECEIPT_BYTES) {
      setCheckFile(null);
      setCheckUploadStatus("error");
      setCheckUploadInfo(null);
      setCheckUploadError("Файл слишком большой. Максимальный размер: 10 МБ");
      return;
    }

    if (!userSignup?.player_id || effectiveCommunityId === "all") {
      setCheckFile(null);
      setCheckUploadStatus("error");
      setCheckUploadInfo(null);
      setCheckUploadError("Не удалось определить игрока или сообщество для загрузки чека");
      return;
    }

    setCheckFile(file);
    setCheckUploadError(null);
    setCheckUploadInfo(null);
    setCheckUploadStatus("uploading");

    try {
      const formData = new FormData();
      formData.append("file", file);

      const query = new URLSearchParams({
        community_id: effectiveCommunityId,
        player_id: userSignup.player_id,
        game_id: gameId,
      }).toString();

      const resp = await apiRequest<ReceiptCheckResponse>(
        `/finance/check-deposit?${query}`,
        {
          method: "POST",
          apiBaseUrl: effectiveApiBaseUrl,
          token: effectiveToken,
          initData: effectiveInitData,
          body: formData,
        }
      );

      const rawStatus = String(resp?.payment_status ?? resp?.status ?? "")
        .trim()
        .toLowerCase() as PaymentStatus;
      const nextPaymentStatus: PaymentStatus | null = VALID_PAYMENT_STATUSES.includes(
        rawStatus
      )
        ? rawStatus
        : null;

      await refreshState();

      if (nextPaymentStatus === "rejected") {
        setCheckUploadStatus("error");
        setCheckUploadError(
          resp?.reason || resp?.message || "Чек не прошёл проверку. Загрузите корректный чек."
        );
      } else if (nextPaymentStatus === "approved") {
        setCheckUploadStatus("success");
        setCheckUploadInfo("Чек распознан и оплата подтверждена.");
      } else {
        setCheckUploadStatus("success");
        setCheckUploadInfo(resp?.message || "Чек обработан.");
      }
    } catch (err: unknown) {
      setCheckUploadStatus("error");
      setCheckUploadInfo(null);
      setCheckUploadError(err instanceof Error ? err.message : "Ошибка при загрузке чека");
    }
  };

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
      <div
        data-bs-theme="dark"
        className="container py-2 text-light"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary text-uppercase mb-2"
          style={RUSSO_ONE_STYLE}
          onClick={onBack}
        >
          ← К списку игр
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
          className="btn btn-sm btn-outline-secondary text-uppercase mb-2"
          style={RUSSO_ONE_STYLE}
          onClick={onBack}
        >
          ← К списку игр
        </button>
        <div className="alert alert-danger py-2 small">
          {(detailQuery.error as Error)?.message || "Игра не найдена"}
        </div>
      </div>
    );
  }

  const { game } = detailQuery.data;
  const isMainFull = confirmedList.length >= game.player_limit;
  const actionError =
    adminError ||
    (signupMutation.error as Error | null)?.message ||
    (cancelMutation.error as Error | null)?.message ||
    (statusMutation.error as Error | null)?.message ||
    (paymentMutation.error as Error | null)?.message;

  const displayTitle =
    game.title && game.title.trim() && game.title.trim() !== game.community_name?.trim()
      ? game.title
      : "Игра";

  return (
    <div
      data-bs-theme="dark"
      className="container py-2 text-light"
      style={{ fontVariantNumeric: "tabular-nums" }}
    >
      <div className="d-flex align-items-center justify-content-between mb-2">
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary text-uppercase py-1"
          style={RUSSO_ONE_STYLE}
          onClick={() => {
            setConfirmCancel(false);
            onBack();
          }}
        >
          ← К списку игр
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
            {displayTitle}
          </div>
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
                : userSignupStatus}
          </span>
        </div>
      )}

      {/* Кнопка Записаться / Отменить запись + загрузка чека */}
      <div className="mb-3">
        {actionError && <div className="alert alert-danger py-1 px-2 small mb-2">{actionError}</div>}

        {!isUserSignedUp ? (
          canSignupToGame ? (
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
              <button
                type="button"
                className="btn btn-outline-danger btn-sm w-100 py-2 text-uppercase"
                style={RUSSO_ONE_STYLE}
                disabled={cancelMutation.isPending}
                onClick={() => setConfirmCancel(true)}
              >
                Отменить запись
              </button>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="d-none"
              onChange={handleCheckFileChange}
            />

            {userSignup?.payment_status === "rejected" && (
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
              {checkUploadStatus === "uploading"
                ? "Загрузка чека..."
                : userSignup?.payment_status === "rejected"
                  ? "Загрузить новый чек (JPG/PNG/WebP/PDF)"
                  : "Загрузить чек (JPG/PNG/WebP/PDF)"}
            </button>

            {checkFile && (
              <div className="d-flex align-items-center justify-content-between small text-body-secondary">
                <span className="text-truncate">Файл: {checkFile.name}</span>
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 text-decoration-none"
                  style={{ color: ACCENT_COLOR }}
                  onClick={() => {
                    setCheckFile(null);
                    setCheckUploadStatus("idle");
                    setCheckUploadError(null);
                    setCheckUploadInfo(null);
                  }}
                >
                  Сбросить
                </button>
              </div>
            )}

            {checkUploadStatus === "error" && checkUploadError && (
              <div className="alert alert-danger py-1 px-2 small mb-0">{checkUploadError}</div>
            )}

            {checkUploadStatus === "success" && checkUploadInfo && (
              <div className="alert alert-success py-1 px-2 small mb-0">{checkUploadInfo}</div>
            )}
          </div>
        ) : (
          <div className="card bg-body-tertiary text-light border-danger rounded-3">
            <div className="card-body p-2">
              <div className="small fw-semibold mb-2">
                Подтвердить отмену записи? Запись будет удалена из базы, а первый из резерва перейдёт в основной список.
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

      {/* Блок ручного добавления нескольких игроков из базы — только для админа */}
      {canManage && (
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
              className="btn btn-sm w-100 py-2 text-uppercase"
              style={PRIMARY_BTN_STYLE}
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
      <SignupParticipantsList
        confirmedList={confirmedList}
        reserveList={reserveList}
        playerLimit={game.player_limit}
        canManage={canManage}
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
  );
};
