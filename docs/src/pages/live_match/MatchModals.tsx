import React, { useEffect } from "react";
import { FinishMatchModal } from "./FinishMatchModal";
import type { CommunityActionItem, MatchPlayer } from "./matchPage.types";
import { PlayerActionOrSubModal } from "./PlayerActionOrSubModal";

export interface MatchModalsProps {
  activePlayer: MatchPlayer | null;
  subMode: boolean;
  actions: CommunityActionItem[];
  actionsLoading: boolean;
  benchPlayers: MatchPlayer[];
  getTeamName: (teamId: string) => string;
  onClosePlayerModal: () => void;
  onEnterSubMode: () => void;
  onExitSubMode: () => void;
  onSelectAction: (action: CommunityActionItem) => void;
  onSubstitute: (replacement: MatchPlayer) => void;
  finishModalOpen: boolean;
  matchNumber: number;
  leftTeamId: string;
  rightTeamId: string;
  finalScoreLeft: string;
  finalScoreRight: string;
  isSubmitting: boolean;
  errorMessage: string | null;
  onChangeFinalScoreLeft: (value: string) => void;
  onChangeFinalScoreRight: (value: string) => void;
  onCloseFinishModal: () => void;
  onConfirmFinish: () => void;
}

function ensureRussoOneFontLoaded(): void {
  if (typeof document === "undefined") {
    return;
  }
  const linkId = "google-font-russo-one";
  if (document.getElementById(linkId)) {
    return;
  }
  const link = document.createElement("link");
  link.id = linkId;
  link.rel = "stylesheet";
  link.href =
    "https://fonts.googleapis.com/css2?family=Russo+One&subset=cyrillic&display=swap";
  document.head.appendChild(link);
}

export const MatchModals: React.FC<MatchModalsProps> = ({
  activePlayer,
  subMode,
  actions,
  actionsLoading,
  benchPlayers,
  getTeamName,
  onClosePlayerModal,
  onEnterSubMode,
  onExitSubMode,
  onSelectAction,
  onSubstitute,
  finishModalOpen,
  matchNumber,
  leftTeamId,
  rightTeamId,
  finalScoreLeft,
  finalScoreRight,
  isSubmitting,
  errorMessage,
  onChangeFinalScoreLeft,
  onChangeFinalScoreRight,
  onCloseFinishModal,
  onConfirmFinish,
}) => {
  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  return (
    <div data-bs-theme="dark" className="text-light">
      {activePlayer && !finishModalOpen && (
        <div className="bg-body-tertiary border border-secondary-subtle rounded-3 p-1">
          <PlayerActionOrSubModal
            activePlayer={activePlayer}
            subMode={subMode}
            actions={actions}
            actionsLoading={actionsLoading}
            benchPlayers={benchPlayers}
            getTeamName={getTeamName}
            onClose={onClosePlayerModal}
            onEnterSubMode={onEnterSubMode}
            onExitSubMode={onExitSubMode}
            onSelectAction={onSelectAction}
            onSubstitute={onSubstitute}
          />
        </div>
      )}

      {finishModalOpen && (
        <div className="bg-body-tertiary border border-secondary-subtle rounded-3 p-1">
          <FinishMatchModal
            matchNumber={matchNumber}
            leftTeamId={leftTeamId}
            rightTeamId={rightTeamId}
            finalScoreLeft={finalScoreLeft}
            finalScoreRight={finalScoreRight}
            isSubmitting={isSubmitting}
            errorMessage={errorMessage}
            getTeamName={getTeamName}
            onChangeFinalScoreLeft={onChangeFinalScoreLeft}
            onChangeFinalScoreRight={onChangeFinalScoreRight}
            onClose={onCloseFinishModal}
            onConfirm={onConfirmFinish}
          />
        </div>
      )}
    </div>
  );
};
