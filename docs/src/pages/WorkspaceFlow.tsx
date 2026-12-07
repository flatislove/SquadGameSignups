import React, { useEffect, useState } from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { setSessionToken } from "../features/auth/session-store";
import { MenuPage, type MenuSection } from "./MenuPage";
import { GamePage } from "./GamePage";
import { ReportsPage } from "./ReportsPage";
import { ManagementPage } from "./ManagementPage";
import { SettingsPage } from "./SettingsPage";
import { SignupGameDetails } from "./signup/SignupGameDetails";
import { SignupGamesList } from "./signup/SignupGamesList";

type ActiveView = "menu" | MenuSection;

interface WorkspaceFlowProps {
  community: UserCommunity;
  token?: string | null;
  onExitToLogin: () => void;
}

export const WorkspaceFlow: React.FC<WorkspaceFlowProps> = ({
  community,
  token,
  onExitToLogin,
}) => {
  const [view, setView] = useState<ActiveView>("menu");
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const communityId = String(community.id);
  const resolvedToken = token ?? undefined;

  useEffect(() => {
    if (token && token.trim()) {
      setSessionToken(token.trim());
    }
  }, [token]);

  useEffect(() => {
    setView("menu");
    setSelectedGameId(null);
  }, [communityId]);

  const handleSelectSection = (nextSection: MenuSection) => {
    if (nextSection === "signup") {
      setSelectedGameId(null);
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
      return (
        <GamePage community={community} onBack={() => setView("menu")} />
      );
    }
    if (view === "signup") {
      if (selectedGameId) {
        return (
          <SignupGameDetails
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
              className="btn btn-sm btn-outline-secondary"
              onClick={() => setView("menu")}
            >
              ← В меню
            </button>
          </div>
          <SignupGamesList
            communityId={communityId}
            token={resolvedToken}
            onSelectGame={(gameId) => setSelectedGameId(gameId)}
          />
        </div>
      );
    }
    if (view === "reports") {
      return (
        <ReportsPage community={community} onBack={() => setView("menu")} />
      );
    }
    if (view === "management") {
      return (
        <ManagementPage
          community={community}
          token={resolvedToken}
          onBack={() => setView("menu")}
        />
      );
    }
    return (
      <SettingsPage community={community} onBack={() => setView("menu")} />
    );
  };

  return (
    <div data-bs-theme="dark" className="bg-dark text-light min-vh-100">
      {renderActiveView()}
    </div>
  );
};