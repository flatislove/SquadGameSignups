import React, { useEffect, useState } from "react";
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

  const [justPublished, setJustPublished] = useState(false);

  useEffect(() => {
    if (!c.liveTableStatus || c.isPublishingLiveTable) return;
    setJustPublished(true);
    const timer = window.setTimeout(() => {
      setJustPublished(false);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [c.liveTableStatus, c.isPublishingLiveTable]);

  const onPublishClick = async () => {
    setJustPublished(false);
    await c.handlePublishOrUpdateLiveTable();
    setJustPublished(true);
  };

  return (
    <div
      className="container py-2 text-light d-flex flex-column overflow-hidden"
      style={{ height: "100dvh", maxHeight: "100dvh" }}
    >
      <div className="d-flex align-items-center justify-content-between gap-2 mb-2 flex-shrink-0">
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

      <div className="d-flex gap-2 align-items-stretch mb-2 flex-shrink-0">
        <button
          type="button"
          className="btn btn-outline-info flex-grow-1 py-2 fw-semibold"
          onClick={onOpenLineups}
        >
          Составы
        </button>

        <button
          type="button"
          className={`btn ${
            justPublished ? "btn-success text-white" : "btn-outline-success"
          } d-inline-flex align-items-center justify-content-center p-0 flex-shrink-0`}
          style={{ width: "42px", height: "42px" }}
          aria-label="Опубликовать или обновить"
          disabled={c.isPublishingLiveTable || c.isSyncingLiveMatch}
          onClick={() => void onPublishClick()}
        >
          {c.isPublishingLiveTable ? (
            <span
              className="spinner-border spinner-border-sm"
              role="status"
              aria-hidden="true"
            />
          ) : justPublished ? (
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M20 6 9 17l-5-5" />
            </svg>
          ) : (
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 16h5v5" />
            </svg>
          )}
        </button>
      </div>

      {c.statusMessage && !c.finishModalOpen && (
        <div className="alert alert-success py-1 px-2 small mb-2 flex-shrink-0">
          {c.statusMessage}
        </div>
      )}

      {c.errorMessage && !c.finishModalOpen && (
        <div className="alert alert-danger py-1 px-2 small mb-2 flex-shrink-0">
          {c.errorMessage}
        </div>
      )}

      <div className="flex-shrink-0">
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
      </div>

      <div className="flex-grow-1 d-flex flex-column overflow-hidden" style={{ minHeight: 0 }}>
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
      </div>

      <MatchModals
        activePlayer={c.activePlayer}
        subMode={c.subMode}
        actions={c.actions}
        actionsLoading={c.actionsLoading}
        benchPlayers={c.benchPlayers}
        getTeamName={c.getTeamName}
        onClosePlayerModal={() => {
          c.setSubMode(false);
          c.setActivePlayer(null);
        }}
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
