import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSessionToken } from "../features/auth/session-store";
import {
  createSubstitution,
  deleteGameActionLog,
  fetchMatchWorkspace,
  recordGameAction,
  saveMatchResult,
  type MatchWorkspaceResponse,
} from "../features/match-tracker/match-tracker.api";
import {
  buildPlayersFromWorkspace,
  isUuid,
  mapWorkspaceLogsForMatch,
  type CommunityActionItem,
  type GameMatchPageProps,
  type MatchLogEntry,
  type MatchPlayer,
  type MatchTeam,
} from "./matchPage.types";
import type { ScoreAnimState } from "./MatchScoreboardSection";

export function useMatchTrackerController({
  gameId,
  communityId,
  apiBaseUrl = "",
  token,
  initialTeams,
  initialPlayers,
  initialWorkspace,
}: Pick<
  GameMatchPageProps,
  | "gameId"
  | "communityId"
  | "apiBaseUrl"
  | "token"
  | "initialTeams"
  | "initialPlayers"
  | "initialWorkspace"
>) {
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
  const [logs, setLogs] = useState<MatchLogEntry[]>(() =>
    workspace
      ? mapWorkspaceLogsForMatch(
          workspace,
          liveMatch?.id ?? null,
          liveMatch?.team_a_score ?? 0,
          liveMatch?.team_b_score ?? 0
        )
      : []
  );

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

        const finishedCount = (ws.matches ?? []).filter(
          (m) => m.match_status === "finished"
        ).length;
        const openMatch =
          (ws.matches ?? []).find((m) => m.match_status !== "finished") ?? null;

        if (openMatch) {
          setActiveMatchId(openMatch.id);
          setMatchNumber(openMatch.match_order);
          setScoreLeft(openMatch.team_a_score);
          setScoreRight(openMatch.team_b_score);
          setLogs(
            mapWorkspaceLogsForMatch(
              ws,
              openMatch.id,
              openMatch.team_a_score,
              openMatch.team_b_score
            )
          );
        } else {
          setActiveMatchId(null);
          setMatchNumber(finishedCount + 1);
          setScoreLeft(0);
          setScoreRight(0);
          setLogs([]);
        }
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

  const [leftTeamId, setLeftTeamId] = useState<string>(() => {
    if (liveMatch?.team_a_id && isUuid(liveMatch.team_a_id)) {
      return liveMatch.team_a_id;
    }
    return teams[0]?.id ?? "";
  });
  const [rightTeamId, setRightTeamId] = useState<string>(() => {
    if (liveMatch?.team_b_id && isUuid(liveMatch.team_b_id)) {
      return liveMatch.team_b_id;
    }
    return teams[1]?.id ?? teams[0]?.id ?? "";
  });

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
    setLeftTeamId((prev) =>
      teams.some((t) => t.id === prev) ? prev : teams[0].id
    );
    setRightTeamId((prev) =>
      teams.some((t) => t.id === prev) ? prev : (teams[1] ?? teams[0]).id
    );
  }, [teams]);

  const [actions, setActions] = useState<CommunityActionItem[]>(
    () => workspace?.actions ?? []
  );
  const [actionsLoading, setActionsLoading] = useState<boolean>(false);

  const [activePlayer, setActivePlayer] = useState<MatchPlayer | null>(null);
  const [subMode, setSubMode] = useState<boolean>(false);

  const [finishModalOpen, setFinishModalOpen] = useState<boolean>(false);
  const [finalScoreLeft, setFinalScoreLeft] = useState<string>("0");
  const [finalScoreRight, setFinalScoreRight] = useState<string>("0");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isUndoing, setIsUndoing] = useState<boolean>(false);
  const [liveSyncCount, setLiveSyncCount] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isSyncingLiveMatch = liveSyncCount > 0;
  const syncQueueRef = useRef<Promise<string | null>>(Promise.resolve(null));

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

  const resolvePairTeamIds = useCallback(
    (overrideLeft?: string, overrideRight?: string): [string, string] | null => {
      const candidateLeft = overrideLeft || leftTeamId;
      const candidateRight = overrideRight || rightTeamId;
      const validIds = teams.map((t) => t.id).filter((id) => isUuid(id));

      let resolvedLeft = isUuid(candidateLeft)
        ? candidateLeft
        : (validIds[0] ?? "");
      let resolvedRight = isUuid(candidateRight)
        ? candidateRight
        : (validIds.find((id) => id !== resolvedLeft) ?? "");

      if (!resolvedLeft || !resolvedRight || resolvedLeft === resolvedRight) {
        const pair = validIds.slice(0, 2);
        if (pair.length < 2) return null;
        resolvedLeft = pair[0];
        resolvedRight = pair[1];
      }
      return [resolvedLeft, resolvedRight];
    },
    [leftTeamId, rightTeamId, teams]
  );

  const ensureLiveMatchId = useCallback(
    async (params: {
      nextLeft: number;
      nextRight: number;
      overrideLeftTeamId?: string;
      overrideRightTeamId?: string;
      knownMatchId?: string | null;
    }): Promise<string | null> => {
      const pair = resolvePairTeamIds(
        params.overrideLeftTeamId,
        params.overrideRightTeamId
      );
      if (!pair) return params.knownMatchId ?? activeMatchId;

      const [teamAId, teamBId] = pair;
      const runTask = async (): Promise<string | null> => {
        const targetId = params.knownMatchId ?? activeMatchId;
        setLiveSyncCount((c) => c + 1);
        try {
          const saved = await saveMatchResult(
            gameId,
            {
              match_id: targetId && isUuid(targetId) ? targetId : undefined,
              team_a_id: teamAId,
              team_b_id: teamBId,
              match_order: matchNumber,
              set_number: 1,
              team_a_score: Math.max(0, params.nextLeft),
              team_b_score: Math.max(0, params.nextRight),
              match_status: "live",
            },
            { apiBaseUrl }
          );
          if (saved?.id && saved.id !== activeMatchId) {
            setActiveMatchId(saved.id);
          }
          return saved?.id ?? targetId ?? null;
        } finally {
          setLiveSyncCount((c) => Math.max(0, c - 1));
        }
      };

      const chained = syncQueueRef.current.then(runTask, runTask);
      syncQueueRef.current = chained.catch(() => null);
      return chained;
    },
    [activeMatchId, apiBaseUrl, gameId, matchNumber, resolvePairTeamIds]
  );

  const handleChangeLeftTeam = useCallback(
    (nextLeftTeamId: string) => {
      setLeftTeamId(nextLeftTeamId);
      if (activeMatchId && isUuid(activeMatchId)) {
        void ensureLiveMatchId({
          nextLeft: scoreLeft,
          nextRight: scoreRight,
          overrideLeftTeamId: nextLeftTeamId,
          knownMatchId: activeMatchId,
        });
      }
    },
    [activeMatchId, ensureLiveMatchId, scoreLeft, scoreRight]
  );

  const handleChangeRightTeam = useCallback(
    (nextRightTeamId: string) => {
      setRightTeamId(nextRightTeamId);
      if (activeMatchId && isUuid(activeMatchId)) {
        void ensureLiveMatchId({
          nextLeft: scoreLeft,
          nextRight: scoreRight,
          overrideRightTeamId: nextRightTeamId,
          knownMatchId: activeMatchId,
        });
      }
    },
    [activeMatchId, ensureLiveMatchId, scoreLeft, scoreRight]
  );

  const handleSwipeSide = useCallback(
    (side: "left" | "right", delta: number) => {
      setErrorMessage(null);
      if (side === "left") {
        setScoreLeft((prev) => {
          const next = Math.max(0, prev + delta);
          if (next !== prev) {
            setAnimLeft((a) => ({
              dir: next > prev ? "up" : "down",
              tick: a.tick + 1,
            }));
            void ensureLiveMatchId({
              nextLeft: next,
              nextRight: scoreRight,
            }).catch((err) => {
              setErrorMessage(
                err instanceof Error
                  ? err.message
                  : "Не удалось обновить лайв-матч"
              );
            });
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
            void ensureLiveMatchId({
              nextLeft: scoreLeft,
              nextRight: next,
            }).catch((err) => {
              setErrorMessage(
                err instanceof Error
                  ? err.message
                  : "Не удалось обновить лайв-матч"
              );
            });
          }
          return next;
        });
      }
    },
    [ensureLiveMatchId, scoreLeft, scoreRight]
  );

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
        timestamp: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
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
        const resolvedMatchId = await ensureLiveMatchId({
          nextLeft,
          nextRight,
        });
        const savedLog = await recordGameAction(
          gameId,
          {
            match_id:
              resolvedMatchId && isUuid(resolvedMatchId)
                ? resolvedMatchId
                : undefined,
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

    if (
      isUuid(outgoing.teamId) &&
      isUuid(outgoing.id) &&
      isUuid(replacement.id)
    ) {
      try {
        const resolvedMatchId = await ensureLiveMatchId({
          nextLeft: scoreLeft,
          nextRight: scoreRight,
        });
        const createdSub = await createSubstitution(
          gameId,
          {
            match_id:
              resolvedMatchId && isUuid(resolvedMatchId)
                ? resolvedMatchId
                : undefined,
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
      const base = apiBaseUrl.replace(/\/+$/, "");
      const [lastLocal, ...restLocal] = logs;

      if (lastLocal) {
        if (lastLocal.serverLogId && isUuid(lastLocal.serverLogId)) {
          await deleteGameActionLog(gameId, lastLocal.serverLogId, {
            apiBaseUrl: base,
          });
        } else if (activeMatchId && isUuid(activeMatchId)) {
          const ws = await fetchMatchWorkspace(gameId, { apiBaseUrl: base });
          setWorkspace(ws);
          const matchActions = (ws.action_logs ?? []).filter(
            (entry) => entry.match_id === activeMatchId
          );
          if (matchActions[0]) {
            await deleteGameActionLog(gameId, matchActions[0].id, {
              apiBaseUrl: base,
            });
          }
        }
        setLogs(restLocal);
        setScoreLeft(lastLocal.scoreSnapshot.left);
        setScoreRight(lastLocal.scoreSnapshot.right);

        if (activeMatchId && isUuid(activeMatchId)) {
          await ensureLiveMatchId({
            nextLeft: lastLocal.scoreSnapshot.left,
            nextRight: lastLocal.scoreSnapshot.right,
            knownMatchId: activeMatchId,
          });
        }
        return;
      }

      const ws = await fetchMatchWorkspace(gameId, { apiBaseUrl: base });
      setWorkspace(ws);
      const matchActions = activeMatchId
        ? (ws.action_logs ?? []).filter((entry) => entry.match_id === activeMatchId)
        : (ws.action_logs ?? []);
      const latestAction = matchActions[0];

      if (!latestAction) {
        setErrorMessage("В текущем матче нет действий (actions) для отмены.");
        return;
      }

      await deleteGameActionLog(gameId, latestAction.id, { apiBaseUrl: base });

      const prevLeft = Number(latestAction.details?.score_left);
      const prevRight = Number(latestAction.details?.score_right);
      const nextLeft = Number.isFinite(prevLeft)
        ? Math.max(0, prevLeft)
        : scoreLeft;
      const nextRight = Number.isFinite(prevRight)
        ? Math.max(0, prevRight)
        : scoreRight;

      setScoreLeft(nextLeft);
      setScoreRight(nextRight);
      setLogs(
        mapWorkspaceLogsForMatch(
          { ...ws, action_logs: matchActions.slice(1) },
          activeMatchId,
          nextLeft,
          nextRight
        )
      );

      if (activeMatchId && isUuid(activeMatchId)) {
        await ensureLiveMatchId({
          nextLeft,
          nextRight,
          knownMatchId: activeMatchId,
        });
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Не удалось отменить последнее действие в текущем матче"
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
    if (activeMatchId && isUuid(activeMatchId)) {
      void ensureLiveMatchId({
        nextLeft: 0,
        nextRight: 0,
        knownMatchId: activeMatchId,
      }).catch(() => {
        // Ошибка синхронизации сброса
      });
    }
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

    if (
      !isUuid(leftTeamId) ||
      !isUuid(rightTeamId) ||
      leftTeamId === rightTeamId
    ) {
      setErrorMessage("Выберите две разные сохранённые команды слева и справа.");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await saveMatchResult(
        gameId,
        {
          match_id:
            activeMatchId && isUuid(activeMatchId) ? activeMatchId : undefined,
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

  return {
    matchNumber,
    teams,
    leftTeamId,
    rightTeamId,
    scoreLeft,
    scoreRight,
    animLeft,
    animRight,
    leftPlayers,
    rightPlayers,
    benchPlayers,
    actions,
    actionsLoading,
    logs,
    activePlayer,
    subMode,
    finishModalOpen,
    finalScoreLeft,
    finalScoreRight,
    isSubmitting,
    isUndoing,
    isSyncingLiveMatch,
    errorMessage,
    setActivePlayer,
    setSubMode,
    setFinalScoreLeft,
    setFinalScoreRight,
    setFinishModalOpen,
    getTeamName,
    handleChangeLeftTeam,
    handleChangeRightTeam,
    handleSwipeSide,
    handleSelectAction,
    handleSubstitute,
    handleUndoAction,
    handleReset,
    openFinishModal,
    handleConfirmFinish,
  };
}