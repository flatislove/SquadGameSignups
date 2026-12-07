import React from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { SubScreen } from "../components/SubScreen";

interface SettingsPageProps {
  community: UserCommunity;
  onBack: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ community, onBack }) => {
  return (
    <SubScreen title="Настройки" onBack={onBack}>
      <p className="text-body-secondary m-0">
        Окно настроек для группы «{community.title}».
      </p>
    </SubScreen>
  );
};