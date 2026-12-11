import React, { useEffect, useState } from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { isManagerRole } from "../shared/community-role";
import { SubScreen } from "../components/SubScreen";
import { ManagementGamesPage } from "./management/ManagementGamesPage";
import { ManagementGameDetailsPage } from "./management/ManagementGameDetailsPage";
import {
  ManagementAnnouncementsPage,
} from "./management/ManagementAnnouncementsPage";
import { ManagementSettingsPage } from "./management/ManagementSettingsPage";
import { SignupGameDetails } from "./signup/SignupGameDetails";
import { SignupGamesList } from "./signup/SignupGamesList";
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "./live_match/matchPage.types";

type ManagementSection = "games" | "announcements" | "signup" | "settings" | "gameDetails";

interface ManagementPageProps {
  community: UserCommunity;
  token?: string | null;
  apiBaseUrl?: string;
  onBack: () => void;
}

interface ManagementMenuItem {
  section: Exclude<ManagementSection, "gameDetails">;
  label: string;
  icon: string;
}

const MANAGEMENT_MENU_ITEMS: ManagementMenuItem[] = [
  { section: "games", label: "Игры", icon: "🏐" },
  { section: "announcements", label: "Анонсы", icon: "📢" },
  { section: "signup", label: "Запись", icon: "📝" },
  { section: "settings", label: "Настройки", icon: "⚙️" },
];

function resolveAuthToken(explicitToken?: string | null): string {
  if (explicitToken && explicitToken.trim()) {
    return explicitToken.trim();
  }

  for (const storage of [window.sessionStorage, window.localStorage]) {
    for (const key of ["squad_session_token", "auth_token", "access_token", "token", "initData"]) {
      try {
        const val = storage.getItem(key);
        if (val && val.trim()) {
          return val.trim();
        }
      } catch {
        // Ignore storage access errors
      }
    }
  }

  const tgInitData = (
    window as unknown as {
      Telegram?: { WebApp?: { initData?: string } };
    }
  ).Telegram?.WebApp?.initData;

  if (tgInitData && tgInitData.trim()) {
    return tgInitData.trim();
  }

  return "";
}

export const ManagementPage: React.FC<ManagementPageProps> = ({
  community,
  token,
  apiBaseUrl,
  onBack,
}) => {
  const [section, setSection] = useState<ManagementSection | null>(null);
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const resolvedToken = resolveAuthToken(token);
  const communityId = String(community.id);
  const isManager = isManagerRole(community.role);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setSection(null);
    setSelectedGameId(null);
  }, [communityId]);

  if (!isManager) {
    return (
      <SubScreen title="Управление" onBack={onBack}>
        <div data-bs-theme="dark" className="alert alert-warning py-2 px-3 small">
          Раздел «Управление» доступен только организаторам и администраторам сообщества.
        </div>
      </SubScreen>
    );
  }

  const openSection = (nextSection: ManagementSection) => {
    if (nextSection === "signup" || nextSection === "games") {
      setSelectedGameId(null);
    }
    setSection(nextSection);
  };

  if (section === "games") {
    return (
      <ManagementGamesPage
        community={community}
        onBack={() => setSection(null)}
        onSelectGame={(gameId) => {
          setSelectedGameId(gameId);
          setSection("gameDetails");
        }}
      />
    );
  }
  if (section === "gameDetails" && selectedGameId) {
    return (
      <ManagementGameDetailsPage
        community={community}
        gameId={selectedGameId}
        onBack={() => {
          setSelectedGameId(null);
          setSection("games");
        }}
      />
    );
  }
  if (section === "announcements") {
    return (
      <ManagementAnnouncementsPage
        community={community}
        token={resolvedToken}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "signup") {
    if (selectedGameId) {
      return (
        <SubScreen
          title={`Запись · ${community.title}`}
          onBack={() => setSelectedGameId(null)}
        >
          <div data-bs-theme="dark" className="text-light">
            <SignupGameDetails
              apiBaseUrl={apiBaseUrl}
              communityId={communityId}
              gameId={selectedGameId}
              token={resolvedToken}
              isAdmin={isManager}
              onBack={() => setSelectedGameId(null)}
            />
          </div>
        </SubScreen>
      );
    }

    return (
      <SubScreen
        title={`Запись · ${community.title}`}
        onBack={() => setSection(null)}
      >
        <div data-bs-theme="dark" className="text-light">
          <SignupGamesList
            communityId={communityId}
            token={resolvedToken}
            onSelectGame={(gameId) => setSelectedGameId(gameId)}
          />
        </div>
      </SubScreen>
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
      <div data-bs-theme="dark" className="text-light d-grid gap-2">
        <div
          className="small text-truncate mb-1"
          style={{ color: ACCENT_COLOR }}
        >
          {community.title}
        </div>
        {MANAGEMENT_MENU_ITEMS.map((item) => (
          <button
            key={item.section}
            type="button"
            className="btn w-100 py-2 px-3 text-uppercase text-start d-flex justify-content-between align-items-center gap-2"
            style={PRIMARY_BTN_STYLE}
            onClick={() => openSection(item.section)}
          >
            <span className="d-flex align-items-center gap-2 text-truncate">
              <span aria-hidden="true">{item.icon}</span>
              <span className="text-truncate">{item.label}</span>
            </span>
            <span style={RUSSO_ONE_STYLE} aria-hidden="true">
              ›
            </span>
          </button>
        ))}
      </div>
    </SubScreen>
  );
};
