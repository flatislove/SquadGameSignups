import React, { useEffect, useState } from "react";
import type { UserCommunity } from "../../features/communities/communities.api";
import { setSessionToken } from "../../features/auth/session-store";
import { SubScreen } from "../../components/SubScreen";
import { SignupGameDetails } from "../signup/SignupGameDetails";
import { SignupGamesList } from "../signup/SignupGamesList";

interface ManagementSignupPageProps {
  community: UserCommunity;
  token?: string;
  onBack: () => void;
}

export const ManagementSignupPage: React.FC<ManagementSignupPageProps> = ({
  community,
  token,
  onBack,
}) => {
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const communityId = String(community.id);

  useEffect(() => {
    if (token && token.trim()) {
      setSessionToken(token.trim());
    }
  }, [token]);

  if (selectedGameId) {
    return (
      <SubScreen
        title={`Запись · ${community.title}`}
        onBack={() => setSelectedGameId(null)}
      >
        <div data-bs-theme="dark">
          <SignupGameDetails
            communityId={communityId}
            gameId={selectedGameId}
            token={token}
            onBack={() => setSelectedGameId(null)}
          />
        </div>
      </SubScreen>
    );
  }

  return (
    <SubScreen title={`Запись · ${community.title}`} onBack={onBack}>
      <div data-bs-theme="dark">
        <SignupGamesList
          communityId={communityId}
          token={token}
          onSelectGame={(gameId) => setSelectedGameId(gameId)}
        />
      </div>
    </SubScreen>
  );
};