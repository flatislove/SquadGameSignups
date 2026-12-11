import { HashRouter, Navigate, Route, Routes, useNavigate, useParams } from "react-router-dom";
import { useSignupSession } from "./providers";
import { GameLineupsPage } from "../pages/live_match/GameLineupsPage";
import { GameMatchPage } from "../pages/live_match/GameMatchPage";
import { GamesListPage } from "../pages/GamesListPage";
import { MenuLoginPage } from "../pages/MenuLoginPage";
import { SignupGameDetails } from "../pages/signup/SignupGameDetails";
import { SignupGamesList } from "../pages/signup/SignupGamesList";
import { ReportsPage } from "../pages/reports/ReportsPage";
import { getSelectedCommunityId } from "../features/auth/session-store";
import type { UserCommunity } from "../features/communities/communities.api";

interface RouterProps {
  apiBaseUrl?: string;
  communityId?: string | null;
}

function resolveCommunityId(
  explicitCommunityId?: string | null,
  contextCommunityId?: string | null,
): string | null {
  if (explicitCommunityId !== undefined) {
    return explicitCommunityId;
  }
  const fromStore = getSelectedCommunityId();
  if (fromStore) {
    return fromStore;
  }
  return contextCommunityId ?? null;
}

function buildFallbackCommunity(communityId: string): UserCommunity {
  return {
    id: communityId,
    chat_id: 0,
    chat_type: "group",
    title: "Сообщество",
    is_active: true,
    default_player_limit: 18,
    role: "member",
  };
}

function SignupGamesListRoute({ apiBaseUrl, communityId }: RouterProps) {
  const navigate = useNavigate();
  const session = useSignupSession();
  const resolvedApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;
  const resolvedCommunityId = resolveCommunityId(communityId, session.communityId);

  return (
    <SignupGamesList
      apiBaseUrl={resolvedApiBaseUrl}
      communityId={resolvedCommunityId}
      onSelectGame={(gameId) => navigate(`/signup/${gameId}`)}
    />
  );
}

function SignupGameDetailsRoute({ apiBaseUrl, communityId }: RouterProps) {
  const navigate = useNavigate();
  const { gameId } = useParams<{ gameId: string }>();
  const session = useSignupSession();
  const resolvedApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;
  const resolvedCommunityId = resolveCommunityId(communityId, session.communityId);

  if (!gameId) {
    return <Navigate to="/signup" replace />;
  }

  return (
    <SignupGameDetails
      apiBaseUrl={resolvedApiBaseUrl}
      communityId={resolvedCommunityId}
      gameId={gameId}
      onBack={() => navigate("/signup")}
    />
  );
}

function GamesListRoute({ apiBaseUrl, communityId }: RouterProps) {
  const navigate = useNavigate();
  const session = useSignupSession();
  const resolvedApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;
  const resolvedCommunityId = resolveCommunityId(communityId, session.communityId);

  return (
    <GamesListPage
      apiBaseUrl={resolvedApiBaseUrl}
      communityId={resolvedCommunityId}
      onBack={() => navigate("/")}
      onSelectGame={(game) => navigate(`/games/${game.id}`)}
    />
  );
}

function GameMatchRoute({ apiBaseUrl, communityId }: RouterProps) {
  const navigate = useNavigate();
  const { gameId } = useParams<{ gameId: string }>();
  const session = useSignupSession();
  const resolvedApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;
  const resolvedCommunityId = resolveCommunityId(communityId, session.communityId) ?? undefined;

  if (!gameId) {
    return <Navigate to="/games" replace />;
  }

  return (
    <GameMatchPage
      apiBaseUrl={resolvedApiBaseUrl}
      communityId={resolvedCommunityId}
      gameId={gameId}
      onOpenLineups={() => navigate(`/games/${gameId}/lineups`)}
      onBack={() => navigate("/games")}
    />
  );
}

function GameLineupsRoute({ apiBaseUrl, communityId }: RouterProps) {
  const navigate = useNavigate();
  const { gameId } = useParams<{ gameId: string }>();
  const session = useSignupSession();
  const resolvedApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;
  const resolvedCommunityId = resolveCommunityId(communityId, session.communityId) ?? "";

  if (!gameId) {
    return <Navigate to="/games" replace />;
  }

  return (
    <GameLineupsPage
      apiBaseUrl={resolvedApiBaseUrl}
      communityId={resolvedCommunityId}
      gameId={gameId}
      onBack={() => navigate(`/games/${gameId}`)}
    />
  );
}

function ReportsRoute({ apiBaseUrl, communityId }: RouterProps) {
  const navigate = useNavigate();
  const session = useSignupSession();
  const resolvedApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;
  const resolvedCommunityId = resolveCommunityId(communityId, session.communityId);

  if (!resolvedCommunityId) {
    return <Navigate to="/" replace />;
  }

  const community = buildFallbackCommunity(resolvedCommunityId);

  return (
    <ReportsPage
      community={community}
      apiBaseUrl={resolvedApiBaseUrl}
      onBack={() => navigate("/")}
    />
  );
}

export function AppRouter({ apiBaseUrl, communityId }: RouterProps) {
  const session = useSignupSession();
  const resolvedApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;

  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<MenuLoginPage />} />
        <Route path="/login" element={<MenuLoginPage />} />
        <Route
          path="/signup"
          element={
            <SignupGamesListRoute apiBaseUrl={resolvedApiBaseUrl} communityId={communityId} />
          }
        />
        <Route
          path="/signup/:gameId"
          element={
            <SignupGameDetailsRoute apiBaseUrl={resolvedApiBaseUrl} communityId={communityId} />
          }
        />
        <Route
          path="/games"
          element={
            <GamesListRoute apiBaseUrl={resolvedApiBaseUrl} communityId={communityId} />
          }
        />
        <Route
          path="/games/:gameId"
          element={
            <GameMatchRoute apiBaseUrl={resolvedApiBaseUrl} communityId={communityId} />
          }
        />
        <Route
          path="/games/:gameId/lineups"
          element={
            <GameLineupsRoute apiBaseUrl={resolvedApiBaseUrl} communityId={communityId} />
          }
        />
        <Route
          path="/reports"
          element={
            <ReportsRoute apiBaseUrl={resolvedApiBaseUrl} communityId={communityId} />
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  );
}
