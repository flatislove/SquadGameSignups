import React, { useEffect, useState } from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { isManagerRole } from "../shared/community-role";
import { SubScreen } from "../components/SubScreen";
import { SettingsParticipantsPage } from "./settings/SettingsParticipantsPage";
import { SettingsVenuesPage } from "./settings/SettingsVenuesPage";
import { SettingsDataPage } from "./settings/SettingsDataPage";
import { SettingsActivityPage } from "./settings/SettingsActivityPage";
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "./live_match/matchPage.types";

type SettingsSection = "participants" | "venues" | "activities" | "data";

interface SettingsPageProps {
  community: UserCommunity;
  apiBaseUrl?: string;
  onBack: () => void;
}

const SECTION_ITEMS: Array<{
  key: SettingsSection;
  label: string;
  icon: string;
}> = [
  { key: "participants", label: "Участники", icon: "👥" },
  { key: "venues", label: "Площадки", icon: "📍" },
  { key: "activities", label: "Активности", icon: "⚡" },
  { key: "data", label: "Предустановки", icon: "⚙️" },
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
        <div
          className="small text-truncate mb-1"
          style={{ color: ACCENT_COLOR }}
        >
          {community.title}
        </div>
        {SECTION_ITEMS.map((item) => (
          <button
            key={item.key}
            type="button"
            className="btn w-100 py-2 px-3 text-uppercase d-flex align-items-center justify-content-between"
            style={PRIMARY_BTN_STYLE}
            onClick={() => setSection(item.key)}
          >
            <span className="d-flex align-items-center gap-2">
              <span aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
            </span>
            <span style={RUSSO_ONE_STYLE} aria-hidden="true">
              →
            </span>
          </button>
        ))}
      </div>
    </SubScreen>
  );
};
