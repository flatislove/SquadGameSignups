import React from "react";
import type { UserCommunity } from "../../features/communities/communities.api";
import { SubScreen } from "../../components/SubScreen";

interface SettingsDataPageProps {
  community: UserCommunity;
  onBack: () => void;
}

export const SettingsDataPage: React.FC<SettingsDataPageProps> = ({
  community,
  onBack,
}) => {
  return (
    <SubScreen title="Данные" onBack={onBack}>
      <p className="text-body-secondary m-0">
        Управление данными для группы «{community.title}».
      </p>
    </SubScreen>
  );
};