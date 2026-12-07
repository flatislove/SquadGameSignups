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
      <p className="text-body-secondary m-0">
        Окно игры для группы «{community.title}».
      </p>
    </SubScreen>
  );
};