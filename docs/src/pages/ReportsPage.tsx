import React from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { SubScreen } from "../components/SubScreen";

interface ReportsPageProps {
  community: UserCommunity;
  onBack: () => void;
}

export const ReportsPage: React.FC<ReportsPageProps> = ({ community, onBack }) => {
  return (
    <SubScreen title="Отчёты" onBack={onBack}>
      <p className="text-body-secondary m-0">
        Окно отчётов для группы «{community.title}».
      </p>
    </SubScreen>
  );
};