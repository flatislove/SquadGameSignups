import React, { useState } from "react";
import { useSignupSession } from "../app/providers";
import type { UserCommunity } from "../features/communities/communities.api";
import type { GameSummaryItem } from "../features/match-tracker/match-tracker.api";
import {
  GameLineupsPage,
  type LineupTeam,
  type MatchLineupPlayer,
  type MatchLineupTeam,
} from "./GameLineupsPage";
import { GamesListPage } from "./GamesListPage";
import { GameMatchPage } from "./GameMatchPage";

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

export const GamePage: React.FC<GamePageProps> = ({
  community,
  apiBaseUrl,
  onBack,
}) => {
  const session = useSignupSession();
  const resolvedApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;
  const authToken =
    (session as { token?: string; accessToken?: string; sessionToken?: string }).token ??
    (session as { token?: string; accessToken?: string; sessionToken?: string }).accessToken ??
    (session as { token?: string; accessToken?: string; sessionToken?: string }).sessionToken;

  const [selectedGame, setSelectedGame] = useState<GameSummaryItem | null>(null);
  const [viewMode, setViewMode] = useState<GameViewMode>("list");
  const [lineupsByGame, setLineupsByGame] = useState<Record<string, StoredGameLineups>>({});

  const currentLineups = selectedGame ? lineupsByGame[selectedGame.id] : undefined;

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
        onBack={() => setViewMode("match")}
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
        onOpenLineups={() => setViewMode("lineups")}
        onBack={() => {
          setSelectedGame(null);
          setViewMode("list");
        }}
      />
    );
  }

  return (
    <GamesListPage
      apiBaseUrl={resolvedApiBaseUrl}
      communityId={community.id}
      onBack={onBack}
      onSelectGame={(game) => {
        setSelectedGame(game);
        setViewMode("match");
      }}
    />
  );
};