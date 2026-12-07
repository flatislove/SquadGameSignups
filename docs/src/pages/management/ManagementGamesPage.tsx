import React from "react";
import type { UserCommunity } from "../../features/communities/communities.api";
import { SubScreen } from "../../components/SubScreen";

interface ManagementGamesPageProps {
  community: UserCommunity;
  onBack: () => void;
}

export const ManagementGamesPage: React.FC<ManagementGamesPageProps> = ({
  community,
  onBack,
}) => {
  return (
    <SubScreen title="Игры" onBack={onBack}>
      <p className="text-body-secondary m-0">
        Управление играми для группы «{community.title}».
      </p>
    </SubScreen>
  );
};