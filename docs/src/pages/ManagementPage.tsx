import React, { useState } from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { SubScreen } from "../components/SubScreen";
import { ManagementGamesPage } from "./management/ManagementGamesPage";
import { ManagementAnnouncementsPage } from "./management/ManagementAnnouncementsPage";
import { ManagementSignupPage } from "./management/ManagementSignupPage";
import { ManagementSettingsPage } from "./management/ManagementSettingsPage";

type ManagementSection = "games" | "announcements" | "signup" | "settings";

interface ManagementPageProps {
  community: UserCommunity;
  onBack: () => void;
}

export const ManagementPage: React.FC<ManagementPageProps> = ({
  community,
  onBack,
}) => {
  const [section, setSection] = useState<ManagementSection | null>(null);

  if (section === "games") {
    return (
      <ManagementGamesPage community={community} onBack={() => setSection(null)} />
    );
  }
  if (section === "announcements") {
    return (
      <ManagementAnnouncementsPage
        community={community}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "signup") {
    return (
      <ManagementSignupPage community={community} onBack={() => setSection(null)} />
    );
  }
  if (section === "settings") {
    return (
      <ManagementSettingsPage
        community={community}
        onBack={() => setSection(null)}
      />
    );
  }

  return (
    <SubScreen title="Управление" onBack={onBack}>
      <div className="d-grid gap-2">
        <button
          type="button"
          className="btn btn-primary text-start py-2 px-3"
          onClick={() => setSection("games")}
        >
          Игры
        </button>
        <button
          type="button"
          className="btn btn-primary text-start py-2 px-3"
          onClick={() => setSection("announcements")}
        >
          Анонсы
        </button>
        <button
          type="button"
          className="btn btn-primary text-start py-2 px-3"
          onClick={() => setSection("signup")}
        >
          Запись
        </button>
        <button
          type="button"
          className="btn btn-primary text-start py-2 px-3"
          onClick={() => setSection("settings")}
        >
          Настройки
        </button>
      </div>
    </SubScreen>
  );
};