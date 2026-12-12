import React, { useEffect, useState } from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { isManagerRole } from "../shared/community-role";
import { SubScreen } from "../components/SubScreen";
import { SettingsParticipantsPage } from "./settings/SettingsParticipantsPage";
import { SettingsVenuesPage } from "./settings/SettingsVenuesPage";
import { SettingsDataPage } from "./settings/SettingsDataPage";
import { SettingsActivityPage } from "./settings/SettingsActivityPage";
import {
  PRIMARY_BTN_STYLE,
  ensureRussoOneFontLoaded,
} from "./live_match/matchPage.types";

type SettingsSection = "participants" | "venues" | "activities" | "data";

interface SettingsPageProps {
  community: UserCommunity;
  apiBaseUrl?: string;
  onBack: () => void;
}

const ParticipantsIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

const VenuesIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
    <circle cx="12" cy="10" r="3" />
  </svg>
);

const ActivitiesIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
);

const PresetsIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

const ChevronRightIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polyline points="9 18 15 12 9 6" />
  </svg>
);

const SECTION_ITEMS: Array<{
  key: SettingsSection;
  label: string;
  icon: React.ReactNode;
}> = [
  { key: "participants", label: "Участники", icon: <ParticipantsIcon /> },
  { key: "venues", label: "Площадки", icon: <VenuesIcon /> },
  { key: "activities", label: "Активности", icon: <ActivitiesIcon /> },
  { key: "data", label: "Предустановки", icon: <PresetsIcon /> },
];

export const SettingsPage: React.FC<SettingsPageProps> = ({
  community,
  onBack,
}) => {
  const [section, setSection] = useState<SettingsSection | null>(null);
  const communityId = String(community.id);
  const isManager = isManagerRole(community.role);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setSection(null);
  }, [communityId]);

  if (!isManager) {
    return (
      <SubScreen title="Настройки" onBack={onBack}>
        <div data-bs-theme="dark" className="alert alert-warning py-2 px-3 small">
          Раздел «Настройки» доступен только организаторам и администраторам сообщества.
        </div>
      </SubScreen>
    );
  }

  if (section === "participants") {
    return (
      <SettingsParticipantsPage
        community={community}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "venues") {
    return (
      <SettingsVenuesPage
        community={community}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "activities") {
    return (
      <SettingsActivityPage
        community={community}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "data") {
    return (
      <SettingsDataPage
        community={community}
        onBack={() => setSection(null)}
      />
    );
  }

  return (
    <SubScreen title="Настройки" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light d-grid gap-2">
        {SECTION_ITEMS.map((item) => {
          const isDisabled = !isManager;
          return (
            <button
              key={item.key}
              type="button"
              className="btn w-100 py-2 px-3 text-uppercase d-flex align-items-center justify-content-between"
              style={{
                ...PRIMARY_BTN_STYLE,
                ...(isDisabled ? { opacity: 0.55, cursor: "not-allowed" } : {}),
              }}
              aria-disabled={isDisabled}
              onClick={() => {
                if (!isDisabled) {
                  setSection(item.key);
                }
              }}
            >
              <span className="d-flex align-items-center gap-2">
                {item.icon}
                <span>{item.label}</span>
              </span>
              <ChevronRightIcon />
            </button>
          );
        })}
      </div>
    </SubScreen>
  );
};
