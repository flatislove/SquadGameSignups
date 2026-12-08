import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSessionToken } from "../features/auth/session-store";

export interface MatchTeam {
  id: string;
  name: string;
}

export interface MatchPlayer {
  id: string;
  name: string;
  username?: string | null;
  teamId: string;
}

export interface CommunityActionItem {
  id: string;
  title: string;
  deltaLeft?: number;
  deltaRight?: number;
}

export interface MatchLogEntry {
  id: string;
  timestamp: string;
  playerId: string;
  playerName: string;
  teamId: string;
  teamName: string;
  actionId: string;
  actionTitle: string;
  kind: "activity";
  scoreSnapshot: { left: number; right: number };
}

export interface GameMatchPageProps {
  gameId: string;
  communityId?: string;
  apiBaseUrl?: string;
  token?: string;
  initialTeams?: MatchTeam[];
  initialPlayers?: MatchPlayer[];
  onOpenLineups: () => void;
  onBack: () => void;
}

interface SwipeDigitZoneProps {
  ariaLabel: string;
  value: number;
  direction: "up" | "down" | "none";
  animTick: number;
  onSwipeDelta: (delta: number) => void;
}

const SwipeDigitZone: React.FC<SwipeDigitZoneProps> = ({
  ariaLabel,
  value,
  direction,
  animTick,
  onSwipeDelta,
}) => {
  const startXRef = useRef<number | null>(null);
  const firedRef = useRef<boolean>(false);
  const digitRef = useRef<HTMLDivElement | null>(null);

  const SWIPE_THRESHOLD = 18;

  useEffect(() => {
    if (animTick === 0 || direction === "none" || !digitRef.current) return;
    const offsetY = direction === "up" ? 16 : -16;
    const anim = digitRef.current.animate(
      [
        { opacity: 0.2, transform: `translateY(${offsetY}px) scale(0.86)` },
        { opacity: 1, transform: "translateY(0px) scale(1.1)" },
        { opacity: 1, transform: "translateY(0px) scale(1)" },
      ],
      { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
    );
    return () => {
      anim.cancel();
    };
  }, [value, direction, animTick]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    startXRef.current = e.clientX;
    firedRef.current = false;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startXRef.current === null || !digitRef.current) return;
    const dx = e.clientX - startXRef.current;
    const clamped = Math.max(-28, Math.min(28, dx * 0.5));
    digitRef.current.style.transform = `translateX(${clamped}px)`;

    if (!firedRef.current && Math.abs(dx) >= SWIPE_THRESHOLD) {
      firedRef.current = true;
      onSwipeDelta(dx > 0 ? 1 : -1);
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    startXRef.current = null;
    firedRef.current = false;
    if (digitRef.current) {
      digitRef.current.style.transform = "";
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      style={{ touchAction: "none", cursor: "ew-resize" }}
      className="py-3 px-2 user-select-none"
    >
      <div ref={digitRef} className="fw-bold display-4 lh-1">
        {value}
      </div>
    </div>
  );
};

const DEFAULT_TEAMS: MatchTeam[] = [
  { id: "t1", name: "K1" },
  { id: "t2", name: "K2" },
];

const DEFAULT_PLAYERS: MatchPlayer[] = [
  { id: "p1", name: "Игрок 1", username: null, teamId: "t1" },
  { id: "p2", name: "Игрок 2", username: null, teamId: "t1" },
  { id: "p3", name: "Игрок 3", username: null, teamId: "t2" },
  { id: "p4", name: "Игрок 4", username: null, teamId: "t2" },
];

export const GameMatchPage: React.FC<GameMatchPageProps> = ({
  gameId,
  communityId,
  apiBaseUrl = "",
  token,
  initialTeams,
  initialPlayers,
  onOpenLineups,
  onBack,
}) => {
  const [matchNumber, setMatchNumber] = useState<number>(1);
  const [scoreLeft, setScoreLeft] = useState<number>(0);
  const [scoreRight, setScoreRight] = useState<number>(0);
  const [animLeft, setAnimLeft] = useState<{ dir: "up" | "down" | "none"; tick: number }>({
    dir: "none",
    tick: 0,
  });
  const [animRight, setAnimRight] = useState<{ dir: "up" | "down" | "none"; tick: number }>({
    dir: "none",
    tick: 0,
  });

  const teams = useMemo(
    () => (initialTeams && initialTeams.length > 0 ? initialTeams : DEFAULT_TEAMS),
    [initialTeams]
  );
  const [leftTeamId, setLeftTeamId] = useState<string>(() => teams[0]?.id ?? "t1");
  const [rightTeamId, setRightTeamId] = useState<string>(
    () => teams[1]?.id ?? teams[0]?.id ?? "t2"
  );

  const [players, setPlayers] = useState<MatchPlayer[]>(() =>
    initialPlayers && initialPlayers.length > 0 ? initialPlayers : DEFAULT_PLAYERS
  );

  useEffect(() => {
    if (initialPlayers && initialPlayers.length > 0) {
      setPlayers(initialPlayers);
    }
  }, [initialPlayers]);

  useEffect(() => {
    if (teams.length > 0) {
      setLeftTeamId((prev) => (teams.some((t) => t.id === prev) ? prev : teams[0].id));
      setRightTeamId((prev) =>
        teams.some((t) => t.id === prev) ? prev : (teams[1] ?? teams[0]).id
      );
    }
  }, [teams]);

  const [actions, setActions] = useState<CommunityActionItem[]>([]);
  const [actionsLoading, setActionsLoading] = useState<boolean>(false);

  const [logs, setLogs] = useState<MatchLogEntry[]>([]);
  const [activePlayer, setActivePlayer] = useState<MatchPlayer | null>(null);
  const [subMode, setSubMode] = useState<boolean>(false);

  const [finishModalOpen, setFinishModalOpen] = useState<boolean>(false);
  const [finalScoreLeft, setFinalScoreLeft] = useState<string>("0");
  const [finalScoreRight, setFinalScoreRight] = useState<string>("0");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const effectiveToken = token?.trim() || getSessionToken() || undefined;

  const authHeaders = useMemo<Record<string, string>>(() => {
    const headers: Record<string, string> = {};
    if (effectiveToken) {
      headers.Authorization = `Bearer ${effectiveToken}`;
    }
    return headers;
  }, [effectiveToken]);

  useEffect(() => {
    let cancelled = false;
    const loadActions = async () => {
      if (!communityId) return;
      setActionsLoading(true);
      try {
        const base = apiBaseUrl.replace(/\/+$/, "");
        const res = await fetch(`${base}/communities/${communityId}/actions`, {
          headers: authHeaders,
        });
        if (!res.ok) {
          if (!cancelled) setActions([]);
          return;
        }
        const data = await res.json();
        const list = Array.isArray(data) ? data : data?.items ?? [];
        if (!cancelled) {
          setActions(
            list.map((item: Record<string, unknown>, idx: number) => ({
              id: String(item.id ?? item.action_id ?? idx),
              title: String(item.title ?? item.name ?? item.label ?? ""),
              deltaLeft: Number(item.delta_left ?? item.deltaLeft ?? 0) || 0,
              deltaRight: Number(item.delta_right ?? item.deltaRight ?? 0) || 0,
            }))
          );
        }
      } catch {
        if (!cancelled) setActions([]);
      } finally {
        if (!cancelled) setActionsLoading(false);
      }
    };
    loadActions();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, authHeaders, communityId]);

  const leftPlayers = useMemo(
    () => players.filter((p) => p.teamId === leftTeamId),
    [players, leftTeamId]
  );

  const rightPlayers = useMemo(
    () => players.filter((p) => p.teamId === rightTeamId),
    [players, rightTeamId]
  );

  const benchPlayers = useMemo(
    () => (activePlayer ? players.filter((p) => p.id !== activePlayer.id) : []),
    [players, activePlayer]
  );

  const getTeamName = useCallback(
    (teamId: string) => teams.find((t) => t.id === teamId)?.name ?? teamId,
    [teams]
  );

  const formatNow = () =>
    new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

  const handleSwipeSide = useCallback((side: "left" | "right", delta: number) => {
    setErrorMessage(null);
    if (side === "left") {
      setScoreLeft((prev) => {
        const next = Math.max(0, prev + delta);
        if (next !== prev) {
          setAnimLeft((a) => ({ dir: next > prev ? "up" : "down", tick: a.tick + 1 }));
        }
        return next;
      });
    } else {
      setScoreRight((prev) => {
        const next = Math.max(0, prev + delta);
        if (next !== prev) {
          setAnimRight((a) => ({ dir: next > prev ? "up" : "down", tick: a.tick + 1 }));
        }
        return next;
      });
    }
  }, []);

  const handleSelectAction = (action: CommunityActionItem) => {
    if (!activePlayer) return;
    const nextLeft = Math.max(0, scoreLeft + (action.deltaLeft ?? 0));
    const nextRight = Math.max(0, scoreRight + (action.deltaRight ?? 0));

    if (nextLeft !== scoreLeft) {
      setScoreLeft(nextLeft);
      setAnimLeft((a) => ({ dir: nextLeft > scoreLeft ? "up" : "down", tick: a.tick + 1 }));
    }
    if (nextRight !== scoreRight) {
      setScoreRight(nextRight);
      setAnimRight((a) => ({ dir: nextRight > scoreRight ? "up" : "down", tick: a.tick + 1 }));
    }

    setLogs((old) => [
      {
        id: crypto.randomUUID(),
        timestamp: formatNow(),
        playerId: activePlayer.id,
        playerName: activePlayer.name,
        teamId: activePlayer.teamId,
        teamName: getTeamName(activePlayer.teamId),
        actionId: action.id,
        actionTitle: action.title,
        kind: "activity",
        scoreSnapshot: { left: nextLeft, right: nextRight },
      },
      ...old,
    ]);

    setActivePlayer(null);
    setSubMode(false);
  };

  const handleSubstitute = (replacement: MatchPlayer) => {
    if (!activePlayer) return;
    const outgoing = activePlayer;

    setPlayers((prev) =>
      prev.map((p) => {
        if (p.id === outgoing.id) return { ...p, teamId: replacement.teamId };
        if (p.id === replacement.id) return { ...p, teamId: outgoing.teamId };
        return p;
      })
    );

    setActivePlayer(null);
    setSubMode(false);
  };

  const handleUndoAction = () => {
    const [last, ...rest] = logs;
    if (!last) return;
    setLogs(rest);
    setScoreLeft(last.scoreSnapshot.left);
    setScoreRight(last.scoreSnapshot.right);
  };

  const handleReset = () => {
    setScoreLeft(0);
    setScoreRight(0);
    setLogs([]);
    setErrorMessage(null);
    setAnimLeft((a) => ({ dir: "none", tick: a.tick + 1 }));
    setAnimRight((a) => ({ dir: "none", tick: a.tick + 1 }));
  };

  const openFinishModal = () => {
    setErrorMessage(null);
    setFinalScoreLeft(String(scoreLeft));
    setFinalScoreRight(String(scoreRight));
    setFinishModalOpen(true);
  };

  const handleConfirmFinish = async () => {
    const parsedLeft = Number.parseInt(finalScoreLeft, 10);
    const parsedRight = Number.parseInt(finalScoreRight, 10);

    if (Number.isNaN(parsedLeft) || Number.isNaN(parsedRight) || parsedLeft < 0 || parsedRight < 0) {
      setErrorMessage("Введите корректный счёт (0 или выше) для обеих команд.");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const normalizedBase = apiBaseUrl.replace(/\/+$/, "");
      const res = await fetch(`${normalizedBase}/games/${gameId}/matches/complete`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders,
        },
        body: JSON.stringify({
          match_number: matchNumber,
          left_team_id: leftTeamId,
          right_team_id: rightTeamId,
          score_left: parsedLeft,
          score_right: parsedRight,
          actions: logs,
        }),
      });
      if (!res.ok) {
        throw new Error("Request failed");
      }

      setFinishModalOpen(false);
      setMatchNumber((n) => n + 1);
      setScoreLeft(0);
      setScoreRight(0);
      setLogs([]);
      setAnimLeft((a) => ({ dir: "none", tick: a.tick + 1 }));
      setAnimRight((a) => ({ dir: "none", tick: a.tick + 1 }));
    } catch {
      setErrorMessage("Не удалось завершить матч.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="container py-3 text-light" style={{ maxWidth: 540 }}>
      <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
        <button
          type="button"
          className="btn btn-outline-secondary btn-sm text-light"
          onClick={onBack}
        >
          ← Назад
        </button>
        <span className="badge text-bg-secondary">Матч №{matchNumber}</span>
      </div>

      <button
        type="button"
        className="btn btn-outline-info w-100 py-2 fw-semibold mb-3"
        onClick={onOpenLineups}
      >
        Составы
      </button>

      {/* Счёт со свайпом по всей области цифры */}
      <div className="d-flex align-items-center gap-2 mb-3">
        <div className="card bg-dark text-light border border-secondary flex-fill text-center p-2">
          <div className="small text-secondary fw-semibold">{getTeamName(leftTeamId)}</div>
          <SwipeDigitZone
            ariaLabel={`Счёт ${getTeamName(leftTeamId)}`}
            value={scoreLeft}
            direction={animLeft.dir}
            animTick={animLeft.tick}
            onSwipeDelta={(delta) => handleSwipeSide("left", delta)}
          />
        </div>
        <div className="fw-bold fs-3 text-secondary px-1">:</div>
        <div className="card bg-dark text-light border border-secondary flex-fill text-center p-2">
          <div className="small text-secondary fw-semibold">{getTeamName(rightTeamId)}</div>
          <SwipeDigitZone
            ariaLabel={`Счёт ${getTeamName(rightTeamId)}`}
            value={scoreRight}
            direction={animRight.dir}
            animTick={animRight.tick}
            onSwipeDelta={(delta) => handleSwipeSide("right", delta)}
          />
        </div>
      </div>

      {/* Выбор команд выпадающими списками слева и справа */}
      <div className="row g-2 mb-2">
        <div className="col-6">
          <select
            aria-label="Команда слева"
            className="form-select bg-dark text-light border-secondary fw-semibold"
            value={leftTeamId}
            onChange={(e) => setLeftTeamId(e.target.value)}
          >
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <div className="col-6">
          <select
            aria-label="Команда справа"
            className="form-select bg-dark text-light border-secondary fw-semibold"
            value={rightTeamId}
            onChange={(e) => setRightTeamId(e.target.value)}
          >
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Игроки левой и правой команд в двух колонках */}
      <div className="row g-2 mb-3">
        <div className="col-6">
          <div className="d-grid gap-2">
            {leftPlayers.map((player) => (
              <button
                key={player.id}
                type="button"
                className="btn btn-primary text-start py-2 px-3"
                onClick={() => {
                  setSubMode(false);
                  setActivePlayer(player);
                }}
              >
                <div className="fw-semibold text-truncate">{player.name}</div>
                {player.username && (
                  <div className="small opacity-75 text-truncate">{player.username}</div>
                )}
              </button>
            ))}
          </div>
        </div>
        <div className="col-6">
          <div className="d-grid gap-2">
            {rightPlayers.map((player) => (
              <button
                key={player.id}
                type="button"
                className="btn btn-primary text-start py-2 px-3"
                onClick={() => {
                  setSubMode(false);
                  setActivePlayer(player);
                }}
              >
                <div className="fw-semibold text-truncate">{player.name}</div>
                {player.username && (
                  <div className="small opacity-75 text-truncate">{player.username}</div>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Лог только активностей из community_actions */}
      <div className="card bg-dark text-light border border-secondary p-3 mb-3">
        <div className="fw-semibold mb-2">Лог активностей ({logs.length})</div>
        {logs.length > 0 && (
          <div className="d-flex flex-column gap-1 small overflow-auto" style={{ maxHeight: 180 }}>
            {logs.map((entry) => (
              <div
                key={entry.id}
                className="d-flex justify-content-between align-items-center border-bottom border-secondary pb-1"
              >
                <span>
                  <span className="text-secondary me-1">{entry.timestamp}</span>
                  <strong className="me-1">[{entry.teamName}]</strong>
                  <span>{entry.playerName}:</span> {entry.actionTitle}
                </span>
                <span className="badge text-bg-info ms-2">
                  {entry.scoreSnapshot.left}:{entry.scoreSnapshot.right}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <button
        type="button"
        className="btn btn-outline-secondary text-light w-100 py-2 mb-2"
        onClick={handleUndoAction}
        disabled={logs.length === 0}
      >
        ↩ ОТМЕНИТЬ ДЕЙСТВИЕ
      </button>

      <div className="row g-2">
        <div className="col-6">
          <button
            type="button"
            className="btn btn-outline-secondary text-light w-100 py-2 fw-semibold"
            onClick={handleReset}
          >
            СБРОС
          </button>
        </div>
        <div className="col-6">
          <button
            type="button"
            className="btn btn-success w-100 py-2 fw-semibold"
            onClick={openFinishModal}
          >
            ЗАВЕРШИТЬ
          </button>
        </div>
      </div>

      {/* Попап игрока: активности из community_actions + отдельно ниже кнопка Замена */}
      {activePlayer && (
        <div
          className="modal fade show d-block bg-dark bg-opacity-75"
          role="dialog"
          aria-modal="true"
          onClick={() => setActivePlayer(null)}
        >
          <div
            className="modal-dialog modal-dialog-centered px-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-content bg-dark text-light border border-secondary">
              <div className="modal-header border-secondary">
                <div>
                  <h5 className="modal-title fs-6 fw-bold mb-0">{activePlayer.name}</h5>
                  <div className="small text-secondary">{getTeamName(activePlayer.teamId)}</div>
                </div>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  aria-label="Закрыть"
                  onClick={() => setActivePlayer(null)}
                />
              </div>

              <div className="modal-body">
                {!subMode ? (
                  <>
                    <div className="small text-secondary mb-2">Активности</div>
                    {actionsLoading ? (
                      <div className="small text-secondary py-2">Загрузка...</div>
                    ) : actions.length === 0 ? (
                      <div className="small text-secondary py-2">Нет активностей в сообществе</div>
                    ) : (
                      <div className="d-grid gap-2 mb-3">
                        {actions.map((act) => (
                          <button
                            key={act.id}
                            type="button"
                            className="btn btn-outline-light text-start py-2"
                            onClick={() => handleSelectAction(act)}
                          >
                            {act.title}
                          </button>
                        ))}
                      </div>
                    )}

                    <hr className="border-secondary" />

                    <button
                      type="button"
                      className="btn btn-warning text-dark w-100 py-2 fw-semibold"
                      onClick={() => setSubMode(true)}
                    >
                      ⇄ Замена
                    </button>
                  </>
                ) : (
                  <>
                    <div className="small text-secondary mb-2">
                      Выберите игрока для замены ({activePlayer.name})
                    </div>
                    <div className="d-grid gap-2 mb-3">
                      {benchPlayers.map((candidate) => (
                        <button
                          key={candidate.id}
                          type="button"
                          className="btn btn-outline-info text-start py-2"
                          onClick={() => handleSubstitute(candidate)}
                        >
                          {candidate.name}{" "}
                          <span className="small text-secondary">
                            ({getTeamName(candidate.teamId)})
                          </span>
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline-secondary text-light w-100 py-2"
                      onClick={() => setSubMode(false)}
                    >
                      Назад к активностям
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Попап завершения одиночного матча с редактируемым счётом */}
      {finishModalOpen && (
        <div
          className="modal fade show d-block bg-dark bg-opacity-75"
          role="dialog"
          aria-modal="true"
          onClick={() => !isSubmitting && setFinishModalOpen(false)}
        >
          <div
            className="modal-dialog modal-dialog-centered px-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-content bg-dark text-light border border-secondary">
              <div className="modal-header border-secondary">
                <h5 className="modal-title fs-6 fw-bold mb-0">
                  Завершение матча №{matchNumber}
                </h5>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  aria-label="Закрыть"
                  disabled={isSubmitting}
                  onClick={() => setFinishModalOpen(false)}
                />
              </div>

              <div className="modal-body">
                <div className="small text-secondary mb-3">
                  Счёт подставлен — при необходимости измените и подтвердите завершение.
                </div>

                <div className="row g-2 mb-3">
                  <div className="col-6">
                    <label className="form-label small text-secondary">
                      {getTeamName(leftTeamId)}
                    </label>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      className="form-control form-control-lg bg-dark text-light border-secondary text-center fw-bold"
                      value={finalScoreLeft}
                      onChange={(e) => setFinalScoreLeft(e.target.value)}
                    />
                  </div>
                  <div className="col-6">
                    <label className="form-label small text-secondary">
                      {getTeamName(rightTeamId)}
                    </label>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      className="form-control form-control-lg bg-dark text-light border-secondary text-center fw-bold"
                      value={finalScoreRight}
                      onChange={(e) => setFinalScoreRight(e.target.value)}
                    />
                  </div>
                </div>

                {errorMessage && (
                  <div className="alert alert-danger py-2 small mb-3">{errorMessage}</div>
                )}

                <div className="d-flex gap-2">
                  <button
                    type="button"
                    className="btn btn-outline-secondary text-light flex-fill py-2"
                    disabled={isSubmitting}
                    onClick={() => setFinishModalOpen(false)}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    className="btn btn-success flex-fill py-2 fw-semibold"
                    disabled={isSubmitting}
                    onClick={handleConfirmFinish}
                  >
                    {isSubmitting ? "Сохранение..." : "Подтвердить"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};