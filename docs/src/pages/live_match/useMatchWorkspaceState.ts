import { useEffect, useMemo, useState } from "react";
import { getSessionToken } from "../../features/auth/session-store";
import {
  fetchMatchWorkspace,
  type MatchWorkspaceResponse,
} from "../../features/match-tracker/match-tracker.api";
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

function resolveCommunityActionsUrl(
  communityId: string,
  explicitBaseUrl?: string
): string {
  const cleanExplicit = explicitBaseUrl?.trim().replace(/\/+$/, "");
  const cleanPath = `/communities/${communityId}/actions`;
  const explicitEndsWithApi = cleanExplicit
    ? /\/api$/i.test(cleanExplicit)
    : false;
  const normalizedPath = explicitEndsWithApi ? cleanPath : `/api${cleanPath}`;
  return cleanExplicit ? `${cleanExplicit}${normalizedPath}` : normalizedPath;
}

export function useMatchWorkspaceState({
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
  const effectiveToken = token?.trim() || getSessionToken() || "";

  const [workspace, setWorkspace] = useState<MatchWorkspaceResponse | undefined>(
    initialWorkspace
  );
  const [fetchedTeams, setFetchedTeams] = useState<MatchTeam[]>([]);
  const [fetchedPlayers, setFetchedPlayers] = useState<MatchPlayer[]>([]);

  useEffect(() => {
    if (initialWorkspace) {
      setWorkspace(initialWorkspace);
      setFetchedTeams(
        (initialWorkspace.teams ?? []).map((t) => ({ id: t.id, name: t.name }))
      );
      setFetchedPlayers(buildPlayersFromWorkspace(initialWorkspace));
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
      try {
        const base = apiBaseUrl.replace(/\/+$/, "");
        const ws = await fetchMatchWorkspace(gameId, {
          apiBaseUrl: base,
          token: effectiveToken || undefined,
        });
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
          if (openMatch.team_a_id && isUuid(openMatch.team_a_id)) {
            setLeftTeamId(openMatch.team_a_id);
          }
          if (openMatch.team_b_id && isUuid(openMatch.team_b_id)) {
            setRightTeamId(openMatch.team_b_id);
          }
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
  }, [apiBaseUrl, effectiveToken, gameId]);

  const teams = useMemo<MatchTeam[]>(() => {
    if (workspace && workspace.teams.length > 0) {
      return workspace.teams.map((t) => ({ id: t.id, name: t.name }));
    }
    if (fetchedTeams.length > 0) return fetchedTeams;
    if (initialTeams && initialTeams.length > 0) return initialTeams;
    return [];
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
    if (workspace && workspace.teams.length > 0) {
      return buildPlayersFromWorkspace(workspace);
    }
    if (initialPlayers && initialPlayers.length > 0) {
      return [...initialPlayers].sort((a, b) =>
        a.name.localeCompare(b.name, "ru", { sensitivity: "base" })
      );
    }
    return fetchedPlayers;
  });

  useEffect(() => {
    if (workspace && workspace.teams.length > 0) {
      setPlayers(buildPlayersFromWorkspace(workspace));
    } else if (fetchedPlayers.length > 0) {
      setPlayers(fetchedPlayers);
    } else if (initialPlayers) {
      setPlayers(
        [...initialPlayers].sort((a, b) =>
          a.name.localeCompare(b.name, "ru", { sensitivity: "base" })
        )
      );
    }
  }, [fetchedPlayers, initialPlayers, workspace]);

  useEffect(() => {
    if (teams.length === 0) {
      setLeftTeamId("");
      setRightTeamId("");
      return;
    }
    setLeftTeamId((prev) =>
      teams.some((t) => t.id === prev) ? prev : teams[0].id
    );
    setRightTeamId((prev) => {
      const fallbackRight = (teams[1] ?? teams[0]).id;
      if (!teams.some((t) => t.id === prev)) return fallbackRight;
      return prev;
    });
  }, [teams]);

  useEffect(() => {
    if (teams.length < 2) return;
    if (leftTeamId && rightTeamId && leftTeamId === rightTeamId) {
      const alt = teams.find((t) => t.id !== leftTeamId)?.id;
      if (alt) setRightTeamId(alt);
    }
  }, [leftTeamId, rightTeamId, teams]);

  const [actions, setActions] = useState<CommunityActionItem[]>(
    () => workspace?.actions ?? []
  );
  const [actionsLoading, setActionsLoading] = useState<boolean>(false);

  useEffect(() => {
    if (workspace?.actions?.length) {
      setActions(workspace.actions);
    }
  }, [workspace?.actions]);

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
        const url = resolveCommunityActionsUrl(communityId, apiBaseUrl);
        const res = await fetch(url, {
          headers: authHeaders,
        });
        if (!res.ok) {
          if (!cancelled) {
            setActions((prev) =>
              prev.length > 0 ? prev : (workspace?.actions ?? [])
            );
          }
          return;
        }
        const data = await res.json();
        const list = Array.isArray(data) ? data : (data?.items ?? []);
        if (!cancelled) {
          setActions(
            list
              .map((item: Record<string, unknown>, idx: number) => ({
                id: String(item.id ?? item.action_id ?? idx),
                title: String(
                  item.title ?? item.name ?? item.label ?? ""
                ).trim(),
                points: Number(item.points ?? 0) || 0,
                deltaLeft: Number(item.delta_left ?? item.deltaLeft ?? 0) || 0,
                deltaRight:
                  Number(item.delta_right ?? item.deltaRight ?? 0) || 0,
              }))
              .filter((act: CommunityActionItem) => Boolean(act.title))
          );
        }
      } catch {
        if (!cancelled) {
          setActions((prev) =>
            prev.length > 0 ? prev : (workspace?.actions ?? [])
          );
        }
      } finally {
        if (!cancelled) setActionsLoading(false);
      }
    };
    void loadActions();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, authHeaders, communityId, workspace?.actions]);

  return {
    workspace,
    setWorkspace,
    matchNumber,
    setMatchNumber,
    activeMatchId,
    setActiveMatchId,
    scoreLeft,
    setScoreLeft,
    scoreRight,
    setScoreRight,
    teams,
    leftTeamId,
    setLeftTeamId,
    rightTeamId,
    setRightTeamId,
    players,
    setPlayers,
    actions,
    actionsLoading,
    logs,
    setLogs,
  };
}
