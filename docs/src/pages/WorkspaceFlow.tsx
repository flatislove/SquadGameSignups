import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSignupSession } from "../app/providers";
import { setSelectedCommunityId, setSessionToken } from "../features/auth/session-store";
import type { UserCommunity } from "../features/communities/communities.api";
import {
  fetchMatchWorkspace,
  type GameSummaryItem,
  type MatchWorkspaceResponse,
} from "../features/match-tracker/match-tracker.api";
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
import { isManagerRole } from "../shared/community-role";
import {
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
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

const BackChevronIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <polyline points="15 18 9 12 15 6" />
  </svg>
);

function isOwnerRole(role?: string | null): boolean {
  const normalized = String(role ?? "").trim().toLowerCase();
  return normalized === "owner" || normalized === "владелец";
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

function isSafeExternalLink(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("#") || trimmed.startsWith("/")) return true;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "tg:"
    );
  } catch {
    return false;
  }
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
  const [lastActiveGameId, setLastActiveGameId] = useState<string | null>(null);
  const [matchSubView, setMatchSubView] = useState<MatchSubView>("match");
  const [workspaceByGame, setWorkspaceByGame] = useState<
    Record<string, MatchWorkspaceResponse>
  >({});
  const [pendingPicker, setPendingPicker] = useState<PendingLiveSelection | null>(
    null
  );

  const communityId = String(community.id);
  const resolvedToken = token ?? undefined;
  const userIsOwner = isOwnerRole(community.role);
  const userIsAdmin = isManagerRole(community.role) || userIsOwner;
  const requestSeqRef = useRef(0);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    if (token && token.trim()) {
      setSessionToken(token.trim());
    }
  }, [token]);

  useEffect(() => {
    requestSeqRef.current += 1;
    setSelectedCommunityId(communityId);
    setView("menu");
    setSelectedGameId(null);
    setSelectedMatchGame(null);
    setLastActiveGameId(null);
    setMatchSubView("match");
    setWorkspaceByGame({});
    setPendingPicker(null);
  }, [communityId]);

  const loadWorkspaceForGame = useCallback(
    async (gameId: string) => {
      const targetCommunityId = communityId;
      const seq = ++requestSeqRef.current;
      try {
        const ws = await fetchMatchWorkspace(gameId, {
          apiBaseUrl: resolvedApiBaseUrl,
          token: resolvedToken,
          initDataRaw: session.initDataRaw,
        });
        if (seq !== requestSeqRef.current || targetCommunityId !== communityId) {
          return;
        }
        setWorkspaceByGame((prev) => ({ ...prev, [gameId]: ws }));
      } catch {
        // Если workspace пока недоступен, оставляем локальные данные
      }
    },
    [communityId, resolvedApiBaseUrl, resolvedToken, session.initDataRaw]
  );

  const handleSelectGameForMatch = useCallback(
    async (game: GameSummaryItem) => {
      const targetCommunityId = communityId;
      const seq = ++requestSeqRef.current;
      setLastActiveGameId(game.id);
      try {
        const ws = await fetchMatchWorkspace(game.id, {
          apiBaseUrl: resolvedApiBaseUrl,
          token: resolvedToken,
          initDataRaw: session.initDataRaw,
        });
        if (seq !== requestSeqRef.current || targetCommunityId !== communityId) {
          return;
        }
        setWorkspaceByGame((prev) => ({ ...prev, [game.id]: ws }));
        const liveMatches = (ws.matches ?? []).filter(
          (m) => m.match_status !== "finished"
        );
        if (liveMatches.length > 1) {
          setPendingPicker({ game, workspace: ws, liveMatches });
          return;
        }
      } catch {
        if (seq !== requestSeqRef.current || targetCommunityId !== communityId) {
          return;
        }
      }
      setSelectedMatchGame(game);
      setMatchSubView("match");
    },
    [communityId, resolvedApiBaseUrl, resolvedToken, session.initDataRaw]
  );

  const handleOpenLiveFromReports = useCallback(
    (info: { gameId: string; link: string }) => {
      if (info.gameId) {
        const existingWorkspace = workspaceByGame[info.gameId];
        const fallbackGame: GameSummaryItem = {
          id: info.gameId,
          community_id: communityId,
          title: `Игра ${info.gameId}`,
          game_date: "",
          start_time: "",
          end_time: "",
          player_limit: 0,
          confirmed_count: 0,
          reserve_count: 0,
          status: "live",
        };
        setLastActiveGameId(info.gameId);
        setSelectedMatchGame(fallbackGame);
        setMatchSubView("match");
        setView("game");
        if (!existingWorkspace) {
          void loadWorkspaceForGame(info.gameId);
        }
        return;
      }
      if (info.link && isSafeExternalLink(info.link)) {
        if (info.link.startsWith("#")) {
          window.location.hash = info.link;
        } else {
          window.location.assign(info.link);
        }
      }
    },
    [communityId, loadWorkspaceForGame, workspaceByGame]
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
      setLastActiveGameId(pendingPicker.game.id);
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
    requestSeqRef.current += 1;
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
            token={resolvedToken}
            userRole={community.role}
            isOwner={userIsOwner}
            isAdmin={userIsAdmin}
            onBack={() => setView("menu")}
            onSelectGame={(game) => {
              void handleSelectGameForMatch(game);
            }}
            onOpenLiveGame={(game) => {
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
            onBack={() => setSelectedGameId(null)}
          />
        );
      }

      return (
        <div className="py-2">
          <div className="container pt-3 pb-1">
            <button
              type="button"
              className="btn btn-sm text-uppercase d-inline-flex align-items-center gap-1"
              style={PRIMARY_BTN_STYLE}
              onClick={() => setView("menu")}
            >
              <BackChevronIcon />
              <span>В меню</span>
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
      const activeGameId = selectedMatchGame?.id ?? lastActiveGameId;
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
          onOpenLiveMatch={handleOpenLiveFromReports}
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
    if (view === "settings") {
      return (
        <SettingsPage
          community={community}
          apiBaseUrl={resolvedApiBaseUrl}
          onBack={() => setView("menu")}
        />
      );
    }
    return (
      <MenuPage
        community={community}
        onBack={onExitToLogin}
        onSelectSection={handleSelectSection}
      />
    );
  };

  return (
    <div data-bs-theme="dark" className="bg-dark text-light min-vh-100">
      {renderActiveView()}
    </div>
  );
};
