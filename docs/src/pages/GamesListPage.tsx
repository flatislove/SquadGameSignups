import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SubScreen } from "../components/SubScreen";
import {
  ensureSessionToken,
  getSelectedCommunityId,
  getSessionToken,
} from "../features/auth/session-store";
import {
  fetchCommunityGames,
  type GameSummaryItem,
} from "../features/match-tracker/match-tracker.api";
import { apiRequest } from "../shared/api/http-client";
import { formatGameStatus } from "../shared/game-status";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../pages/live_match/matchPage.types";

interface GamesListPageProps {
  apiBaseUrl?: string;
  communityId?: string | null;
  token?: string;
  userRole?: string | null;
  isAdmin?: boolean;
  isOwner?: boolean;
  onBack: () => void;
  onSelectGame: (game: GameSummaryItem) => void | Promise<void>;
  onOpenLiveGame?: (game: GameSummaryItem) => void | Promise<void>;
}

interface GameEditDraft {
  title: string;
  game_date: string;
  start_time: string;
  end_time: string;
  player_limit: string;
  entry_fee: string;
  status: string;
}

const STARTED_STATUSES = new Set(["live", "started", "in_progress"]);
const READY_TO_START_STATUSES = new Set([
  "scheduled",
  "ready",
  "ready_to_start",
  "open",
  "announced",
]);

function formatTimeRange(startTime: string, endTime: string): string {
  const start = startTime ? startTime.slice(0, 5) : "--:--";
  const end = endTime ? endTime.slice(0, 5) : "--:--";
  return `${start}–${end}`;
}

function isGameStarted(status?: string | null): boolean {
  const normalized = String(status ?? "").trim().toLowerCase();
  return STARTED_STATUSES.has(normalized);
}

function isGameReadyToStart(status?: string | null): boolean {
  const normalized = String(status ?? "").trim().toLowerCase();
  return READY_TO_START_STATUSES.has(normalized);
}

function resolveCanManageGame(params: {
  userRole?: string | null;
  isAdmin?: boolean;
  isOwner?: boolean;
}): boolean {
  if (params.isOwner || params.isAdmin) return true;
  const role = String(params.userRole ?? "").trim().toLowerCase();
  return role === "admin" || role === "owner" || role === "administrator";
}

export const GamesListPage: React.FC<GamesListPageProps> = ({
  apiBaseUrl,
  communityId,
  token,
  userRole,
  isAdmin,
  isOwner,
  onBack,
  onSelectGame,
  onOpenLiveGame,
}) => {
  const queryClient = useQueryClient();
  const activeCommunityId = communityId ?? getSelectedCommunityId();
  const resolvedToken = (token && token.trim()) || getSessionToken() || undefined;
  const canManage = resolveCanManageGame({ userRole, isAdmin, isOwner });

  const [openingGameId, setOpeningGameId] = useState<string | null>(null);
  const [startingGameId, setStartingGameId] = useState<string | null>(null);
  const [pendingStartGame, setPendingStartGame] =
    useState<GameSummaryItem | null>(null);

  const [editingGameId, setEditingGameId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<GameEditDraft>({
    title: "",
    game_date: "",
    start_time: "19:00",
    end_time: "22:00",
    player_limit: "18",
    entry_fee: "0",
    status: "scheduled",
  });
  const [isSavingEdit, setIsSavingEdit] = useState<boolean>(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState<string | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setEditingGameId(null);
    setPendingStartGame(null);
    setEditError(null);
    setEditSuccess(null);
  }, [activeCommunityId]);

  const gamesQuery = useQuery<GameSummaryItem[], Error>({
    queryKey: [
      "match-tracker-games",
      activeCommunityId,
      apiBaseUrl,
      resolvedToken ?? "",
    ],
    queryFn: () =>
      fetchCommunityGames(activeCommunityId!, {
        apiBaseUrl,
        token: resolvedToken,
      }),
    enabled: Boolean(activeCommunityId),
    refetchOnMount: "always",
  });

  const games = gamesQuery.data ?? [];

  const { startedGames, readyToStartGames } = useMemo(() => {
    const started: GameSummaryItem[] = [];
    const ready: GameSummaryItem[] = [];
    for (const item of games) {
      if (isGameStarted(item.status)) {
        started.push(item);
      } else if (isGameReadyToStart(item.status)) {
        ready.push(item);
      }
    }
    return { startedGames: started, readyToStartGames: ready };
  }, [games]);

  const handleOpenLiveGameClick = async (game: GameSummaryItem) => {
    if (!canManage || !isGameStarted(game.status) || openingGameId) return;
    setOpeningGameId(game.id);
    try {
      if (onOpenLiveGame) {
        await onOpenLiveGame(game);
      } else {
        await onSelectGame(game);
      }
    } finally {
      setOpeningGameId(null);
    }
  };

  const handleConfirmStartGame = async () => {
    if (!pendingStartGame || !canManage || startingGameId) return;
    const target = pendingStartGame;
    setStartingGameId(target.id);
    setEditError(null);
    setEditSuccess(null);

    try {
      const sessionToken = resolvedToken || (await ensureSessionToken());
      const encodedGameId = encodeURIComponent(target.id.trim());
      await apiRequest<unknown>(`/games/${encodedGameId}`, {
        method: "PATCH",
        apiBaseUrl,
        token: sessionToken,
        body: { status: "live" },
      });

      setPendingStartGame(null);
      setEditSuccess(`Игра «${target.title || target.game_date}» запущена`);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["match-tracker-games", activeCommunityId],
        }),
        queryClient.invalidateQueries({
          queryKey: ["match-workspace", target.id],
        }),
        queryClient.invalidateQueries({ queryKey: ["game-report", target.id] }),
        queryClient.invalidateQueries({
          queryKey: ["signup-game-details", target.id],
        }),
        queryClient.invalidateQueries({ queryKey: ["signup-group-games"] }),
      ]);
      await gamesQuery.refetch();
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "Не удалось запустить игру"
      );
    } finally {
      setStartingGameId(null);
    }
  };

  const startEditGame = (game: GameSummaryItem) => {
    setEditError(null);
    setEditSuccess(null);
    setEditingGameId(game.id);
    const raw = game as unknown as Record<string, unknown>;
    setEditDraft({
      title: game.title || "",
      game_date: game.game_date || "",
      start_time: game.start_time ? game.start_time.slice(0, 5) : "19:00",
      end_time: game.end_time ? game.end_time.slice(0, 5) : "22:00",
      player_limit: String(game.player_limit ?? 18),
      entry_fee: String(raw.entry_fee ?? raw.default_entry_fee ?? 0),
      status: game.status || "scheduled",
    });
  };

  const cancelEditGame = () => {
    setEditingGameId(null);
    setEditError(null);
  };

  const handleSaveGameEdit = async (e: React.FormEvent, gameId: string) => {
    e.preventDefault();
    if (isSavingEdit || !canManage) return;

    const cleanDate = editDraft.game_date.trim();
    if (!cleanDate) {
      setEditError("Укажите дату игрового дня.");
      return;
    }

    setIsSavingEdit(true);
    setEditError(null);
    setEditSuccess(null);

    const payload = {
      title: editDraft.title.trim() || `Игра ${cleanDate}`,
      game_date: cleanDate,
      start_time: editDraft.start_time || "19:00",
      end_time: editDraft.end_time || "22:00",
      player_limit: Math.max(
        1,
        Math.min(100, Number(editDraft.player_limit) || 18)
      ),
      entry_fee: Math.max(0, Number(editDraft.entry_fee) || 0),
      status: editDraft.status || "scheduled",
    };

    try {
      const sessionToken = resolvedToken || (await ensureSessionToken());
      const encodedGameId = encodeURIComponent(gameId.trim());
      await apiRequest<unknown>(`/games/${encodedGameId}`, {
        method: "PATCH",
        apiBaseUrl,
        token: sessionToken,
        body: payload,
      });

      setEditingGameId(null);
      setEditSuccess("Игровой день обновлён");
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["match-tracker-games", activeCommunityId],
        }),
        queryClient.invalidateQueries({ queryKey: ["match-workspace", gameId] }),
        queryClient.invalidateQueries({ queryKey: ["game-report", gameId] }),
        queryClient.invalidateQueries({
          queryKey: ["signup-game-details", gameId],
        }),
        queryClient.invalidateQueries({ queryKey: ["signup-group-games"] }),
      ]);
      await gamesQuery.refetch();
    } catch (err) {
      setEditError(
        err instanceof Error
          ? err.message
          : "Не удалось сохранить изменения игры"
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  const renderGameCard = (g: GameSummaryItem, mode: "started" | "ready") => {
    const isOpening = openingGameId === g.id;
    const isStarting = startingGameId === g.id;
    const isEditing = editingGameId === g.id;
    const liveAllowed = canManage && mode === "started";

    return (
      <div
        key={g.id}
        className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 p-3"
      >
        <div className="d-flex justify-content-between align-items-start gap-2">
          <div className="flex-grow-1">
            <div
              className="text-uppercase fs-6"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              {g.title || `Игра ${g.game_date}`}
            </div>
            <div
              className="small text-body-secondary mt-1"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {g.game_date} · {formatTimeRange(g.start_time, g.end_time)}
            </div>
            <div
              className="small mt-1"
              style={{
                color: ACCENT_COLOR,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              Записано: {g.confirmed_count}/{g.player_limit}
              {g.reserve_count > 0 ? ` · Резерв: ${g.reserve_count}` : ""}
            </div>
          </div>

          <div className="d-flex flex-column align-items-end gap-1">
            <span
              className="badge border text-uppercase"
              style={{
                ...RUSSO_ONE_STYLE,
                backgroundColor: mode === "started" ? ACCENT_COLOR : DARK_INK_COLOR,
                borderColor: mode === "started" ? DARK_INK_COLOR : "#6c757d",
                color: mode === "started" ? DARK_INK_COLOR : ACCENT_COLOR,
              }}
            >
              {formatGameStatus(g.status)}
            </span>

            {mode === "started" ? (
              <button
                type="button"
                className="btn btn-sm text-uppercase py-1 px-2 mt-1"
                style={PRIMARY_BTN_STYLE}
                disabled={!liveAllowed || Boolean(openingGameId) || isEditing}
                title={
                  !canManage
                    ? "Доступно только админам и владельцу"
                    : undefined
                }
                onClick={() => void handleOpenLiveGameClick(g)}
              >
                {isOpening ? "Открытие..." : "Игра лайв"}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary text-uppercase py-1 px-2 mt-1"
                  style={RUSSO_ONE_STYLE}
                  disabled
                  title="Игра ещё не стартована"
                >
                  Игра лайв
                </button>
                <button
                  type="button"
                  className="btn btn-sm text-uppercase py-1 px-2 mt-1"
                  style={PRIMARY_BTN_STYLE}
                  disabled={!canManage || Boolean(startingGameId) || isEditing}
                  title={
                    !canManage
                      ? "Запускать игру может только админ"
                      : undefined
                  }
                  onClick={() => setPendingStartGame(g)}
                >
                  {isStarting ? "Запуск..." : "Запустить игру"}
                </button>
              </>
            )}

            {canManage && (
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary text-uppercase py-0 px-2 mt-1"
                style={RUSSO_ONE_STYLE}
                disabled={isSavingEdit}
                onClick={() => (isEditing ? cancelEditGame() : startEditGame(g))}
              >
                {isEditing ? "Отмена" : "Редактировать"}
              </button>
            )}
          </div>
        </div>

        {isEditing && canManage && (
          <form
            onSubmit={(e) => void handleSaveGameEdit(e, g.id)}
            className="mt-3 pt-3 border-top border-secondary d-grid gap-2"
          >
            <div>
              <label className="form-label small mb-1">Название</label>
              <input
                type="text"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                value={editDraft.title}
                onChange={(e) =>
                  setEditDraft({ ...editDraft, title: e.target.value })
                }
              />
            </div>

            <div className="row g-2">
              <div className="col-12 col-sm-4">
                <label className="form-label small mb-1">Дата</label>
                <input
                  type="date"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  value={editDraft.game_date}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, game_date: e.target.value })
                  }
                />
              </div>
              <div className="col-6 col-sm-4">
                <label className="form-label small mb-1">Начало</label>
                <input
                  type="time"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  value={editDraft.start_time}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, start_time: e.target.value })
                  }
                />
              </div>
              <div className="col-6 col-sm-4">
                <label className="form-label small mb-1">Окончание</label>
                <input
                  type="time"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  value={editDraft.end_time}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, end_time: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="row g-2">
              <div className="col-6 col-sm-4">
                <label className="form-label small mb-1">Лимит игроков</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  value={editDraft.player_limit}
                  onChange={(e) =>
                    setEditDraft({
                      ...editDraft,
                      player_limit: e.target.value,
                    })
                  }
                />
              </div>
              <div className="col-6 col-sm-4">
                <label className="form-label small mb-1">Взнос</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  value={editDraft.entry_fee}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, entry_fee: e.target.value })
                  }
                />
              </div>
              <div className="col-12 col-sm-4">
                <label className="form-label small mb-1">Статус</label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                  value={editDraft.status}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, status: e.target.value })
                  }
                >
                  <option value="scheduled">Запланирована</option>
                  <option value="live">Идёт матч</option>
                  <option value="completed">Завершена</option>
                  <option value="closed">Закрыта</option>
                  <option value="cancelled">Отменена</option>
                </select>
              </div>
            </div>

            <div className="d-flex justify-content-end gap-2 mt-1">
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary text-uppercase"
                style={RUSSO_ONE_STYLE}
                disabled={isSavingEdit}
                onClick={cancelEditGame}
              >
                Отмена
              </button>
              <button
                type="submit"
                className="btn btn-sm text-uppercase"
                style={PRIMARY_BTN_STYLE}
                disabled={isSavingEdit}
              >
                {isSavingEdit ? "Сохранение..." : "Сохранить"}
              </button>
            </div>
          </form>
        )}
      </div>
    );
  };

  return (
    <SubScreen title="Игры" onBack={onBack}>
      <div
        data-bs-theme="dark"
        className="text-light"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {!activeCommunityId && (
          <div className="alert alert-warning py-2 px-3 small">
            Выберите группу в главном меню.
          </div>
        )}

        {editSuccess && (
          <div className="alert alert-success py-2 px-3 small">
            {editSuccess}
          </div>
        )}

        {editError && (
          <div className="alert alert-danger py-2 px-3 small">{editError}</div>
        )}

        {activeCommunityId && gamesQuery.isLoading && (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-3">
            <span
              className="spinner-border spinner-border-sm"
              style={{ color: ACCENT_COLOR }}
            />
            <span className="small">Загрузка игр...</span>
          </div>
        )}

        {activeCommunityId && gamesQuery.error && (
          <div className="alert alert-danger py-2 px-3 small">
            <div>{gamesQuery.error.message}</div>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger text-uppercase mt-2"
              style={RUSSO_ONE_STYLE}
              onClick={() => void gamesQuery.refetch()}
            >
              Повторить
            </button>
          </div>
        )}

        {activeCommunityId && !gamesQuery.isLoading && !gamesQuery.error && (
          <div className="d-grid gap-3">
            <div>
              <div
                className="small text-uppercase mb-2"
                style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
              >
                Стартованные ({startedGames.length})
              </div>
              {startedGames.length === 0 ? (
                <div className="card bg-body-tertiary border-secondary-subtle rounded-3">
                  <div className="card-body py-2 px-3 small text-body-secondary">
                    Нет стартованных игр.
                  </div>
                </div>
              ) : (
                <div className="d-grid gap-2">
                  {startedGames.map((g) => renderGameCard(g, "started"))}
                </div>
              )}
            </div>

            <div>
              <div
                className="small text-uppercase mb-2"
                style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
              >
                Готовые для старта ({readyToStartGames.length})
              </div>
              {readyToStartGames.length === 0 ? (
                <div className="card bg-body-tertiary border-secondary-subtle rounded-3">
                  <div className="card-body py-2 px-3 small text-body-secondary">
                    Нет игр, готовых для старта.
                  </div>
                </div>
              ) : (
                <div className="d-grid gap-2">
                  {readyToStartGames.map((g) => renderGameCard(g, "ready"))}
                </div>
              )}
            </div>
          </div>
        )}

        {pendingStartGame && canManage && (
          <div
            className="modal d-block"
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            style={{ backgroundColor: "rgba(0, 0, 0, 0.72)" }}
            onClick={() => !startingGameId && setPendingStartGame(null)}
          >
            <div
              className="modal-dialog modal-dialog-centered px-2"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-content bg-dark text-light border border-secondary rounded-3">
                <div className="modal-header border-secondary">
                  <h5
                    className="modal-title fs-6 text-uppercase mb-0"
                    style={RUSSO_ONE_STYLE}
                  >
                    Подтверждение запуска
                  </h5>
                  <button
                    type="button"
                    className="btn-close btn-close-white"
                    aria-label="Закрыть"
                    disabled={Boolean(startingGameId)}
                    onClick={() => setPendingStartGame(null)}
                  />
                </div>
                <div className="modal-body small">
                  Запустить игру{" "}
                  <strong>
                    {pendingStartGame.title || `Игра ${pendingStartGame.game_date}`}
                  </strong>{" "}
                  ({pendingStartGame.game_date} ·{" "}
                  {formatTimeRange(
                    pendingStartGame.start_time,
                    pendingStartGame.end_time
                  )}
                  )?
                </div>
                <div className="modal-footer border-secondary">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary text-uppercase"
                    style={RUSSO_ONE_STYLE}
                    disabled={Boolean(startingGameId)}
                    onClick={() => setPendingStartGame(null)}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm text-uppercase"
                    style={PRIMARY_BTN_STYLE}
                    disabled={Boolean(startingGameId)}
                    onClick={() => void handleConfirmStartGame()}
                  >
                    {startingGameId ? "Запуск..." : "Запустить"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </SubScreen>
  );
};
