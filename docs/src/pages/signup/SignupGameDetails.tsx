import React, { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSignupSession } from "../../app/providers";
import { getSelectedCommunityId, getSessionToken } from "../../features/auth/session-store";
import { apiRequest } from "../../shared/api/http-client";
import {
  deleteGameSignup,
  getSignupGameDetails,
  postGameSignup,
  type PaymentStatus,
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
  onBack,
}) => {
  const queryClient = useQueryClient();
  const session = useSignupSession();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [confirmCancel, setConfirmCancel] = useState(false);

  const [checkFile, setCheckFile] = useState<File | null>(null);
  const [checkUploadError, setCheckUploadError] = useState<string | null>(null);
  const [checkUploadInfo, setCheckUploadInfo] = useState<string | null>(null);
  const [checkUploadStatus, setCheckUploadStatus] = useState<
    "idle" | "uploading" | "success" | "error"
  >("idle");

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setConfirmCancel(false);
    setCheckFile(null);
    setCheckUploadStatus("idle");
    setCheckUploadError(null);
    setCheckUploadInfo(null);
  }, [gameId]);

  const effectiveApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;
  const effectiveToken = (token && token.trim()) || getSessionToken() || undefined;
  const effectiveInitData = session.initDataRaw || undefined;

  const detailQuery = useQuery({
    queryKey: ["signup-game-details", gameId, effectiveToken ?? ""],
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

  const resetReceiptState = () => {
    setCheckFile(null);
    setCheckUploadStatus("idle");
    setCheckUploadError(null);
    setCheckUploadInfo(null);
  };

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
      resetReceiptState();
      await refreshState();
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => deleteGameSignup(gameId, effectiveApiBaseUrl, effectiveToken),
    onSuccess: async () => {
      setConfirmCancel(false);
      resetReceiptState();
      await refreshState();
    },
  });

  const allSignups = detailQuery.data?.signups ?? [];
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
    (signupMutation.error as Error | null)?.message ||
    (cancelMutation.error as Error | null)?.message;

  const blockTitle =
    game.community_name?.trim() ||
    (game.title && game.title.trim()) ||
    "Игра";

  const timeRange = `${game.start_time.slice(0, 5)}–${game.end_time.slice(0, 5)}`;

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
                className="btn w-100 py-2 text-uppercase"
                style={PRIMARY_BTN_STYLE}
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
                  onClick={resetReceiptState}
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

      {/* Второй блок: список записанных и резерв */}
      <SignupParticipantsList
        confirmedList={confirmedList}
        reserveList={reserveList}
        playerLimit={game.player_limit}
        canManage={false}
      />
    </div>
  );
};
