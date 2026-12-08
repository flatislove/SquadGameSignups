import React, { useCallback, useEffect, useMemo, useState } from "react";
import { getSessionToken } from "../features/auth/session-store";
import {
  createSubstitution,
  deleteGameActionLog,
  fetchMatchWorkspace,
  recordGameAction,
  saveMatchResult,
  type MatchWorkspaceResponse,
} from "../features/match-tracker/match-tracker.api";
import { MatchModals } from "./MatchModals";
import {
  buildPlayersFromWorkspace,
  isUuid,
  type CommunityActionItem,
  type GameMatchPageProps,
  type MatchLogEntry,
  type MatchPlayer,
  type MatchTeam,
} from "./matchPage.types";
import { MatchPlayersAndLogSection } from "./MatchPlayersAndLogSection";
import { MatchScoreboardSection, type ScoreAnimState } from "./MatchScoreboardSection";

export type {
  CommunityActionItem,
  GameMatchPageProps,
  MatchLogEntry,
  MatchPlayer,
  MatchTeam,
} from "./matchPage.types";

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
  const [workspace, setWorkspace] = useState<MatchWorkspaceResponse | undefined>(
    initialWorkspace
  );

  useEffect(() => {
    if (initialWorkspace) {
      setWorkspace(initialWorkspace);
    }
  }, [initialWorkspace]);

  const finishedMatchesCount = useMemo(
    () =>
      (workspace?.matches ?? []).filter((m) => m.match_status === "finished")
        .length,
    [workspace]
  );
  const liveMatch = useMemo(
    () =>
      (workspace?.matches ?? []).find((m) => m.match_status !== "finished") ??
      null,
    [workspace]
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
  const [animLeft, setAnimLeft] = useState<ScoreAnimState>({
    dir: "none",
    tick: 0,
  });
  const [animRight, setAnimRight] = useState<ScoreAnimState>({
    dir: "none",
    tick: 0,
  });

  const [fetchedTeams, setFetchedTeams] = useState<MatchTeam[]>([]);
  const [fetchedPlayers, setFetchedPlayers] = useState<MatchPlayer[]>([]);

  useEffect(() => {
    let cancelled = false;
    const loadWorkspaceIfNeeded = async () => {
      if (initialTeams && initialTeams.length > 0 && initialPlayers) {
        return;
      }
      try {
        const base = apiBaseUrl.replace(/\/+$/, "");
        const ws = await fetchMatchWorkspace(gameId, { apiBaseUrl: base });
        if (cancelled) return;
        setWorkspace(ws);
        setFetchedTeams(
          (ws.teams ?? []).map((t) => ({ id: t.id, name: t.name }))
        );
        setFetchedPlayers(buildPlayersFromWorkspace(ws));
      } catch {
        // Ошибка загрузки рабочего пространства
      }
    };
    void loadWorkspaceIfNeeded();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, gameId, initialPlayers, initialTeams]);

  const teams = useMemo<MatchTeam[]>(() => {
    if (initialTeams && initialTeams.length > 0) return initialTeams;
    if (workspace && workspace.teams.length > 0) {
      return workspace.teams.map((t) => ({ id: t.id, name: t.name }));
    }
    return fetchedTeams;
  }, [fetchedTeams, initialTeams, workspace]);

  const [leftTeamId, setLeftTeamId] = useState<string>(() => teams[0]?.id ?? "");
  const [rightTeamId, setRightTeamId] = useState<string>(
    () => teams[1]?.id ?? teams[0]?.id ?? ""
  );

  const [players, setPlayers] = useState<MatchPlayer[]>(() => {
    if (initialPlayers) return initialPlayers;
    if (workspace && workspace.teams.length > 0) {
      return buildPlayersFromWorkspace(workspace);
    }
    return fetchedPlayers;
  });

  useEffect(() => {
    if (initialPlayers) {
      setPlayers(initialPlayers);
    } else if (fetchedPlayers.length > 0) {
      setPlayers(fetchedPlayers);
    }
  }, [fetchedPlayers, initialPlayers]);

  useEffect(() => {
    if (teams.length === 0) {
      setLeftTeamId("");
      setRightTeamId("");
      return;
    }
    setLeftTeamId((prev) => (teams.some((t) => t.id === prev) ? prev : teams[0].id));
    setRightTeamId((prev) =>
      teams.some((t) => t.id === prev) ? prev : (teams[1] ?? teams[0]).id
    );
  }, [teams]);

  const [actions, setActions] = useState<CommunityActionItem[]>(
    () => workspace?.actions ?? []
  );
  const [actionsLoading, setActionsLoading] = useState<boolean>(false);

  const [logs, setLogs] = useState<MatchLogEntry[]>([]);
  const [activePlayer, setActivePlayer] = useState<MatchPlayer | null>(null);
  const [subMode, setSubMode] = useState<boolean>(false);

  const [finishModalOpen, setFinishModalOpen] = useState<boolean>(false);
  const [finalScoreLeft, setFinalScoreLeft] = useState<string>("0");
  const [finalScoreRight, setFinalScoreRight] = useState<string>("0");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isUndoing, setIsUndoing] = useState<boolean>(false);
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
          if (!cancelled && !workspace?.actions?.length) setActions([]);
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
        if (!cancelled && !workspace?.actions?.length) setActions([]);
      } finally {
        if (!cancelled) setActionsLoading(false);
      }
    };
    void loadActions();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, authHeaders, communityId, workspace?.actions?.length]);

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
          setAnimLeft((a) => ({
            dir: next > prev ? "up" : "down",
            tick: a.tick + 1,
          }));
        }
        return next;
      });
    } else {
      setScoreRight((prev) => {
        const next = Math.max(0, prev + delta);
        if (next !== prev) {
          setAnimRight((a) => ({
            dir: next > prev ? "up" : "down",
            tick: a.tick + 1,
          }));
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
      setAnimLeft((a) => ({
        dir: nextLeft > scoreLeft ? "up" : "down",
        tick: a.tick + 1,
      }));
    }
    if (nextRight !== scoreRight) {
      setScoreRight(nextRight);
      setAnimRight((a) => ({
        dir: nextRight > scoreRight ? "up" : "down",
        tick: a.tick + 1,
      }));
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
    setIsUndoing(true);
    setErrorMessage(null);
    try {
      const [lastLocal, ...restLocal] = logs;
      if (lastLocal) {
        setLogs(restLocal);
        setScoreLeft(lastLocal.scoreSnapshot.left);
        setScoreRight(lastLocal.scoreSnapshot.right);

        if (lastLocal.serverLogId && isUuid(lastLocal.serverLogId)) {
          await deleteGameActionLog(gameId, lastLocal.serverLogId, { apiBaseUrl });
        }
        return;
      }

      const base = apiBaseUrl.replace(/\/+$/, "");
      const ws = await fetchMatchWorkspace(gameId, { apiBaseUrl: base });
      setWorkspace(ws);
      const latestDbLog = ws.action_logs?.[0];
      if (!latestDbLog) {
        setErrorMessage("В базе нет действий этой игры для удаления.");
        return;
      }

      await deleteGameActionLog(gameId, latestDbLog.id, { apiBaseUrl: base });
      const prevLeft = Number(latestDbLog.details?.score_left);
      const prevRight = Number(latestDbLog.details?.score_right);
      if (Number.isFinite(prevLeft)) setScoreLeft(Math.max(0, prevLeft));
      if (Number.isFinite(prevRight)) setScoreRight(Math.max(0, prevRight));
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Не удалось удалить последнее действие из базы"
      );
    } finally {
      setIsUndoing(false);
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

    if (
      Number.isNaN(parsedLeft) ||
      Number.isNaN(parsedRight) ||
      parsedLeft < 0 ||
      parsedRight < 0
    ) {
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

      <MatchScoreboardSection
        teams={teams}
        leftTeamId={leftTeamId}
        rightTeamId={rightTeamId}
        scoreLeft={scoreLeft}
        scoreRight={scoreRight}
        animLeft={animLeft}
        animRight={animRight}
        getTeamName={getTeamName}
        onChangeLeftTeam={setLeftTeamId}
        onChangeRightTeam={setRightTeamId}
        onSwipeDelta={handleSwipeSide}
      />

      <MatchPlayersAndLogSection
        leftPlayers={leftPlayers}
        rightPlayers={rightPlayers}
        logs={logs}
        isUndoing={isUndoing}
        onSelectPlayer={(player) => {
          setSubMode(false);
          setActivePlayer(player);
        }}
        onUndoAction={() => void handleUndoAction()}
        onReset={handleReset}
        onOpenFinishModal={openFinishModal}
      />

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