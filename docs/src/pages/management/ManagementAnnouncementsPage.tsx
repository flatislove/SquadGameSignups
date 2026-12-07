import React from "react";
import type { UserCommunity } from "../../features/communities/communities.api";
import { SubScreen } from "../../components/SubScreen";

interface ManagementAnnouncementsPageProps {
  community: UserCommunity;
  onBack: () => void;
}

export const ManagementAnnouncementsPage: React.FC<ManagementAnnouncementsPageProps> = ({
  community,
  onBack,
}) => {
  return (
    <SubScreen title="Анонсы" onBack={onBack}>
      <p className="text-body-secondary m-0">
        Управление анонсами для группы «{community.title}».
      </p>
    </SubScreen>
  );
};