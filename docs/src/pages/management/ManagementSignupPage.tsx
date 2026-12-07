import React from "react";
import type { UserCommunity } from "../../features/communities/communities.api";
import { SubScreen } from "../../components/SubScreen";

interface ManagementSignupPageProps {
  community: UserCommunity;
  onBack: () => void;
}

export const ManagementSignupPage: React.FC<ManagementSignupPageProps> = ({
  community,
  onBack,
}) => {
  return (
    <SubScreen title="Запись" onBack={onBack}>
      <p className="text-body-secondary m-0">
        Управление записью для группы «{community.title}».
      </p>
    </SubScreen>
  );
};