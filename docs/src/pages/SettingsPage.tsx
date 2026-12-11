import React, { useEffect, useState } from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { isManagerRole } from "../shared/community-role";
import { SubScreen } from "../components/SubScreen";
import { SettingsParticipantsPage } from "./settings/SettingsParticipantsPage";
import { SettingsVenuesPage } from "./settings/SettingsVenuesPage";
import { SettingsDataPage } from "./settings/SettingsDataPage";
import { SettingsActivityPage } from "./settings/SettingsActivityPage";

type SettingsSection = "participants" | "venues" | "activities" | "data";

interface SettingsPageProps {
  community: UserCommunity;
  apiBaseUrl?: string;
  onBack: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  community,
  onBack,
}) => {
  const [section, setSection] = useState<SettingsSection | null>(null);
  const communityId = String(community.id);
  const isManager = isManagerRole(community.role);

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
      <div data-bs-theme="dark" className="d-grid gap-2">
        <button
          type="button"
          className="btn btn-info text-dark fw-semibold text-start py-2 px-3"
          onClick={() => setSection("participants")}
        >
          Участники
        </button>
        <button
          type="button"
          className="btn btn-info text-dark fw-semibold text-start py-2 px-3"
          onClick={() => setSection("venues")}
        >
          Площадки
        </button>
        <button
          type="button"
          className="btn btn-info text-dark fw-semibold text-start py-2 px-3"
          onClick={() => setSection("activities")}
        >
          Активности
        </button>
        <button
          type="button"
          className="btn btn-info text-dark fw-semibold text-start py-2 px-3"
          onClick={() => setSection("data")}
        >
          Предустановки
        </button>
      </div>
    </SubScreen>
  );
};
