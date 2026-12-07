import React, { useState } from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { MenuPage, type MenuSection } from "./MenuPage";
import { GamePage } from "./GamePage";
import { SignupPage } from "./SignupPage";
import { ReportsPage } from "./ReportsPage";
import { ManagementPage } from "./ManagementPage";
import { SettingsPage } from "./SettingsPage";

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

  const renderActiveView = () => {
    if (view === "menu") {
      return (
        <MenuPage
          community={community}
          onBack={onExitToLogin}
          onSelectSection={setView}
        />
      );
    }
    if (view === "game") {
      return (
        <GamePage community={community} onBack={() => setView("menu")} />
      );
    }
    if (view === "signup") {
      return (
        <SignupPage community={community} onBack={() => setView("menu")} />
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
          token={token ?? undefined}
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