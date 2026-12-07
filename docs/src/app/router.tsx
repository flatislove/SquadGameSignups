import { HashRouter, Navigate, Route, Routes, useNavigate, useParams } from "react-router-dom";
import { MenuLoginPage } from "../pages/MenuLoginPage";
import { SignupGameDetails } from "../pages/signup/SignupGameDetails";
import { SignupGamesList } from "../pages/signup/SignupGamesList";

const COMMUNITY_ID_KEY = "squad_active_community_id";

interface RouterProps {
  apiBaseUrl?: string;
  communityId?: string | null;
}

function readStoredCommunityId(): string | null {
  try {
    const raw = window.sessionStorage.getItem(COMMUNITY_ID_KEY);
    if (!raw) {
      return null;
    }
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

function resolveCommunityId(explicitCommunityId?: string | null): string | null {
  if (explicitCommunityId !== undefined) {
    return explicitCommunityId;
  }
  return readStoredCommunityId();
}

function SignupGamesListRoute({ apiBaseUrl, communityId }: RouterProps) {
  const navigate = useNavigate();
  const resolvedCommunityId = resolveCommunityId(communityId);

  return (
    <SignupGamesList
      apiBaseUrl={apiBaseUrl}
      communityId={resolvedCommunityId}
      onSelectGame={(gameId) => navigate(`/signup/${gameId}`)}
    />
  );
}

function SignupGameDetailsRoute({ apiBaseUrl, communityId }: RouterProps) {
  const navigate = useNavigate();
  const { gameId } = useParams<{ gameId: string }>();
  const resolvedCommunityId = resolveCommunityId(communityId);

  if (!gameId) {
    return <Navigate to="/signup" replace />;
  }

  return (
    <SignupGameDetails
      apiBaseUrl={apiBaseUrl}
      communityId={resolvedCommunityId}
      gameId={gameId}
      onBack={() => navigate("/signup")}
    />
  );
}

export function AppRouter({
  apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "",
  communityId,
}: RouterProps) {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<MenuLoginPage />} />
        <Route path="/login" element={<MenuLoginPage />} />
        <Route
          path="/signup"
          element={<SignupGamesListRoute apiBaseUrl={apiBaseUrl} communityId={communityId} />}
        />
        <Route
          path="/signup/:gameId"
          element={<SignupGameDetailsRoute apiBaseUrl={apiBaseUrl} communityId={communityId} />}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  );
}