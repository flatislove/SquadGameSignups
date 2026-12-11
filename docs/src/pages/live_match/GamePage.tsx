import React, { useCallback, useEffect, useState } from "react";
import { useSignupSession } from "../../app/providers";
import { getSessionToken, setSessionToken } from "../../features/auth/session-store";
import type { UserCommunity } from "../../features/communities/communities.api";
import {
  fetchMatchWorkspace,
  type GameSummaryItem,
  type MatchWorkspaceResponse,
} from "../../features/match-tracker/match-tracker.api";
import {
  GameLineupsPage,
  type LineupTeam,
  type MatchLineupPlayer,
  type MatchLineupTeam,
} from "./GameLineupsPage";
import { GamesListPage } from "../GamesListPage";
import { GameMatchPage } from "./GameMatchPage";
import {
  LiveMatchesPickerModal,
  type LiveWorkspaceMatch,
} from "./LiveMatchesPickerModal";

interface GamePageProps {
  community: UserCommunity;
  apiBaseUrl?: string;
  onBack: () => void;
}

type GameViewMode = "list" | "match" | "lineups";

interface StoredGameLineups {
  teams: LineupTeam[];
  matchTeams: MatchLineupTeam[];
  matchPlayers: MatchLineupPlayer[];
}

interface PendingLiveSelection {
  game: GameSummaryItem;
  workspace: MatchWorkspaceResponse;
  liveMatches: LiveWorkspaceMatch[];
}

function resolveAuthApplyUrl(explicitBaseUrl?: string): string {
  const cleanExplicit = explicitBaseUrl?.trim().replace(/\/+$/, "");
  const explicitEndsWithApi = cleanExplicit ? /\/api$/i.test(cleanExplicit) : false;
  const path = explicitEndsWithApi ? "/auth/apply" : "/api/auth/apply";
  return cleanExplicit ? `${cleanExplicit}${path}` : path;
}

function buildLineupsFromWorkspace(
  workspace: MatchWorkspaceResponse
): StoredGameLineups {
  const playerMap = new Map(
    workspace.signups.map((s) => [
      s.player_id,
      { name: s.name, username: s.telegram_username ?? null },
    ])
  );

  const teams: LineupTeam[] = workspace.teams.map((t) => ({
    id: t.id,
    name: t.name,
    playerIds: t.player_ids,
  }));

  const matchTeams: MatchLineupTeam[] = teams.map((t) => ({
    id: t.id,
    name: t.name.trim() || "Команда",
  }));

  const matchPlayers: MatchLineupPlayer[] = [];
  for (const team of teams) {
    for (const pid of team.playerIds) {
      const info = playerMap.get(pid);
      matchPlayers.push({
        id: pid,
        name: info?.name ?? pid.slice(0, 8),
        username: info?.username ?? null,
        teamId: team.id,
      });
    }
  }

  return { teams, matchTeams, matchPlayers };
}

function focusWorkspaceOnMatch(
  ws: MatchWorkspaceResponse,
  chosenMatchId: string
): MatchWorkspaceResponse {
  const ordered = [
    ...ws.matches.filter((m) => m.id === chosenMatchId),
    ...ws.matches.filter((m) => m.id !== chosenMatchId),
  ];
  return { ...ws, matches: ordered };
}

export const GamePage: React.FC<GamePageProps> = ({
  community,
  apiBaseUrl,
  onBack,
}) => {
  const session = useSignupSession();
  const resolvedApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;

  const [authToken, setAuthToken] = useState<string | undefined>(
    () => getSessionToken() ?? undefined
  );
  const [selectedGame, setSelectedGame] = useState<GameSummaryItem | null>(null);
  const [viewMode, setViewMode] = useState<GameViewMode>("list");
  const [lineupsByGame, setLineupsByGame] = useState<
    Record<string, StoredGameLineups>
  >({});
  const [workspaceByGame, setWorkspaceByGame] = useState<
    Record<string, MatchWorkspaceResponse>
  >({});
  const [pendingPicker, setPendingPicker] = useState<PendingLiveSelection | null>(
    null
  );

  useEffect(() => {
    const existing = getSessionToken();
    if (existing) {
      setAuthToken(existing);
      return;
    }
    if (!session.initDataRaw) return;

    let cancelled = false;
    const applyInitData = async () => {
      try {
        const url = resolveAuthApplyUrl(resolvedApiBaseUrl);
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ init_data: session.initDataRaw }),
        });
        if (!res.ok) return;
        const data = await res.json();
        const nextToken =
          typeof data === "string"
            ? data
            : data?.token ?? data?.access_token ?? data?.session_token ?? null;
        if (!cancelled && typeof nextToken === "string" && nextToken.trim()) {
          setSessionToken(nextToken.trim());
          setAuthToken(nextToken.trim());
        }
      } catch {
        // Fallback if /auth/apply is unavailable
      }
    };
    void applyInitData();
    return () => {
      cancelled = true;
    };
  }, [resolvedApiBaseUrl, session.initDataRaw]);

  const applyWorkspace = useCallback(
    (gameId: string, ws: MatchWorkspaceResponse) => {
      setWorkspaceByGame((prev) => ({ ...prev, [gameId]: ws }));
      if (ws.teams.length > 0) {
        setLineupsByGame((prev) => ({
          ...prev,
          [gameId]: buildLineupsFromWorkspace(ws),
        }));
      }
    },
    []
  );

  const loadWorkspaceForGame = useCallback(
    async (gameId: string) => {
      try {
        const ws = await fetchMatchWorkspace(gameId, {
          apiBaseUrl: resolvedApiBaseUrl,
          initDataRaw: session.initDataRaw,
        });
        applyWorkspace(gameId, ws);
      } catch {
        // Если workspace пока недоступен, оставляем локальные данные
      }
    },
    [applyWorkspace, resolvedApiBaseUrl, session.initDataRaw]
  );

  const handleGameSelect = useCallback(
    async (game: GameSummaryItem) => {
      try {
        const ws = await fetchMatchWorkspace(game.id, {
          apiBaseUrl: resolvedApiBaseUrl,
          initDataRaw: session.initDataRaw,
        });
        const liveMatches = (ws.matches ?? []).filter(
          (m) => m.match_status !== "finished"
        );
        if (liveMatches.length > 1) {
          setWorkspaceByGame((prev) => ({ ...prev, [game.id]: ws }));
          setPendingPicker({ game, workspace: ws, liveMatches });
          return;
        }
        applyWorkspace(game.id, ws);
      } catch {
        // При ошибке загрузки рабочего пространства открываем игру с текущими данными
      }
      setSelectedGame(game);
      setViewMode("match");
    },
    [applyWorkspace, resolvedApiBaseUrl, session.initDataRaw]
  );

  const handlePickLiveMatch = useCallback(
    (chosenMatch: LiveWorkspaceMatch) => {
      if (!pendingPicker) return;
      const focusedWs = focusWorkspaceOnMatch(
        pendingPicker.workspace,
        chosenMatch.id
      );
      applyWorkspace(pendingPicker.game.id, focusedWs);
      setSelectedGame(pendingPicker.game);
      setPendingPicker(null);
      setViewMode("match");
    },
    [applyWorkspace, pendingPicker]
  );

  const getTeamNameInPicker = useCallback(
    (teamId: string) => {
      if (!pendingPicker) return teamId;
      return (
        pendingPicker.workspace.teams.find((t) => t.id === teamId)?.name ??
        teamId
      );
    },
    [pendingPicker]
  );

  const currentLineups = selectedGame ? lineupsByGame[selectedGame.id] : undefined;
  const currentWorkspace = selectedGame
    ? workspaceByGame[selectedGame.id]
    : undefined;

  if (selectedGame && viewMode === "lineups") {
    return (
      <GameLineupsPage
        gameId={selectedGame.id}
        communityId={community.id}
        apiBaseUrl={resolvedApiBaseUrl}
        token={authToken}
        initialTeams={currentLineups?.teams}
        onLineupsChange={(payload) => {
          setLineupsByGame((prev) => ({
            ...prev,
            [selectedGame.id]: payload,
          }));
        }}
        onBack={() => {
          void loadWorkspaceForGame(selectedGame.id);
          setViewMode("match");
        }}
      />
    );
  }

  if (selectedGame && viewMode === "match") {
    return (
      <GameMatchPage
        gameId={selectedGame.id}
        communityId={community.id}
        apiBaseUrl={resolvedApiBaseUrl}
        token={authToken}
        initialTeams={currentLineups?.matchTeams}
        initialPlayers={currentLineups?.matchPlayers}
        initialWorkspace={currentWorkspace}
        onOpenLineups={() => setViewMode("lineups")}
        onBack={() => {
          setPendingPicker(null);
          setSelectedGame(null);
          setViewMode("list");
        }}
      />
    );
  }

  return (
    <>
      <GamesListPage
        apiBaseUrl={resolvedApiBaseUrl}
        communityId={community.id}
        onBack={onBack}
        onSelectGame={(game) => {
          void handleGameSelect(game);
        }}
      />

      {pendingPicker && (
        <LiveMatchesPickerModal
          gameTitle={pendingPicker.game.title}
          liveMatches={pendingPicker.liveMatches}
          getTeamName={getTeamNameInPicker}
          onSelectMatch={handlePickLiveMatch}
          onCancel={() => setPendingPicker(null)}
        />
      )}
    </>
  );
};
