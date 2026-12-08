import React, { useState } from "react";
import { useSignupSession } from "../app/providers";
import type { UserCommunity } from "../features/communities/communities.api";
import type { GameSummaryItem } from "../features/match-tracker/match-tracker.api";
import { GameLineupsPage } from "./GameLineupsPage";
import { GamesListPage } from "./GamesListPage";
import { GameMatchPage } from "./GameMatchPage";

interface GamePageProps {
  community: UserCommunity;
  apiBaseUrl?: string;
  onBack: () => void;
}

type GameViewMode = "list" | "match" | "lineups";

export const GamePage: React.FC<GamePageProps> = ({
  community,
  apiBaseUrl,
  onBack,
}) => {
  const session = useSignupSession();
  const resolvedApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;

  const [selectedGame, setSelectedGame] = useState<GameSummaryItem | null>(null);
  const [viewMode, setViewMode] = useState<GameViewMode>("list");

  if (selectedGame && viewMode === "lineups") {
    return (
      <GameLineupsPage
        gameId={selectedGame.id}
        communityId={community.id}
        apiBaseUrl={resolvedApiBaseUrl}
        onBack={() => setViewMode("match")}
      />
    );
  }

  if (selectedGame && viewMode === "match") {
    return (
      <GameMatchPage
        gameId={selectedGame.id}
        apiBaseUrl={resolvedApiBaseUrl}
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