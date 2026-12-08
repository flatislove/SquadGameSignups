import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type TeamCode = "K1" | "K2";

export interface MatchPlayer {
  id: string;
  name: string;
  username?: string | null;
  team: TeamCode;
}

export interface ActivityOption {
  id: string;
  label: string;
  deltaK1?: number;
  deltaK2?: number;
}

export interface MatchLogEntry {
  id: string;
  timestamp: string;
  playerId?: string;
  playerName: string;
  team: TeamCode;
  actionLabel: string;
  kind: "activity" | "substitution" | "score";
  scoreSnapshot: { k1: number; k2: number };
}

export interface GameMatchPageProps {
  gameId: string;
  apiBaseUrl?: string;
  onOpenLineups: () => void;
  onBack: () => void;
}

const DEFAULT_ACTIVITIES: ActivityOption[] = [
  { id: "point", label: "Очко", deltaK1: 0, deltaK2: 0 },
  { id: "ace", label: "Подача навылет", deltaK1: 0, deltaK2: 0 },
  { id: "attack", label: "Успешная атака", deltaK1: 0, deltaK2: 0 },
  { id: "block", label: "Блок", deltaK1: 0, deltaK2: 0 },
  { id: "error", label: "Ошибка", deltaK1: 0, deltaK2: 0 },
];

interface AnimatedScoreNumberProps {
  value: number;
  direction: "up" | "down" | "none";
  animTick: number;
}

const AnimatedScoreNumber: React.FC<AnimatedScoreNumberProps> = ({
  value,
  direction,
  animTick,
}) => {
  const numRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (animTick === 0 || direction === "none" || !numRef.current) return;
    const offsetY = direction === "up" ? 16 : -16;
    numRef.current.animate(
      [
        { opacity: 0, transform: `translateY(${offsetY}px) scale(0.85)` },
        { opacity: 1, transform: "translateY(0px) scale(1.12)" },
        { opacity: 1, transform: "translateY(0px) scale(1)" },
      ],
      { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
    );
  }, [value, direction, animTick]);

  return (
    <span ref={numRef} className="d-inline-block fw-bold display-5 lh-1">
      {value}
    </span>
  );
};

interface SwipeTeamScoreCardProps {
  teamLabel: string;
  score: number;
  direction: "up" | "down" | "none";
  animTick: number;
  onSwipeDelta: (delta: number) => void;
}

const SwipeTeamScoreCard: React.FC<SwipeTeamScoreCardProps> = ({
  teamLabel,
  score,
  direction,
  animTick,
  onSwipeDelta,
}) => {
  const startXRef = useRef<number | null>(null);
  const triggeredRef = useRef<boolean>(false);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const SWIPE_THRESHOLD = 28;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    startXRef.current = e.clientX;
    triggeredRef.current = false;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startXRef.current === null || !cardRef.current) return;
    const deltaX = e.clientX - startXRef.current;
    const clamped = Math.max(-32, Math.min(32, deltaX * 0.4));
    cardRef.current.style.transform = `translateX(${clamped}px)`;

    if (!triggeredRef.current && Math.abs(deltaX) >= SWIPE_THRESHOLD) {
      triggeredRef.current = true;
      onSwipeDelta(deltaX > 0 ? 1 : -1);
    }
  };

  const resetPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    startXRef.current = null;
    triggeredRef.current = false;
    if (cardRef.current) {
      cardRef.current.animate(
        [
          { transform: cardRef.current.style.transform || "translateX(0px)" },
          { transform: "translateX(0px)" },
        ],
        { duration: 140, easing: "ease-out", fill: "forwards" }
      );
      cardRef.current.style.transform = "";
    }
  };

  return (
    <div
      ref={cardRef}
      role="group"
      aria-label={`Счёт ${teamLabel}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={resetPointer}
      onPointerCancel={resetPointer}
      className="card bg-dark text-light border border-secondary flex-fill text-center p-2 user-select-none"
    >
      <div className="small text-secondary fw-semibold mb-1">{teamLabel}</div>
      <AnimatedScoreNumber value={score} direction={direction} animTick={animTick} />
      <div className="small text-secondary mt-1">← −1 / +1 →</div>
    </div>
  );
};

export const GameMatchPage: React.FC<GameMatchPageProps> = ({
  gameId,
  apiBaseUrl = "",
  onOpenLineups,
  onBack,
}) => {
  const [matchNumber, setMatchNumber] = useState<number>(1);
  const [scoreK1, setScoreK1] = useState<number>(0);
  const [scoreK2, setScoreK2] = useState<number>(0);
  const [animK1, setAnimK1] = useState<{ dir: "up" | "down" | "none"; tick: number }>({
    dir: "none",
    tick: 0,
  });
  const [animK2, setAnimK2] = useState<{ dir: "up" | "down" | "none"; tick: number }>({
    dir: "none",
    tick: 0,
  });

  const [selectedTeam, setSelectedTeam] = useState<TeamCode>("K1");
  const [players, setPlayers] = useState<MatchPlayer[]>([
    { id: "p1", name: "Влад В.", username: "@uladzislau_v", team: "K1" },
    { id: "p2", name: "Игрок 2", username: null, team: "K1" },
    { id: "p3", name: "Игрок 3", username: null, team: "K2" },
    { id: "p4", name: "Игрок 4", username: null, team: "K2" },
  ]);

  const [logs, setLogs] = useState<MatchLogEntry[]>([]);
  const [activePlayer, setActivePlayer] = useState<MatchPlayer | null>(null);
  const [subMode, setSubMode] = useState<boolean>(false);

  const [finishModalOpen, setFinishModalOpen] = useState<boolean>(false);
  const [finalScoreK1, setFinalScoreK1] = useState<string>("0");
  const [finalScoreK2, setFinalScoreK2] = useState<string>("0");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const visiblePlayers = useMemo(
    () => players.filter((p) => p.team === selectedTeam),
    [players, selectedTeam]
  );

  const benchPlayers = useMemo(
    () => (activePlayer ? players.filter((p) => p.id !== activePlayer.id) : []),
    [players, activePlayer]
  );

  const formatNow = () =>
    new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

  const handleSwipeDelta = useCallback(
    (team: TeamCode, delta: number) => {
      setErrorMessage(null);
      if (team === "K1") {
        setScoreK1((prev) => {
          const next = Math.max(0, prev + delta);
          if (next !== prev) {
            setAnimK1((a) => ({ dir: next > prev ? "up" : "down", tick: a.tick + 1 }));
            setLogs((old) => [
              {
                id: crypto.randomUUID(),
                timestamp: formatNow(),
                playerName: "Счёт K1",
                team: "K1",
                actionLabel: delta > 0 ? `+1 (${prev} → ${next})` : `−1 (${prev} → ${next})`,
                kind: "score",
                scoreSnapshot: { k1: next, k2: scoreK2 },
              },
              ...old,
            ]);
          }
          return next;
        });
      } else {
        setScoreK2((prev) => {
          const next = Math.max(0, prev + delta);
          if (next !== prev) {
            setAnimK2((a) => ({ dir: next > prev ? "up" : "down", tick: a.tick + 1 }));
            setLogs((old) => [
              {
                id: crypto.randomUUID(),
                timestamp: formatNow(),
                playerName: "Счёт K2",
                team: "K2",
                actionLabel: delta > 0 ? `+1 (${prev} → ${next})` : `−1 (${prev} → ${next})`,
                kind: "score",
                scoreSnapshot: { k1: scoreK1, k2: next },
              },
              ...old,
            ]);
          }
          return next;
        });
      }
    },
    [scoreK1, scoreK2]
  );

  const handleSelectActivity = (activity: ActivityOption) => {
    if (!activePlayer) return;
    const nextK1 = Math.max(0, scoreK1 + (activity.deltaK1 ?? 0));
    const nextK2 = Math.max(0, scoreK2 + (activity.deltaK2 ?? 0));

    if (nextK1 !== scoreK1) {
      setScoreK1(nextK1);
      setAnimK1((a) => ({ dir: nextK1 > scoreK1 ? "up" : "down", tick: a.tick + 1 }));
    }
    if (nextK2 !== scoreK2) {
      setScoreK2(nextK2);
      setAnimK2((a) => ({ dir: nextK2 > scoreK2 ? "up" : "down", tick: a.tick + 1 }));
    }

    setLogs((old) => [
      {
        id: crypto.randomUUID(),
        timestamp: formatNow(),
        playerId: activePlayer.id,
        playerName: activePlayer.name,
        team: activePlayer.team,
        actionLabel: activity.label,
        kind: "activity",
        scoreSnapshot: { k1: nextK1, k2: nextK2 },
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
        if (p.id === outgoing.id) return { ...p, team: replacement.team };
        if (p.id === replacement.id) return { ...p, team: outgoing.team };
        return p;
      })
    );

    setLogs((old) => [
      {
        id: crypto.randomUUID(),
        timestamp: formatNow(),
        playerId: outgoing.id,
        playerName: outgoing.name,
        team: outgoing.team,
        actionLabel: `Замена: ${outgoing.name} ↔ ${replacement.name}`,
        kind: "substitution",
        scoreSnapshot: { k1: scoreK1, k2: scoreK2 },
      },
      ...old,
    ]);

    setActivePlayer(null);
    setSubMode(false);
  };

  const handleUndoAction = () => {
    const [last, ...rest] = logs;
    if (!last) return;
    setLogs(rest);
    setScoreK1(last.scoreSnapshot.k1);
    setScoreK2(last.scoreSnapshot.k2);
  };

  const handleReset = () => {
    setScoreK1(0);
    setScoreK2(0);
    setLogs([]);
    setErrorMessage(null);
    setAnimK1((a) => ({ dir: "none", tick: a.tick + 1 }));
    setAnimK2((a) => ({ dir: "none", tick: a.tick + 1 }));
  };

  const openFinishModal = () => {
    setErrorMessage(null);
    setFinalScoreK1(String(scoreK1));
    setFinalScoreK2(String(scoreK2));
    setFinishModalOpen(true);
  };

  const handleConfirmFinish = async () => {
    const parsedK1 = Number.parseInt(finalScoreK1, 10);
    const parsedK2 = Number.parseInt(finalScoreK2, 10);

    if (Number.isNaN(parsedK1) || Number.isNaN(parsedK2) || parsedK1 < 0 || parsedK2 < 0) {
      setErrorMessage("Введите корректный счёт (0 или выше) для обеих команд.");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const normalizedBase = apiBaseUrl.replace(/\/+$/, "");
      const endpoint = `${normalizedBase}/games/${gameId}/matches/complete`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          match_number: matchNumber,
          score_k1: parsedK1,
          score_k2: parsedK2,
          events: logs,
        }),
      });
      if (!res.ok) {
        throw new Error("Request failed");
      }

      setFinishModalOpen(false);
      setMatchNumber((n) => n + 1);
      setScoreK1(0);
      setScoreK2(0);
      setLogs([]);
      setAnimK1((a) => ({ dir: "none", tick: a.tick + 1 }));
      setAnimK2((a) => ({ dir: "none", tick: a.tick + 1 }));
    } catch {
      setErrorMessage("Не удалось сохранить завершение матча.");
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

      <div className="d-flex align-items-stretch gap-2 mb-3">
        <SwipeTeamScoreCard
          teamLabel="K1"
          score={scoreK1}
          direction={animK1.dir}
          animTick={animK1.tick}
          onSwipeDelta={(delta) => handleSwipeDelta("K1", delta)}
        />
        <div className="d-flex align-items-center fw-bold fs-3 text-secondary px-1">:</div>
        <SwipeTeamScoreCard
          teamLabel="K2"
          score={scoreK2}
          direction={animK2.dir}
          animTick={animK2.tick}
          onSwipeDelta={(delta) => handleSwipeDelta("K2", delta)}
        />
      </div>

      <div className="row g-2 mb-3">
        <div className="col-6">
          <button
            type="button"
            className={`btn w-100 py-2 fw-semibold ${
              selectedTeam === "K1" ? "btn-primary" : "btn-outline-secondary text-light"
            }`}
            onClick={() => setSelectedTeam("K1")}
          >
            K1
          </button>
        </div>
        <div className="col-6">
          <button
            type="button"
            className={`btn w-100 py-2 fw-semibold ${
              selectedTeam === "K2" ? "btn-primary" : "btn-outline-secondary text-light"
            }`}
            onClick={() => setSelectedTeam("K2")}
          >
            K2
          </button>
        </div>
      </div>

      <div className="d-grid gap-2 mb-3">
        {visiblePlayers.map((player) => (
          <button
            key={player.id}
            type="button"
            className="btn btn-primary text-start py-2 px-3"
            onClick={() => {
              setSubMode(false);
              setActivePlayer(player);
            }}
          >
            <div className="fw-semibold">{player.name}</div>
            {player.username && <div className="small opacity-75">{player.username}</div>}
          </button>
        ))}
      </div>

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
                  <strong className="me-1">[{entry.team}]</strong>
                  <span>{entry.playerName}:</span> {entry.actionLabel}
                </span>
                <span className="badge text-bg-info ms-2">
                  {entry.scoreSnapshot.k1}:{entry.scoreSnapshot.k2}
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
                  <div className="small text-secondary">Команда {activePlayer.team}</div>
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
                    <div className="d-grid gap-2 mb-3">
                      {DEFAULT_ACTIVITIES.map((act) => (
                        <button
                          key={act.id}
                          type="button"
                          className="btn btn-outline-light text-start py-2"
                          onClick={() => handleSelectActivity(act)}
                        >
                          {act.label}
                        </button>
                      ))}
                    </div>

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
                          <span className="small text-secondary">({candidate.team})</span>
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
                  Счёт подставлен автоматически — при необходимости отредактируйте и подтвердите.
                </div>

                <div className="row g-2 mb-3">
                  <div className="col-6">
                    <label className="form-label small text-secondary">K1</label>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      className="form-control form-control-lg bg-dark text-light border-secondary text-center fw-bold"
                      value={finalScoreK1}
                      onChange={(e) => setFinalScoreK1(e.target.value)}
                    />
                  </div>
                  <div className="col-6">
                    <label className="form-label small text-secondary">K2</label>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      className="form-control form-control-lg bg-dark text-light border-secondary text-center fw-bold"
                      value={finalScoreK2}
                      onChange={(e) => setFinalScoreK2(e.target.value)}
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