import React from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { SubScreen } from "../components/SubScreen";

interface GamePageProps {
  community: UserCommunity;
  onBack: () => void;
}

export const GamePage: React.FC<GamePageProps> = ({ community, onBack }) => {
  return (
    <SubScreen title="Игра" onBack={onBack}>
      <div
        data-bs-theme="dark"
        className="card bg-body-tertiary text-light border border-secondary-subtle shadow-sm p-3"
      >
        <p className="text-body-secondary m-0">
          Окно игры для группы <span className="text-info fw-semibold">«{community.title}»</span>.
        </p>
      </div>
    </SubScreen>
  );
};