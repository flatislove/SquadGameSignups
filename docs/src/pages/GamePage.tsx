import React, { useState } from "react";
import { useSignupSession } from "../app/providers";
import type { UserCommunity } from "../features/communities/communities.api";
import type { GameSummaryItem } from "../features/match-tracker/match-tracker.api";
import { GamesListPage } from "./GamesListPage";
import { GameMatchPage } from "./GameMatchPage";

interface GamePageProps {
  community: UserCommunity;
  apiBaseUrl?: string;
  onBack: () => void;
}

export const GamePage: React.FC<GamePageProps> = ({
  community,
  apiBaseUrl,
  onBack,
}) => {
  const session = useSignupSession();
  const resolvedApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;
  const [selectedGame, setSelectedGame] = useState<GameSummaryItem | null>(null);

  if (selectedGame) {
    return (
      <GameMatchPage
        gameId={selectedGame.id}
        apiBaseUrl={resolvedApiBaseUrl}
        onBack={() => setSelectedGame(null)}
      />
    );
  }

  return (
    <GamesListPage
      apiBaseUrl={resolvedApiBaseUrl}
      communityId={community.id}
      onBack={onBack}
      onSelectGame={(game) => setSelectedGame(game)}
    />
  );
};