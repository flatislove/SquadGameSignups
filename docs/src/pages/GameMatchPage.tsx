import React, { useCallback, useEffect, useMemo, useState } from "react";
import { getSessionToken } from "../features/auth/session-store";
import {
  createSubstitution,
  deleteGameActionLog,
  recordGameAction,
  saveMatchResult,
  type MatchWorkspaceResponse,
} from "../features/match-tracker/match-tracker.api";
import { MatchModals } from "./MatchModals";
import { SwipeDigitZone } from "./SwipeDigitZone";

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
  points?: number;
  deltaLeft?: number;
  deltaRight?: number;
}

export interface MatchLogEntry {
  id: string;
  serverLogId?: string;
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
  initialWorkspace?: MatchWorkspaceResponse;
  onOpenLineups: () => void;
  onBack: () => void;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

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
  initialWorkspace,
  onOpenLineups,
  onBack,
}) => {
  const finishedMatchesCount = useMemo(
    () =>
      (initialWorkspace?.matches ?? []).filter((m) => m.match_status === "finished")
        .length,
    [initialWorkspace]
  );
  const liveMatch = useMemo(
    () =>
      (initialWorkspace?.matches ?? []).find((m) => m.match_status !== "finished") ??
      null,
    [initialWorkspace]
  );

  const [matchNumber, setMatchNumber] = useState<number>(
    () => liveMatch?.match_order ?? finishedMatchesCount + 1
  );
  const [activeMatchId, setActiveMatchId] = useState<string | null>(
    () => liveMatch?.id ?? null
  );
  const [scoreLeft, setScoreLeft] = useState<number>(
    () => liveMatch?.team_a_score ?? 0
  );
  const [scoreRight, setScoreRight] = useState<number>(
    () => liveMatch?.team_b_score ?? 0
  );
  const [animLeft, setAnimLeft] = useState<{ dir: "up" | "down" | "none"; tick: number }>({
    dir: "none",
    tick: 0,
  });
  const [animRight, setAnimRight] = useState<{ dir: "up" | "down" | "none"; tick: number }>({
    dir: "none",
    tick: 0,
  });

  const teams = useMemo<MatchTeam[]>(() => {
    if (initialTeams && initialTeams.length > 0) return initialTeams;
    if (initialWorkspace && initialWorkspace.teams.length > 0) {
      return initialWorkspace.teams.map((t) => ({ id: t.id, name: t.name }));
    }
    return DEFAULT_TEAMS;
  }, [initialTeams, initialWorkspace]);

  const [leftTeamId, setLeftTeamId] = useState<string>(() => teams[0]?.id ?? "t1");
  const [rightTeamId, setRightTeamId] = useState<string>(
    () => teams[1]?.id ?? teams[0]?.id ?? "t2"
  );

  const [players, setPlayers] = useState<MatchPlayer[]>(() => {
    if (initialPlayers && initialPlayers.length > 0) return initialPlayers;
    if (initialWorkspace && initialWorkspace.teams.length > 0) {
      const signupMap = new Map(
        initialWorkspace.signups.map((s) => [
          s.player_id,
          { name: s.name, username: s.telegram_username ?? null },
        ])
      );
      const list: MatchPlayer[] = [];
      for (const t of initialWorkspace.teams) {
        for (const pid of t.player_ids) {
          const info = signupMap.get(pid);
          list.push({
            id: pid,
            name: info?.name ?? pid.slice(0, 8),
            username: info?.username ?? null,
            teamId: t.id,
          });
        }
      }
      if (list.length > 0) return list;
    }
    return DEFAULT_PLAYERS;
  });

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

  const [actions, setActions] = useState<CommunityActionItem[]>(
    () => initialWorkspace?.actions ?? []
  );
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
          if (!cancelled && !initialWorkspace?.actions?.length) setActions([]);
          return;
        }
        const data = await res.json();
        const list = Array.isArray(data) ? data : data?.items ?? [];
        if (!cancelled) {
          setActions(
            list.map((item: Record<string, unknown>, idx: number) => ({
              id: String(item.id ?? item.action_id ?? idx),
              title: String(item.title ?? item.name ?? item.label ?? ""),
              points: Number(item.points ?? 0) || 0,
              deltaLeft: Number(item.delta_left ?? item.deltaLeft ?? 0) || 0,
              deltaRight: Number(item.delta_right ?? item.deltaRight ?? 0) || 0,
            }))
          );
        }
      } catch {
        if (!cancelled && !initialWorkspace?.actions?.length) setActions([]);
      } finally {
        if (!cancelled) setActionsLoading(false);
      }
    };
    void loadActions();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, authHeaders, communityId, initialWorkspace]);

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

  const handleSelectAction = async (action: CommunityActionItem) => {
    if (!activePlayer) return;
    const player = activePlayer;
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

    const localId = crypto.randomUUID();
    const teamName = getTeamName(player.teamId);

    setLogs((old) => [
      {
        id: localId,
        timestamp: formatNow(),
        playerId: player.id,
        playerName: player.name,
        teamId: player.teamId,
        teamName,
        actionId: action.id,
        actionTitle: action.title,
        kind: "activity",
        scoreSnapshot: { left: nextLeft, right: nextRight },
      },
      ...old,
    ]);

    setActivePlayer(null);
    setSubMode(false);

    if (isUuid(action.id)) {
      try {
        const savedLog = await recordGameAction(
          gameId,
          {
            match_id: activeMatchId && isUuid(activeMatchId) ? activeMatchId : undefined,
            action_id: action.id,
            player_id: isUuid(player.id) ? player.id : undefined,
            details: {
              match_number: matchNumber,
              team_id: player.teamId,
              team_name: teamName,
              action_title: action.title,
              score_left: nextLeft,
              score_right: nextRight,
            },
          },
          { apiBaseUrl }
        );
        setLogs((old) =>
          old.map((entry) =>
            entry.id === localId ? { ...entry, serverLogId: savedLog.id } : entry
          )
        );
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : "Не удалось сохранить действие в БД"
        );
      }
    }
  };

  const handleSubstitute = async (replacement: MatchPlayer) => {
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

    if (isUuid(outgoing.teamId) && isUuid(outgoing.id) && isUuid(replacement.id)) {
      try {
        const createdSub = await createSubstitution(
          gameId,
          {
            match_id: activeMatchId && isUuid(activeMatchId) ? activeMatchId : undefined,
            match_order: matchNumber,
            team_id: outgoing.teamId,
            set_number: 1,
            outgoing_player_id: outgoing.id,
            incoming_player_id: replacement.id,
            played_full_set: false,
            credit_player_id: outgoing.id,
          },
          { apiBaseUrl }
        );
        if (createdSub.match_id) {
          setActiveMatchId(createdSub.match_id);
        }
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : "Не удалось сохранить замену в БД"
        );
      }
    }
  };

  const handleUndoAction = async () => {
    const [last, ...rest] = logs;
    if (!last) return;
    setLogs(rest);
    setScoreLeft(last.scoreSnapshot.left);
    setScoreRight(last.scoreSnapshot.right);

    if (last.serverLogId && isUuid(last.serverLogId)) {
      try {
        await deleteGameActionLog(gameId, last.serverLogId, { apiBaseUrl });
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : "Не удалось удалить запись действия в БД"
        );
      }
    }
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

    if (!isUuid(leftTeamId) || !isUuid(rightTeamId) || leftTeamId === rightTeamId) {
      setErrorMessage("Выберите две разные сохранённые команды слева и справа.");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await saveMatchResult(
        gameId,
        {
          match_id: activeMatchId && isUuid(activeMatchId) ? activeMatchId : undefined,
          team_a_id: leftTeamId,
          team_b_id: rightTeamId,
          match_order: matchNumber,
          set_number: 1,
          team_a_score: parsedLeft,
          team_b_score: parsedRight,
          match_status: "finished",
        },
        { apiBaseUrl }
      );

      setFinishModalOpen(false);
      setActiveMatchId(null);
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

      {errorMessage && !finishModalOpen && (
        <div className="alert alert-danger py-2 small mb-3">{errorMessage}</div>
      )}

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
        onClick={() => void handleUndoAction()}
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

      <MatchModals
        activePlayer={activePlayer}
        subMode={subMode}
        actions={actions}
        actionsLoading={actionsLoading}
        benchPlayers={benchPlayers}
        getTeamName={getTeamName}
        onClosePlayerModal={() => setActivePlayer(null)}
        onEnterSubMode={() => setSubMode(true)}
        onExitSubMode={() => setSubMode(false)}
        onSelectAction={(act) => void handleSelectAction(act)}
        onSubstitute={(candidate) => void handleSubstitute(candidate)}
        finishModalOpen={finishModalOpen}
        matchNumber={matchNumber}
        leftTeamId={leftTeamId}
        rightTeamId={rightTeamId}
        finalScoreLeft={finalScoreLeft}
        finalScoreRight={finalScoreRight}
        isSubmitting={isSubmitting}
        errorMessage={errorMessage}
        onChangeFinalScoreLeft={setFinalScoreLeft}
        onChangeFinalScoreRight={setFinalScoreRight}
        onCloseFinishModal={() => setFinishModalOpen(false)}
        onConfirmFinish={() => void handleConfirmFinish()}
      />
    </div>
  );
};