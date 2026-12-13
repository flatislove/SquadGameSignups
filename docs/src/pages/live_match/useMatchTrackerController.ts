import { useCallback, useEffect, useMemo, useState } from "react";
import { ensureSessionToken } from "../../features/auth/session-store";
import {
  createSubstitution,
  deleteGameActionLog,
  fetchMatchWorkspace,
  recordGameAction,
  saveMatchResult,
} from "../../features/match-tracker/match-tracker.api";
import {
  isUuid,
  mapWorkspaceLogsForMatch,
  type CommunityActionItem,
  type GameMatchPageProps,
  type MatchPlayer,
} from "./matchPage.types";
import { useLiveMatchSync } from "./useLiveMatchSync";
import { useMatchWorkspaceState } from "./useMatchWorkspaceState";

async function resolveAuthToken(explicitToken?: string): Promise<string> {
  const fromStore = await ensureSessionToken(explicitToken);
  if (fromStore && fromStore.trim()) {
    return fromStore.trim();
  }
  for (const storage of [window.sessionStorage, window.localStorage]) {
    for (const key of [
      "squad_session_token",
      "auth_token",
      "access_token",
      "token",
      "initData",
    ]) {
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

function resolveLiveTableUrl(path: string, explicitBaseUrl?: string): string {
  const cleanExplicit = explicitBaseUrl?.trim().replace(/\/+$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const hasApiPrefix = /^\/api(\/|$)/i.test(cleanPath);
  const explicitEndsWithApi = cleanExplicit ? /\/api$/i.test(cleanExplicit) : false;

  const normalizedPath =
    explicitEndsWithApi && hasApiPrefix
      ? cleanPath.slice(4) || "/"
      : !explicitEndsWithApi && !hasApiPrefix
        ? `/api${cleanPath}`
        : cleanPath;

  return cleanExplicit ? `${cleanExplicit}${normalizedPath}` : normalizedPath;
}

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
  const wsState = useMatchWorkspaceState({
    gameId,
    communityId,
    apiBaseUrl,
    token,
    initialTeams,
    initialPlayers,
    initialWorkspace,
  });

  const [activePlayer, setActivePlayer] = useState<MatchPlayer | null>(null);
  const [subMode, setSubMode] = useState<boolean>(false);

  const [finishModalOpen, setFinishModalOpen] = useState<boolean>(false);
  const [finalScoreLeft, setFinalScoreLeft] = useState<string>("0");
  const [finalScoreRight, setFinalScoreRight] = useState<string>("0");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isUndoing, setIsUndoing] = useState<boolean>(false);
  const [isPublishingLiveTable, setIsPublishingLiveTable] = useState<boolean>(false);
  const [liveTableStatus, setLiveTableStatus] = useState<string | null>(null);
  const [liveTableUrl, setLiveTableUrl] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!errorMessage) return;
    const timer = window.setTimeout(() => {
      setErrorMessage(null);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [errorMessage]);

  useEffect(() => {
    if (!statusMessage) return;
    const timer = window.setTimeout(() => {
      setStatusMessage(null);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  useEffect(() => {
    if (!liveTableStatus) return;
    const timer = window.setTimeout(() => {
      setLiveTableStatus(null);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [liveTableStatus]);

  const sync = useLiveMatchSync({
    gameId,
    apiBaseUrl,
    matchNumber: wsState.matchNumber,
    activeMatchId: wsState.activeMatchId,
    setActiveMatchId: wsState.setActiveMatchId,
    teams: wsState.teams,
    leftTeamId: wsState.leftTeamId,
    setLeftTeamId: wsState.setLeftTeamId,
    rightTeamId: wsState.rightTeamId,
    setRightTeamId: wsState.setRightTeamId,
    scoreLeft: wsState.scoreLeft,
    setScoreLeft: wsState.setScoreLeft,
    scoreRight: wsState.scoreRight,
    setScoreRight: wsState.setScoreRight,
    setErrorMessage,
  });

  const leftPlayers = useMemo(
    () => wsState.players.filter((p) => p.teamId === wsState.leftTeamId),
    [wsState.players, wsState.leftTeamId]
  );

  const rightPlayers = useMemo(
    () => wsState.players.filter((p) => p.teamId === wsState.rightTeamId),
    [wsState.players, wsState.rightTeamId]
  );

  const benchPlayers = useMemo(
    () =>
      activePlayer
        ? wsState.players.filter((p) => p.id !== activePlayer.id)
        : [],
    [wsState.players, activePlayer]
  );

  const getTeamName = useCallback(
    (teamId: string) =>
      wsState.teams.find((t) => t.id === teamId)?.name ?? teamId,
    [wsState.teams]
  );

  const handlePublishOrUpdateLiveTable = useCallback(async () => {
    if (isPublishingLiveTable) return;
    setIsPublishingLiveTable(true);
    setErrorMessage(null);
    try {
      const authToken = await resolveAuthToken(token);
      const resolvedMatchId = await sync.ensureLiveMatchId({
        nextLeft: wsState.scoreLeft,
        nextRight: wsState.scoreRight,
        knownMatchId: wsState.activeMatchId ?? undefined,
      });

      const payload = {
        game_id: gameId,
        community_id: communityId,
        match_id:
          resolvedMatchId && isUuid(resolvedMatchId)
            ? resolvedMatchId
            : wsState.activeMatchId,
        match_number: wsState.matchNumber,
        left_team_id: wsState.leftTeamId,
        right_team_id: wsState.rightTeamId,
        score_left: wsState.scoreLeft,
        score_right: wsState.scoreRight,
        transport: "editMessageText",
      };

      const url = resolveLiveTableUrl(
        `/games/${gameId}/match-tracker/live-table`,
        apiBaseUrl
      );
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        throw new Error(
          errBody || `Ошибка обновления таблицы в группе (${res.status})`
        );
      }

      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const resolvedUrl =
        typeof data.url === "string" && data.url.trim()
          ? data.url.trim()
          : typeof data.live_table_url === "string" &&
              data.live_table_url.trim()
            ? data.live_table_url.trim()
            : null;
      if (resolvedUrl) {
        setLiveTableUrl(resolvedUrl);
        wsState.setWorkspace((prev) =>
          prev ? { ...prev, live_table_url: resolvedUrl } : prev
        );
      }
      setLiveTableStatus(
        typeof data.message === "string" && data.message.trim()
          ? data.message.trim()
          : "Таблица в группе опубликована / обновлена (editMessageText)"
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Не удалось опубликовать или обновить таблицу в группе"
      );
    } finally {
      setIsPublishingLiveTable(false);
    }
  }, [
    apiBaseUrl,
    communityId,
    gameId,
    isPublishingLiveTable,
    sync,
    token,
    wsState,
  ]);

  const handleSelectAction = async (action: CommunityActionItem) => {
    if (!activePlayer) return;
    const player = activePlayer;
    const nextLeft = Math.max(0, wsState.scoreLeft + (action.deltaLeft ?? 0));
    const nextRight = Math.max(0, wsState.scoreRight + (action.deltaRight ?? 0));

    if (nextLeft !== wsState.scoreLeft) {
      wsState.setScoreLeft(nextLeft);
      sync.setAnimLeft((a) => ({
        dir: nextLeft > wsState.scoreLeft ? "up" : "down",
        tick: a.tick + 1,
      }));
    }
    if (nextRight !== wsState.scoreRight) {
      wsState.setScoreRight(nextRight);
      sync.setAnimRight((a) => ({
        dir: nextRight > wsState.scoreRight ? "up" : "down",
        tick: a.tick + 1,
      }));
    }

    const localId = crypto.randomUUID();
    const teamName = getTeamName(player.teamId);

    wsState.setLogs((old) => [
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
        const authToken = await resolveAuthToken(token);
        const resolvedMatchId = await sync.ensureLiveMatchId({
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
              match_number: wsState.matchNumber,
              team_id: player.teamId,
              team_name: teamName,
              action_title: action.title,
              score_left: nextLeft,
              score_right: nextRight,
            },
          },
          { apiBaseUrl, token: authToken || undefined }
        );
        wsState.setLogs((old) =>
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

    wsState.setPlayers((prev) =>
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
        const authToken = await resolveAuthToken(token);
        const resolvedMatchId = await sync.ensureLiveMatchId({
          nextLeft: wsState.scoreLeft,
          nextRight: wsState.scoreRight,
        });
        const createdSub = await createSubstitution(
          gameId,
          {
            match_id:
              resolvedMatchId && isUuid(resolvedMatchId)
                ? resolvedMatchId
                : undefined,
            match_order: wsState.matchNumber,
            team_id: outgoing.teamId,
            outgoing_player_id: outgoing.id,
            incoming_player_id: replacement.id,
            played_full_set: false,
            credit_player_id: outgoing.id,
          },
          { apiBaseUrl, token: authToken || undefined }
        );
        if (createdSub.match_id) {
          wsState.setActiveMatchId(createdSub.match_id);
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
      const authToken = await resolveAuthToken(token);
      const [lastLocal, ...restLocal] = wsState.logs;

      if (lastLocal) {
        let deletedServerId: string | null = null;
        if (lastLocal.serverLogId && isUuid(lastLocal.serverLogId)) {
          await deleteGameActionLog(gameId, lastLocal.serverLogId, {
            apiBaseUrl,
            token: authToken || undefined,
          });
          deletedServerId = lastLocal.serverLogId;
        } else if (wsState.activeMatchId && isUuid(wsState.activeMatchId)) {
          const ws = await fetchMatchWorkspace(gameId, {
            apiBaseUrl,
            token: authToken || undefined,
          });
          wsState.setWorkspace(ws);
          const matchActions = (ws.action_logs ?? []).filter(
            (entry) => entry.match_id === wsState.activeMatchId
          );
          if (matchActions[0] && matchActions[0].id !== deletedServerId) {
            await deleteGameActionLog(gameId, matchActions[0].id, {
              apiBaseUrl,
              token: authToken || undefined,
            });
          }
        }
        const restoredLeft =
          lastLocal.scoreSnapshot?.left ?? wsState.scoreLeft;
        const restoredRight =
          lastLocal.scoreSnapshot?.right ?? wsState.scoreRight;
        wsState.setLogs(restLocal);
        wsState.setScoreLeft(restoredLeft);
        wsState.setScoreRight(restoredRight);

        if (wsState.activeMatchId && isUuid(wsState.activeMatchId)) {
          await sync.ensureLiveMatchId({
            nextLeft: restoredLeft,
            nextRight: restoredRight,
            knownMatchId: wsState.activeMatchId,
          });
        }
        return;
      }

      if (!wsState.activeMatchId || !isUuid(wsState.activeMatchId)) {
        setErrorMessage("В текущем матче нет действий (actions) для отмены.");
        return;
      }

      const ws = await fetchMatchWorkspace(gameId, {
        apiBaseUrl,
        token: authToken || undefined,
      });
      wsState.setWorkspace(ws);
      const matchActions = (ws.action_logs ?? []).filter(
        (entry) => entry.match_id === wsState.activeMatchId
      );
      const latestAction = matchActions[0];

      if (!latestAction) {
        setErrorMessage("В текущем матче нет действий (actions) для отмены.");
        return;
      }

      await deleteGameActionLog(gameId, latestAction.id, {
        apiBaseUrl,
        token: authToken || undefined,
      });

      const prevLeft = Number(latestAction.details?.score_left);
      const prevRight = Number(latestAction.details?.score_right);
      const nextLeft = Number.isFinite(prevLeft)
        ? Math.max(0, prevLeft)
        : wsState.scoreLeft;
      const nextRight = Number.isFinite(prevRight)
        ? Math.max(0, prevRight)
        : wsState.scoreRight;

      wsState.setScoreLeft(nextLeft);
      wsState.setScoreRight(nextRight);
      wsState.setLogs(
        mapWorkspaceLogsForMatch(
          { ...ws, action_logs: matchActions.slice(1) },
          wsState.activeMatchId,
          nextLeft,
          nextRight
        )
      );

      await sync.ensureLiveMatchId({
        nextLeft,
        nextRight,
        knownMatchId: wsState.activeMatchId,
      });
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
    wsState.setScoreLeft(0);
    wsState.setScoreRight(0);
    wsState.setLogs([]);
    setErrorMessage(null);
    sync.setAnimLeft((a) => ({ dir: "none", tick: a.tick + 1 }));
    sync.setAnimRight((a) => ({ dir: "none", tick: a.tick + 1 }));
    if (wsState.activeMatchId && isUuid(wsState.activeMatchId)) {
      void sync
        .ensureLiveMatchId({
          nextLeft: 0,
          nextRight: 0,
          knownMatchId: wsState.activeMatchId,
        })
        .catch(() => {
          // Ошибка синхронизации сброса
        });
    }
  };

  const openFinishModal = () => {
    setActivePlayer(null);
    setSubMode(false);
    setErrorMessage(null);
    setFinalScoreLeft(String(wsState.scoreLeft));
    setFinalScoreRight(String(wsState.scoreRight));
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
      !isUuid(wsState.leftTeamId) ||
      !isUuid(wsState.rightTeamId) ||
      wsState.leftTeamId === wsState.rightTeamId
    ) {
      setErrorMessage("Выберите две разные сохранённые команды слева и справа.");
      return;
    }

    const finishedMatchOrder = wsState.matchNumber;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const authToken = await resolveAuthToken(token);
      await saveMatchResult(
        gameId,
        {
          match_id:
            wsState.activeMatchId && isUuid(wsState.activeMatchId)
              ? wsState.activeMatchId
              : undefined,
          team_a_id: wsState.leftTeamId,
          team_b_id: wsState.rightTeamId,
          match_order: finishedMatchOrder,
          team_a_score: parsedLeft,
          team_b_score: parsedRight,
          match_status: "finished",
        },
        { apiBaseUrl, token: authToken || undefined }
      );

      setFinishModalOpen(false);
      wsState.setActiveMatchId(null);
      wsState.setMatchNumber((n) => n + 1);
      wsState.setScoreLeft(0);
      wsState.setScoreRight(0);
      wsState.setLogs([]);
      sync.setAnimLeft((a) => ({ dir: "none", tick: a.tick + 1 }));
      sync.setAnimRight((a) => ({ dir: "none", tick: a.tick + 1 }));
      setStatusMessage(
        `Матч №${finishedMatchOrder} завершён (${parsedLeft}:${parsedRight})`
      );
    } catch {
      setErrorMessage("Не удалось завершить матч. Попробуйте снова.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    matchNumber: wsState.matchNumber,
    teams: wsState.teams,
    leftTeamId: wsState.leftTeamId,
    rightTeamId: wsState.rightTeamId,
    scoreLeft: wsState.scoreLeft,
    scoreRight: wsState.scoreRight,
    animLeft: sync.animLeft,
    animRight: sync.animRight,
    leftPlayers,
    rightPlayers,
    benchPlayers,
    actions: wsState.actions,
    actionsLoading: wsState.actionsLoading,
    logs: wsState.logs,
    activePlayer,
    subMode,
    finishModalOpen,
    finalScoreLeft,
    finalScoreRight,
    isSubmitting,
    isUndoing,
    isSyncingLiveMatch: sync.isSyncingLiveMatch,
    isPublishingLiveTable,
    liveTableStatus,
    liveTableUrl,
    errorMessage,
    statusMessage,
    setActivePlayer,
    setSubMode,
    setFinalScoreLeft,
    setFinalScoreRight,
    setFinishModalOpen,
    getTeamName,
    handleChangeLeftTeam: sync.handleChangeLeftTeam,
    handleChangeRightTeam: sync.handleChangeRightTeam,
    handleSwipeSide: sync.handleSwipeSide,
    handlePublishOrUpdateLiveTable,
    handleSelectAction,
    handleSubstitute,
    handleUndoAction,
    handleReset,
    openFinishModal,
    handleConfirmFinish,
  };
}
