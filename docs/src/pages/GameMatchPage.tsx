import React from "react";
import { MatchModals } from "./MatchModals";
import type { GameMatchPageProps } from "./matchPage.types";
import { MatchPlayersAndLogSection } from "./MatchPlayersAndLogSection";
import { MatchScoreboardSection } from "./MatchScoreboardSection";
import { useMatchTrackerController } from "./useMatchTrackerController";

export type { GameMatchPageProps } from "./matchPage.types";

export const GameMatchPage: React.FC<GameMatchPageProps> = ({
  gameId,
  communityId,
  apiBaseUrl = "",
  token,
  initialTeams,
  initialPlayers,
  initialWorkspace,
  onOpenLineups,
  onBack,
}) => {
  const c = useMatchTrackerController({
    gameId,
    communityId,
    apiBaseUrl,
    token,
    initialTeams,
    initialPlayers,
    initialWorkspace,
  });

  return (
    <div className="container py-3 text-light d-flex flex-column min-vh-100">
      <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
        <button
          type="button"
          className="btn btn-outline-secondary btn-sm text-light"
          onClick={onBack}
        >
          ← Назад
        </button>
        <div className="d-flex align-items-center gap-2">
          {c.isSyncingLiveMatch && (
            <span
              className="spinner-border spinner-border-sm text-info"
              role="status"
              aria-label="Синхронизация лайв-матча"
            />
          )}
          <span className="badge text-bg-secondary">Матч №{c.matchNumber}</span>
        </div>
      </div>

      <button
        type="button"
        className="btn btn-outline-info w-100 py-2 fw-semibold mb-3"
        onClick={onOpenLineups}
      >
        Составы
      </button>

      {c.errorMessage && !c.finishModalOpen && (
        <div className="alert alert-danger py-2 small mb-3">{c.errorMessage}</div>
      )}

      <MatchScoreboardSection
        teams={c.teams}
        leftTeamId={c.leftTeamId}
        rightTeamId={c.rightTeamId}
        scoreLeft={c.scoreLeft}
        scoreRight={c.scoreRight}
        animLeft={c.animLeft}
        animRight={c.animRight}
        getTeamName={c.getTeamName}
        onChangeLeftTeam={c.handleChangeLeftTeam}
        onChangeRightTeam={c.handleChangeRightTeam}
        onSwipeDelta={c.handleSwipeSide}
      />

      <MatchPlayersAndLogSection
        leftPlayers={c.leftPlayers}
        rightPlayers={c.rightPlayers}
        logs={c.logs}
        isUndoing={c.isUndoing}
        onSelectPlayer={(player) => {
          c.setSubMode(false);
          c.setActivePlayer(player);
        }}
        onUndoAction={() => void c.handleUndoAction()}
        onReset={c.handleReset}
        onOpenFinishModal={c.openFinishModal}
      />

      <MatchModals
        activePlayer={c.activePlayer}
        subMode={c.subMode}
        actions={c.actions}
        actionsLoading={c.actionsLoading}
        benchPlayers={c.benchPlayers}
        getTeamName={c.getTeamName}
        onClosePlayerModal={() => c.setActivePlayer(null)}
        onEnterSubMode={() => c.setSubMode(true)}
        onExitSubMode={() => c.setSubMode(false)}
        onSelectAction={(act) => void c.handleSelectAction(act)}
        onSubstitute={(candidate) => void c.handleSubstitute(candidate)}
        finishModalOpen={c.finishModalOpen}
        matchNumber={c.matchNumber}
        leftTeamId={c.leftTeamId}
        rightTeamId={c.rightTeamId}
        finalScoreLeft={c.finalScoreLeft}
        finalScoreRight={c.finalScoreRight}
        isSubmitting={c.isSubmitting}
        errorMessage={c.errorMessage}
        onChangeFinalScoreLeft={c.setFinalScoreLeft}
        onChangeFinalScoreRight={c.setFinalScoreRight}
        onCloseFinishModal={() => c.setFinishModalOpen(false)}
        onConfirmFinish={() => void c.handleConfirmFinish()}
      />
    </div>
  );
};