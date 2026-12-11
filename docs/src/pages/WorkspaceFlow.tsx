import React, { useCallback, useEffect, useState } from "react";
import { useSignupSession } from "../app/providers";
import { setSelectedCommunityId, setSessionToken } from "../features/auth/session-store";
import type { UserCommunity } from "../features/communities/communities.api";
import {
  fetchMatchWorkspace,
  type GameSummaryItem,
  type MatchWorkspaceResponse,
} from "../features/match-tracker/match-tracker.api";
import { isManagerRole } from "../shared/community-role";
import { GameLineupsPage } from "./lineups/GameLineupsPage";
import { GameMatchPage } from "./live_match/GameMatchPage";
import { GamesListPage } from "./GamesListPage";
import {
  LiveMatchesPickerModal,
  type LiveWorkspaceMatch,
} from "./live_match/LiveMatchesPickerModal";
import { ManagementPage } from "./ManagementPage";
import { MenuPage, type MenuSection } from "./MenuPage";
import { ReportsPage } from "./reports/ReportsPage";
import { SettingsPage } from "./SettingsPage";
import { SignupGameDetails } from "./signup/SignupGameDetails";
import { SignupGamesList } from "./signup/SignupGamesList";
import {
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "./live_match/matchPage.types";

type ActiveView = "menu" | MenuSection;
type MatchSubView = "match" | "lineups";

interface WorkspaceFlowProps {
  community: UserCommunity;
  token?: string | null;
  apiBaseUrl?: string;
  onExitToLogin: () => void;
}

interface PendingLiveSelection {
  game: GameSummaryItem;
  workspace: MatchWorkspaceResponse;
  liveMatches: LiveWorkspaceMatch[];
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

export const WorkspaceFlow: React.FC<WorkspaceFlowProps> = ({
  community,
  token,
  apiBaseUrl,
  onExitToLogin,
}) => {
  const session = useSignupSession();
  const resolvedApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;

  const [view, setView] = useState<ActiveView>("menu");
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [selectedMatchGame, setSelectedMatchGame] =
    useState<GameSummaryItem | null>(null);
  const [matchSubView, setMatchSubView] = useState<MatchSubView>("match");
  const [workspaceByGame, setWorkspaceByGame] = useState<
    Record<string, MatchWorkspaceResponse>
  >({});
  const [pendingPicker, setPendingPicker] = useState<PendingLiveSelection | null>(
    null
  );

  const communityId = String(community.id);
  const resolvedToken = token ?? undefined;
  const isCommunityAdmin = isManagerRole(community.role);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    if (token && token.trim()) {
      setSessionToken(token.trim());
    }
  }, [token]);

  useEffect(() => {
    setSelectedCommunityId(communityId);
    setView("menu");
    setSelectedGameId(null);
    setSelectedMatchGame(null);
    setMatchSubView("match");
    setWorkspaceByGame({});
    setPendingPicker(null);
  }, [communityId]);

  const loadWorkspaceForGame = useCallback(
    async (gameId: string) => {
      try {
        const ws = await fetchMatchWorkspace(gameId, {
          apiBaseUrl: resolvedApiBaseUrl,
          token: resolvedToken,
          initDataRaw: session.initDataRaw,
        });
        setWorkspaceByGame((prev) => ({ ...prev, [gameId]: ws }));
      } catch {
        // Если workspace пока недоступен, оставляем локальные данные
      }
    },
    [resolvedApiBaseUrl, resolvedToken, session.initDataRaw]
  );

  const handleSelectGameForMatch = useCallback(
    async (game: GameSummaryItem) => {
      try {
        const ws = await fetchMatchWorkspace(game.id, {
          apiBaseUrl: resolvedApiBaseUrl,
          token: resolvedToken,
          initDataRaw: session.initDataRaw,
        });
        setWorkspaceByGame((prev) => ({ ...prev, [game.id]: ws }));
        const liveMatches = (ws.matches ?? []).filter(
          (m) => m.match_status !== "finished"
        );
        if (liveMatches.length > 1) {
          setPendingPicker({ game, workspace: ws, liveMatches });
          return;
        }
      } catch {
        // Fallback при ошибке загрузки workspace
      }
      setSelectedMatchGame(game);
      setMatchSubView("match");
    },
    [resolvedApiBaseUrl, resolvedToken, session.initDataRaw]
  );

  const handlePickLiveMatch = useCallback(
    (chosenMatch: LiveWorkspaceMatch) => {
      if (!pendingPicker) return;
      const focusedWs = focusWorkspaceOnMatch(
        pendingPicker.workspace,
        chosenMatch.id
      );
      setWorkspaceByGame((prev) => ({
        ...prev,
        [pendingPicker.game.id]: focusedWs,
      }));
      setSelectedMatchGame(pendingPicker.game);
      setPendingPicker(null);
      setMatchSubView("match");
    },
    [pendingPicker]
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

  const handleSelectSection = (nextSection: MenuSection) => {
    setSelectedCommunityId(communityId);
    setPendingPicker(null);
    if (nextSection === "signup") {
      setSelectedGameId(null);
    }
    if (nextSection === "game") {
      setSelectedMatchGame(null);
      setMatchSubView("match");
    }
    setView(nextSection);
  };

  const renderActiveView = () => {
    if (view === "menu") {
      return (
        <MenuPage
          community={community}
          onBack={onExitToLogin}
          onSelectSection={handleSelectSection}
        />
      );
    }
    if (view === "game") {
      if (selectedMatchGame && matchSubView === "lineups") {
        return (
          <GameLineupsPage
            gameId={selectedMatchGame.id}
            communityId={communityId}
            apiBaseUrl={resolvedApiBaseUrl}
            token={resolvedToken}
            onBack={() => {
              void loadWorkspaceForGame(selectedMatchGame.id);
              setMatchSubView("match");
            }}
          />
        );
      }

      if (selectedMatchGame) {
        return (
          <GameMatchPage
            gameId={selectedMatchGame.id}
            communityId={communityId}
            apiBaseUrl={resolvedApiBaseUrl}
            token={resolvedToken}
            initialWorkspace={workspaceByGame[selectedMatchGame.id]}
            onOpenLineups={() => setMatchSubView("lineups")}
            onBack={() => {
              setSelectedMatchGame(null);
              setMatchSubView("match");
            }}
          />
        );
      }

      return (
        <>
          <GamesListPage
            apiBaseUrl={resolvedApiBaseUrl}
            communityId={communityId}
            onBack={() => setView("menu")}
            onSelectGame={(game) => {
              void handleSelectGameForMatch(game);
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
    }
    if (view === "signup") {
      if (selectedGameId) {
        return (
          <SignupGameDetails
            apiBaseUrl={resolvedApiBaseUrl}
            communityId={communityId}
            gameId={selectedGameId}
            token={resolvedToken}
            isAdmin={isCommunityAdmin}
            onBack={() => setSelectedGameId(null)}
          />
        );
      }

      return (
        <div className="py-2">
          <div className="container pt-3 pb-1">
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary text-uppercase"
              style={RUSSO_ONE_STYLE}
              onClick={() => setView("menu")}
            >
              ← В меню
            </button>
          </div>
          <SignupGamesList
            apiBaseUrl={resolvedApiBaseUrl}
            communityId={communityId}
            token={resolvedToken}
            onSelectGame={(gameId) => setSelectedGameId(gameId)}
          />
        </div>
      );
    }
    if (view === "reports") {
      const activeGameId =
        selectedMatchGame?.id ??
        Object.keys(workspaceByGame)[0] ??
        null;
      const activeWorkspace = activeGameId
        ? workspaceByGame[activeGameId]
        : undefined;
      return (
        <ReportsPage
          community={community}
          apiBaseUrl={resolvedApiBaseUrl}
          token={resolvedToken}
          activeGameId={activeGameId}
          activeWorkspace={activeWorkspace}
          onBack={() => setView("menu")}
        />
      );
    }
    if (view === "management") {
      return (
        <ManagementPage
          community={community}
          token={resolvedToken}
          apiBaseUrl={resolvedApiBaseUrl}
          onBack={() => setView("menu")}
        />
      );
    }
    return (
      <SettingsPage
        community={community}
        apiBaseUrl={resolvedApiBaseUrl}
        onBack={() => setView("menu")}
      />
    );
  };

  return (
    <div data-bs-theme="dark" className="bg-dark text-light min-vh-100">
      {renderActiveView()}
    </div>
  );
};
