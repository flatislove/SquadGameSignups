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
      <div
        data-bs-theme="dark"
        className="card bg-body-tertiary text-light border border-secondary-subtle shadow-sm p-3"
      >
        <p className="text-body-secondary m-0">
          Управление играми для группы <span className="text-info fw-semibold">«{community.title}»</span>.
        </p>
      </div>
    </SubScreen>
  );
};