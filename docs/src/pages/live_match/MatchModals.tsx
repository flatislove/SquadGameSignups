import React, { useEffect } from "react";
import { FinishMatchModal } from "./FinishMatchModal";
import {
  ensureRussoOneFontLoaded,
  type CommunityActionItem,
  type MatchPlayer,
  type SubstitutionRecord,
} from "./matchPage.types";
import { PlayerActionOrSubModal } from "./PlayerActionOrSubModal";

export interface MatchModalsProps {
  activePlayer: MatchPlayer | null;
  subMode: boolean;
  actions: CommunityActionItem[];
  actionsLoading: boolean;
  benchPlayers: MatchPlayer[];
  substitutions?: SubstitutionRecord[];
  getTeamName: (teamId: string) => string;
  onClosePlayerModal: () => void;
  onEnterSubMode: () => void;
  onExitSubMode: () => void;
  onSelectAction: (action: CommunityActionItem) => void;
  onSubstitute: (replacement: MatchPlayer) => void;
  onRevertSubstitution?: () => void;
  onToggleSubPlayedMostOfGame?: (subId: string, playedMostOfGame: boolean) => void;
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

export const MatchModals: React.FC<MatchModalsProps> = ({
  activePlayer,
  subMode,
  actions,
  actionsLoading,
  benchPlayers,
  substitutions = [],
  getTeamName,
  onClosePlayerModal,
  onEnterSubMode,
  onExitSubMode,
  onSelectAction,
  onSubstitute,
  onRevertSubstitution,
  onToggleSubPlayedMostOfGame,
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

  if (!activePlayer && !finishModalOpen) {
    return null;
  }

  return (
    <div data-bs-theme="dark" className="text-light">
      {activePlayer && !finishModalOpen && (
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
          onRevertSubstitution={onRevertSubstitution}
        />
      )}

      {finishModalOpen && (
        <FinishMatchModal
          matchNumber={matchNumber}
          leftTeamId={leftTeamId}
          rightTeamId={rightTeamId}
          finalScoreLeft={finalScoreLeft}
          finalScoreRight={finalScoreRight}
          substitutions={substitutions}
          isSubmitting={isSubmitting}
          errorMessage={errorMessage}
          getTeamName={getTeamName}
          onChangeFinalScoreLeft={onChangeFinalScoreLeft}
          onChangeFinalScoreRight={onChangeFinalScoreRight}
          onToggleSubPlayedMostOfGame={onToggleSubPlayedMostOfGame}
          onClose={onCloseFinishModal}
          onConfirm={onConfirmFinish}
        />
      )}
    </div>
  );
};
