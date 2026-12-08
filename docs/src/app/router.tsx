import { HashRouter, Navigate, Route, Routes, useNavigate, useParams } from "react-router-dom";
import { useSignupSession } from "./providers";
import { GameLineupsPage } from "../pages/GameLineupsPage";
import { GameMatchPage } from "../pages/GameMatchPage";
import { GamesListPage } from "../pages/GamesListPage";
import { MenuLoginPage } from "../pages/MenuLoginPage";
import { SignupGameDetails } from "../pages/signup/SignupGameDetails";
import { SignupGamesList } from "../pages/signup/SignupGamesList";
import { getSelectedCommunityId } from "../features/auth/session-store";

interface RouterProps {
  apiBaseUrl?: string;
  communityId?: string | null;
}

function resolveCommunityId(
  explicitCommunityId?: string | null,
  contextCommunityId?: string,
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

function GameMatchRoute({ apiBaseUrl }: RouterProps) {
  const navigate = useNavigate();
  const { gameId } = useParams<{ gameId: string }>();
  const session = useSignupSession();
  const resolvedApiBaseUrl = apiBaseUrl ?? session.apiBaseUrl;

  if (!gameId) {
    return <Navigate to="/games" replace />;
  }

  return (
    <GameMatchPage
      apiBaseUrl={resolvedApiBaseUrl}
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
          element={<GameMatchRoute apiBaseUrl={resolvedApiBaseUrl} />}
        />
        <Route
          path="/games/:gameId/lineups"
          element={
            <GameLineupsRoute apiBaseUrl={resolvedApiBaseUrl} communityId={communityId} />
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  );
}