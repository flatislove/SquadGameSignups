import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { UserCommunity } from "../../features/communities/communities.api";
import type { GameSummaryItem } from "../../features/match-tracker/match-tracker.api";
import { fetchCommunityGames } from "../../features/match-tracker/match-tracker.api";
import { SubScreen } from "../../components/SubScreen";
import { getSelectedCommunityId } from "../../features/auth/session-store";
import {
  formatGameStatus,
  isClosedGameStatus,
} from "../../shared/game-status";

interface ManagementGamesPageProps {
  community: UserCommunity;
  onBack: () => void;
  onSelectGame?: (gameId: string) => void;
}

interface GameCreateFormState {
  preset_id: string;
  title: string;
  game_date: string;
  start_time: string;
  end_time: string;
  venue_id: string;
  player_limit: string;
  entry_fee: string;
  organizer_name: string;
  payment_details: string;
}

function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeTimeValue(raw: unknown, fallback: string): string {
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  return raw.slice(0, 5);
}

// День недели 0 = воскресенье (совместимо с JS Date.getDay() / PostgreSQL EXTRACT(DOW))
function nextWeekdayDate(weekday: number): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const shift = ((weekday - today.getDay()) % 7 + 7) % 7;
  const result = new Date(today);
  result.setDate(result.getDate() + shift);
  const year = result.getFullYear();
  const month = String(result.getMonth() + 1).padStart(2, "0");
  const day = String(result.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function resolveAuthToken(): string {
  for (const storage of [window.sessionStorage, window.localStorage]) {
    for (const key of ["squad_session_token", "auth_token", "access_token", "token", "initData"]) {
      try {
        const val = storage.getItem(key);
        if (val && val.trim()) {
          return val.trim();
        }
      } catch {
        // Ignore storage errors
      }
    }
  }
  const tgInitData = (
    window as unknown as { Telegram?: { WebApp?: { initData?: string } } }
  ).Telegram?.WebApp?.initData;
  return tgInitData && tgInitData.trim() ? tgInitData.trim() : "";
}

function formatDateLabel(gameDate: string): string {
  if (!gameDate) return "";
  const d = new Date(gameDate + "T00:00:00");
  if (Number.isNaN(d.getTime())) return gameDate;
  const options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  };
  return d.toLocaleDateString("ru-RU", options);
}

function formatTimeRange(startTime: string, endTime: string): string {
  const start = startTime ? startTime.slice(0, 5) : "--:--";
  const end = endTime ? endTime.slice(0, 5) : "--:--";
  return `${start}\u2013${end}`;
}

export const ManagementGamesPage: React.FC<ManagementGamesPageProps> = ({
  community,
  onBack,
  onSelectGame,
}) => {
  const communityId = String(community.id || getSelectedCommunityId() || "");
  const [form, setForm] = useState<GameCreateFormState>({
    preset_id: "",
    title: "",
    game_date: getTodayIsoDate(),
    start_time: "19:00",
    end_time: "22:00",
    venue_id: "",
    player_limit: "18",
    entry_fee: "0",
    organizer_name: "",
    payment_details: "",
  });
  const [loadingPreset, setLoadingPreset] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [createdGameInfo, setCreatedGameInfo] = useState<string | null>(null);
  const [closingGameId, setClosingGameId] = useState<string | null>(null);
  const [closeError, setCloseError] = useState<{
    gameId: string;
    message: string;
  } | null>(null);

  const gamesQuery = useQuery<GameSummaryItem[], Error>({
    queryKey: ["management-games", communityId],
    queryFn: () => fetchCommunityGames(communityId),
    enabled: Boolean(communityId),
    refetchOnMount: "always",
  });

  const games = gamesQuery.data ?? [];
  const loadError = gamesQuery.error ?? null;

  const unfinishedGames = useMemo(
    () => [...games].filter((g) => !isClosedGameStatus(g.status)).sort(gameComparator),
    [games]
  );
  const finishedGames = useMemo(
    () => [...games].filter((g) => isClosedGameStatus(g.status)).sort(gameComparator),
    [games]
  );

  const closeGame = async (game: GameSummaryItem) => {
    if (closingGameId) return;
    setClosingGameId(game.id);
    setCloseError(null);
    const token = resolveAuthToken();
    try {
      const res = await fetch(`/api/games/${game.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ status: "closed" }),
      });
      if (!res.ok) {
        throw new Error(`Ошибка закрытия игры (${res.status})`);
      }
      await gamesQuery.refetch();
    } catch (err) {
      setCloseError({
        gameId: game.id,
        message: err instanceof Error ? err.message : "Не удалось закрыть игру",
      });
    } finally {
      setClosingGameId(null);
    }
  };

  const renderUnfinishedGameCard = (g: GameSummaryItem) => {
    const isClosing = closingGameId === g.id;
    return (
      <div
        key={g.id}
        className={`card bg-body-tertiary text-light border border-secondary-subtle ${
          isClosing ? "opacity-70" : ""
        }`}
      >
        <div className="card-body p-3">
          <div className="d-flex justify-content-between align-items-start gap-2">
            <div>
              <div className="fw-semibold">
                {g.title || `Игра ${g.game_date}`}
              </div>
              <div className="small text-body-secondary mt-1">
                {g.game_date} · {formatTimeRange(g.start_time, g.end_time)}
              </div>
              <div className="small text-info mt-1">{renderCounter(g)}</div>
            </div>
            <div className="d-flex flex-column align-items-end gap-1">
              <span className={statusBadgeClass(g.status)}>
                {formatGameStatus(g.status)}
              </span>
              <button
                type="button"
                disabled={isClosing || Boolean(closingGameId)}
                onClick={(e) => {
                  e.stopPropagation();
                  void closeGame(g);
                }}
                className="btn btn-sm btn-outline-danger"
              >
                {isClosing ? "Закрытие..." : "Закрыть игру"}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderFinishedGameCard = (g: GameSummaryItem) => {
    const isDisabled = Boolean(closingGameId);
    return (
      <button
        key={g.id}
        type="button"
        disabled={isDisabled}
        onClick={() => void onSelectGame?.(g.id)}
        className={`btn card bg-body-tertiary text-light border border-secondary-subtle text-start p-3 ${
          isClosedGameStatus(g.status) ? "opacity-75" : ""
        }`}
      >
        <div className="d-flex justify-content-between align-items-start gap-2">
          <div>
            <div className="fw-semibold fs-6">
              {g.title || `Игра ${g.game_date}`}
            </div>
            <div className="small text-body-secondary mt-1">
              {g.game_date} · {formatTimeRange(g.start_time, g.end_time)}
            </div>
            <div className="small text-info mt-1">{renderCounter(g)}</div>
          </div>
          <div className="d-flex flex-column align-items-end gap-1">
            <span className={statusBadgeClass(g.status)}>
              {formatGameStatus(g.status)}
            </span>
          </div>
        </div>
      </button>
    );
  };

  useEffect(() => {
    if (!communityId) return;
    let cancelled = false;

    const loadDefaultPreset = async () => {
      setLoadingPreset(true);
      try {
        const token = resolveAuthToken();
        const res = await fetch(`/api/communities/${communityId}/presets/default`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) return;
        const preset = (await res.json()) as Record<string, unknown>;
        if (cancelled) return;

        setForm((prev) => ({
          ...prev,
          preset_id: typeof preset.id === "string" ? preset.id : prev.preset_id,
          title:
            prev.title ||
            (typeof preset.name === "string" && preset.name.trim()
              ? preset.name.trim()
              : `Игра ${prev.game_date}`),
          start_time: normalizeTimeValue(preset.default_start_time, prev.start_time),
          end_time: normalizeTimeValue(preset.default_end_time, prev.end_time),
          game_date:
            typeof preset.game_day_weekday === "number"
              ? nextWeekdayDate(preset.game_day_weekday)
              : prev.game_date,
          venue_id:
            typeof preset.default_venue_id === "string"
              ? preset.default_venue_id
              : prev.venue_id,
          player_limit: String(preset.default_player_limit ?? prev.player_limit),
          entry_fee: String(preset.default_entry_fee ?? prev.entry_fee),
          organizer_name:
            typeof preset.organizer_name === "string"
              ? preset.organizer_name
              : prev.organizer_name,
          payment_details:
            typeof preset.payment_details === "string"
              ? preset.payment_details
              : prev.payment_details,
        }));
      } catch {
        // Ignore preset prefill errors and keep manual defaults
      } finally {
        if (!cancelled) setLoadingPreset(false);
      }
    };

    void loadDefaultPreset();
    return () => {
      cancelled = true;
    };
  }, [communityId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!communityId || submitting) return;
    setSubmitting(true);
    setError(null);
    setCreatedGameInfo(null);

    const playerLimit = Math.max(1, Math.min(100, Number(form.player_limit) || 18));
    const entryFee = Math.max(0, Number(form.entry_fee) || 0);
    const trimmedTitle = form.title.trim() || `Игра ${form.game_date}`;

    const payload = {
      community_id: communityId,
      preset_id: form.preset_id.trim() || null,
      title: trimmedTitle,
      venue_id: form.venue_id.trim() || null,
      game_date: form.game_date,
      start_time: form.start_time,
      end_time: form.end_time,
      player_limit: playerLimit,
      entry_fee: entryFee,
      organizer_name: form.organizer_name.trim() || null,
      payment_details: form.payment_details.trim() || null,
    };

    try {
      const token = resolveAuthToken();
      const res = await fetch("/api/games", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(`Ошибка создания игры (${res.status})`);
      }
      const created = (await res.json()) as Record<string, unknown>;
      const createdTitle =
        typeof created.title === "string" && created.title.trim()
          ? created.title.trim()
          : trimmedTitle;
      setCreatedGameInfo(`Игра «${createdTitle}» создана (${form.game_date} ${form.start_time}–${form.end_time})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось создать игру");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SubScreen title="Игры" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light">
        <div className="small text-body-secondary mb-3">
          Сообщество: <span className="text-info fw-semibold">{community.title}</span>
        </div>

        {loadingPreset && (
          <div className="d-flex align-items-center gap-2 text-body-secondary mb-2">
            <span className="spinner-border spinner-border-sm text-info" />
            <span className="small">Подстановка параметров пресета...</span>
          </div>
        )}

        {error && (
          <div className="alert alert-danger py-2 px-3 small">
            {error}
          </div>
        )}

        {createdGameInfo && (
          <div className="alert alert-success py-2 px-3 small">
            {createdGameInfo}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="d-grid gap-3">
          <div className="card bg-body-tertiary border-secondary-subtle p-3">
            <div className="d-grid gap-2">
              <div>
                <label className="form-label small mb-1">Название игры</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Например, Волейбол 4+2"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  required
                />
              </div>

              <div>
                <label className="form-label small mb-1">Дата игры</label>
                <input
                  type="date"
                  className="form-control form-control-sm"
                  value={form.game_date}
                  onChange={(e) => setForm({ ...form, game_date: e.target.value })}
                  required
                />
              </div>

              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small mb-1">Начало</label>
                  <input
                    type="time"
                    className="form-control form-control-sm"
                    value={form.start_time}
                    onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                    required
                  />
                </div>
                <div className="col-6">
                  <label className="form-label small mb-1">Окончание</label>
                  <input
                    type="time"
                    className="form-control form-control-sm"
                    value={form.end_time}
                    onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small mb-1">Лимит игроков</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    className="form-control form-control-sm"
                    value={form.player_limit}
                    onChange={(e) => setForm({ ...form, player_limit: e.target.value })}
                  />
                </div>
                <div className="col-6">
                  <label className="form-label small mb-1">Взнос</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className="form-control form-control-sm"
                    value={form.entry_fee}
                    onChange={(e) => setForm({ ...form, entry_fee: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <label className="form-label small mb-1">Организатор</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={form.organizer_name}
                  onChange={(e) => setForm({ ...form, organizer_name: e.target.value })}
                />
              </div>

              <div>
                <label className="form-label small mb-1">Реквизиты оплаты</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={form.payment_details}
                  onChange={(e) => setForm({ ...form, payment_details: e.target.value })}
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn btn-info text-dark fw-semibold py-2"
          >
            {submitting ? "Создание..." : "Создать игру"}
          </button>
        </form>

        {gamesQuery.isLoading ? (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-3">
            <span className="spinner-border spinner-border-sm text-info" />
            <span className="small">Загрузка игр сообщества...</span>
          </div>
        ) : loadError ? (
          <div className="alert alert-danger py-2 px-3 small">
            {loadError.message}
            <button
              type="button"
              className="btn btn-sm btn-outline-danger mt-2"
              onClick={() => void gamesQuery.refetch()}
            >
              Повторить
            </button>
          </div>
        ) : (
          <>
            {unfinishedGames.length > 0 && (
              <div className="card bg-body-tertiary border-secondary-subtle mb-4">
                <div className="card-body py-2">
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <div className="small text-uppercase text-body-secondary fw-semibold">
                      Незавершённые игры ({unfinishedGames.length})
                    </div>
                    {closeError && (
                      <div className="alert alert-danger py-2 px-3 small">
                        {closeError.message}
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger mt-2"
                          onClick={() => setCloseError(null)}
                        >
                          Закрыть
                        </button>
                      </div>
                    )}
                  </div>
                  {groupByDate(unfinishedGames).map(([date, items]) => (
                    <div key={date} className="mb-3">
                      <div className="small text-body-secondary mb-2">
                        {formatDateLabel(date)}
                      </div>
                      <div className="d-grid gap-2">
                        {items.map(renderUnfinishedGameCard)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {finishedGames.length > 0 && (
              <div className="card bg-body-tertiary border-secondary-subtle">
                <div className="card-body py-2">
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <div className="small text-uppercase text-body-secondary fw-semibold">
                      Завершённые игры ({finishedGames.length})
                    </div>
                  </div>
                  {groupByDate(finishedGames).map(([date, items]) => (
                    <div key={date} className="mb-3">
                      <div className="small text-body-secondary mb-2">
                        {formatDateLabel(date)}
                      </div>
                      <div className="d-grid gap-2">
                        {items.map(renderFinishedGameCard)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {unfinishedGames.length === 0 && finishedGames.length === 0 && (
              <div className="card bg-body-tertiary border-secondary-subtle">
                <div className="card-body py-3 text-center small text-body-secondary">
                  Игр в сообществе пока нет.
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </SubScreen>
  );
};

function gameComparator(a: GameSummaryItem, b: GameSummaryItem): number {
  if (a.game_date !== b.game_date) {
    return a.game_date.localeCompare(b.game_date);
  }
  return (a.start_time ?? "").localeCompare(b.start_time ?? "");
}

function groupByDate(
  items: GameSummaryItem[]
): [string, GameSummaryItem[]][] {
  const map = new Map<string, GameSummaryItem[]>();
  for (const item of items) {
    const bucket = map.get(item.game_date) ?? [];
    bucket.push(item);
    map.set(item.game_date, bucket);
  }
  return [...map.entries()].sort(([dateA], [dateB]) =>
    dateA.localeCompare(dateB)
  );
}

function statusBadgeClass(status: string | null | undefined): string {
  const closed = isClosedGameStatus(status);
  return closed
    ? "badge text-bg-dark border border-secondary-subtle"
    : "badge text-bg-secondary";
}

function renderCounter(g: GameSummaryItem): string {
  const reserve = g.reserve_count > 0 ? ` \\u00b7 Резерв: ${g.reserve_count}` : "";
  return `Записано: ${g.confirmed_count}/${g.player_limit}${reserve}`;
}
