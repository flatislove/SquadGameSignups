import React from "react";
import type { UserCommunity } from "../../features/communities/communities.api";
import { SubScreen } from "../../components/SubScreen";

interface ManagementSettingsPageProps {
  community: UserCommunity;
  onBack: () => void;
}

export const ManagementSettingsPage: React.FC<ManagementSettingsPageProps> = ({
  community,
  onBack,
}) => {
  return (
    <SubScreen title="Настройки" onBack={onBack}>
      <p className="text-body-secondary m-0">
        Настройки управления для группы «{community.title}».
      </p>
    </SubScreen>
  );
};