import React, { useEffect, useState } from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { isManagerRole } from "../shared/community-role";
import { SubScreen } from "../components/SubScreen";
import { SettingsParticipantsPage } from "./settings/SettingsParticipantsPage";
import { SettingsVenuesPage } from "./settings/SettingsVenuesPage";
import { SettingsDataPage } from "./settings/SettingsDataPage";
import { SettingsActivityPage } from "./settings/SettingsActivityPage";
import {
  DARK_INK_COLOR,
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
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

const VenuesIcon: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
    <circle cx="12" cy="10" r="3" />
  </svg>
);

const ActivitiesIcon: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
);

const PresetsIcon: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l-.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

const ChevronRightIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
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
  apiBaseUrl,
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
        <div
          data-bs-theme="dark"
          className="card bg-body-tertiary border border-secondary-subtle text-light rounded-3"
        >
          <div className="card-body p-3">
            <div
              className="alert alert-warning py-2 px-3 small mb-0"
              role="alert"
            >
              Раздел «Настройки» доступен только организаторам и администраторам
              сообщества.
            </div>
          </div>
        </div>
      </SubScreen>
    );
  }

  if (section === "participants") {
    return (
      <SettingsParticipantsPage
        community={community}
        apiBaseUrl={apiBaseUrl}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "venues") {
    return (
      <SettingsVenuesPage
        community={community}
        apiBaseUrl={apiBaseUrl}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "activities") {
    return (
      <SettingsActivityPage
        community={community}
        apiBaseUrl={apiBaseUrl}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "data") {
    return (
      <SettingsDataPage
        community={community}
        apiBaseUrl={apiBaseUrl}
        onBack={() => setSection(null)}
      />
    );
  }

  return (
    <SubScreen title="Настройки" onBack={onBack}>
      <div
        data-bs-theme="dark"
        className="card bg-body-tertiary border border-secondary-subtle text-light rounded-3"
      >
        <div className="card-body p-3">
          <div className="bg-dark border border-secondary rounded-3 p-3 d-grid gap-3">
            {SECTION_ITEMS.map((item) => (
              <button
                key={item.key}
                type="button"
                className="btn w-100 text-uppercase text-start px-3 d-flex align-items-center justify-content-between gap-2"
                style={{
                  ...PRIMARY_BTN_STYLE,
                  minHeight: "48px",
                  paddingTop: "0.6rem",
                  paddingBottom: "0.6rem",
                }}
                onClick={() => setSection(item.key)}
              >
                <span className="d-flex align-items-center gap-2 text-truncate">
                  {item.icon}
                  <span className="text-truncate">{item.label}</span>
                </span>
                <ChevronRightIcon />
              </button>
            ))}
          </div>
        </div>
      </div>
    </SubScreen>
  );
};
