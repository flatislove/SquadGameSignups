import React from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { SubScreen } from "../components/SubScreen";

interface SignupPageProps {
  community: UserCommunity;
  onBack: () => void;
}

export const SignupPage: React.FC<SignupPageProps> = ({ community, onBack }) => {
  return (
    <SubScreen title="Запись" onBack={onBack}>
      <p className="text-body-secondary m-0">
        Окно записи для группы «{community.title}».
      </p>
    </SubScreen>
  );
};