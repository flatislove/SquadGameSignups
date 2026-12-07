import { HashRouter, Navigate, Route, Routes, useNavigate, useParams } from "react-router-dom";
import { MenuLoginPage } from "../pages/MenuLoginPage";
import { SignupGameDetails } from "../pages/signup/SignupGameDetails";
import { SignupGamesList } from "../pages/signup/SignupGamesList";

interface RouterProps {
  apiBaseUrl?: string;
  communityId?: string | null;
}

function SignupGamesListRoute({ apiBaseUrl, communityId }: RouterProps) {
  const navigate = useNavigate();

  return (
    <SignupGamesList
      apiBaseUrl={apiBaseUrl}
      communityId={communityId}
      onSelectGame={(gameId) => navigate(`/signup/${gameId}`)}
    />
  );
}

function SignupGameDetailsRoute({ apiBaseUrl, communityId }: RouterProps) {
  const navigate = useNavigate();
  const { gameId } = useParams<{ gameId: string }>();

  if (!gameId) {
    return <Navigate to="/signup" replace />;
  }

  return (
    <SignupGameDetails
      apiBaseUrl={apiBaseUrl}
      communityId={communityId}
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