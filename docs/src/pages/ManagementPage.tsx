import React from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { SubScreen } from "../components/SubScreen";

interface ManagementPageProps {
  community: UserCommunity;
  onBack: () => void;
}

export const ManagementPage: React.FC<ManagementPageProps> = ({ community, onBack }) => {
  return (
    <SubScreen title="Управление" onBack={onBack}>
      <p className="text-body-secondary m-0">
        Окно управления для группы «{community.title}».
      </p>
    </SubScreen>
  );
};