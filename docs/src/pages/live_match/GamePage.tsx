import React, { useCallback, useEffect, useState } from "react";
import { useSignupSession } from "../../app/providers";
import {
  ensureSessionToken,
  getSessionToken,
  setSessionToken,
} from "../../features/auth/session-store";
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
} from "../lineups/GameLineupsPage";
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

function ensureRussoOneFontLoaded(): void {
  if (typeof document === "undefined") {
    return;
  }
  const linkId = "google-font-russo-one";
  if (document.getElementById(linkId)) {
    return;
  }
  const link = document.createElement("link");
  link.id = linkId;
  link.rel = "stylesheet";
  link.href =
    "https://fonts.googleapis.com/css2?family=Russo+One&subset=cyrillic&display=swap";
  document.head.appendChild(link);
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
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    const existing = getSessionToken();
    if (existing) {
      setAuthToken(existing);
      return;
    }
    if (!session.initDataRaw) return;

    let cancelled = false;
    const resolveToken = async () => {
      try {
        const nextToken = await ensureSessionToken(undefined, session.initDataRaw);
        if (!cancelled && typeof nextToken === "string" && nextToken.trim()) {
          const clean = nextToken.trim();
          setSessionToken(clean);
          setAuthToken(clean);
        }
      } catch {
        // Fallback if session token cannot be resolved yet
      }
    };
    void resolveToken();
    return () => {
      cancelled = true;
    };
  }, [session.initDataRaw]);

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
          token: authToken,
          initDataRaw: session.initDataRaw,
        });
        applyWorkspace(gameId, ws);
      } catch {
        // Если workspace пока недоступен, оставляем локальные данные
      }
    },
    [applyWorkspace, authToken, resolvedApiBaseUrl, session.initDataRaw]
  );

  const handleGameSelect = useCallback(
    async (game: GameSummaryItem) => {
      try {
        const ws = await fetchMatchWorkspace(game.id, {
          apiBaseUrl: resolvedApiBaseUrl,
          token: authToken,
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
    [applyWorkspace, authToken, resolvedApiBaseUrl, session.initDataRaw]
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
      <div
        data-bs-theme="dark"
        className="bg-body-tertiary border border-secondary-subtle text-light rounded-3 p-2"
      >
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
      </div>
    );
  }

  if (selectedGame && viewMode === "match") {
    return (
      <div
        data-bs-theme="dark"
        className="bg-body-tertiary border border-secondary-subtle text-light rounded-3 p-2"
      >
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
      </div>
    );
  }

  return (
    <div
      data-bs-theme="dark"
      className="bg-body-tertiary border border-secondary-subtle text-light rounded-3 p-2"
    >
      <GamesListPage
        apiBaseUrl={resolvedApiBaseUrl}
        communityId={community.id}
        token={authToken}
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
    </div>
  );
};
