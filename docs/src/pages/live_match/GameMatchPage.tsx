import React, { useEffect, useRef, useState } from "react";
import { MatchModals } from "./MatchModals";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
  type GameMatchPageProps,
} from "./matchPage.types";
import { MatchPlayersAndLogSection } from "./MatchPlayersAndLogSection";
import { MatchScoreboardSection } from "./MatchScoreboardSection";
import { useMatchTrackerController } from "./useMatchTrackerController";
import {
  COMMUNITY_SETTINGS_UPDATED_EVENT,
  getScoreboardConfig,
} from "../../shared/scoreboard-settings";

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

  const resolvedCommunityId = String(communityId ?? "");
  const [justPublished, setJustPublished] = useState(false);
  const [scoreboardEnabled, setScoreboardEnabled] = useState<boolean>(
    () => getScoreboardConfig(resolvedCommunityId).scoreboardEnabled,
  );
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    ensureRussoOneFontLoaded();
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const syncScoreboardFlag = () => {
      setScoreboardEnabled(
        getScoreboardConfig(resolvedCommunityId).scoreboardEnabled,
      );
    };
    syncScoreboardFlag();

    const handleSettingsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ communityId?: string }>).detail;
      if (!detail?.communityId || detail.communityId === resolvedCommunityId) {
        syncScoreboardFlag();
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (!event.key || event.key.endsWith(`_${resolvedCommunityId}`)) {
        syncScoreboardFlag();
      }
    };

    window.addEventListener(COMMUNITY_SETTINGS_UPDATED_EVENT, handleSettingsUpdated);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(
        COMMUNITY_SETTINGS_UPDATED_EVENT,
        handleSettingsUpdated,
      );
      window.removeEventListener("storage", handleStorage);
    };
  }, [resolvedCommunityId]);

  useEffect(() => {
    if (!c.liveTableStatus || c.isPublishingLiveTable) return;
    setJustPublished(true);
    const timer = window.setTimeout(() => {
      if (isMountedRef.current) {
        setJustPublished(false);
      }
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [c.liveTableStatus, c.isPublishingLiveTable]);

  const onPublishClick = async () => {
    if (!isMountedRef.current) return;
    setJustPublished(false);
    await c.handlePublishOrUpdateLiveTable();
    if (isMountedRef.current && !c.errorMessage) {
      setJustPublished(true);
    }
  };

  return (
    <div
      data-bs-theme="dark"
      className="container py-2 bg-body-tertiary border border-secondary-subtle text-light rounded-3 d-flex flex-column overflow-hidden"
      style={{ height: "100dvh", maxHeight: "100dvh" }}
    >
      <div className="d-flex align-items-center justify-content-between gap-2 mb-2 flex-shrink-0">
        <button
          type="button"
          className="btn btn-sm text-uppercase flex-shrink-0"
          style={PRIMARY_BTN_STYLE}
          onClick={onBack}
        >
          ← Назад
        </button>

        <div className="d-flex align-items-center justify-content-center gap-1 flex-grow-1 min-w-0">
          <span
            className="badge border text-uppercase text-truncate"
            style={{
              ...RUSSO_ONE_STYLE,
              backgroundColor: ACCENT_COLOR,
              borderColor: DARK_INK_COLOR,
              color: DARK_INK_COLOR,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            Матч №{c.matchNumber}
          </span>
          <span
            className="d-inline-flex align-items-center justify-content-center flex-shrink-0"
            style={{
              width: "20px",
              height: "20px",
              visibility: c.isSyncingLiveMatch ? "visible" : "hidden",
            }}
          >
            <span
              className="spinner-border spinner-border-sm text-warning"
              role="status"
              aria-label="Синхронизация лайв-матча"
            />
          </span>
        </div>

        <div className="d-flex align-items-center gap-1 flex-shrink-0">
          <button
            type="button"
            className="btn btn-sm d-inline-flex align-items-center justify-content-center p-0"
            style={{
              ...PRIMARY_BTN_STYLE,
              width: "34px",
              height: "34px",
            }}
            aria-label="Составы"
            title="Составы"
            onClick={onOpenLineups}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ color: DARK_INK_COLOR }}
              aria-hidden="true"
            >
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </button>

          <button
            type="button"
            className="btn btn-sm d-inline-flex align-items-center justify-content-center p-0"
            style={{
              ...PRIMARY_BTN_STYLE,
              width: "34px",
              height: "34px",
            }}
            aria-label="Обновить"
            title="Обновить"
            disabled={c.isPublishingLiveTable || c.isSyncingLiveMatch}
            onClick={() => void onPublishClick()}
          >
            {c.isPublishingLiveTable ? (
              <span
                className="spinner-border spinner-border-sm"
                style={{ color: DARK_INK_COLOR }}
                role="status"
                aria-hidden="true"
              />
            ) : justPublished ? (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ color: DARK_INK_COLOR }}
                aria-hidden="true"
              >
                <path d="M20 6 9 17l-5-5" />
              </svg>
            ) : (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ color: DARK_INK_COLOR }}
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

      <div className="flex-shrink-0 bg-dark border border-secondary rounded-3 p-2 mb-2">
        {scoreboardEnabled ? (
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
        ) : (
          <div className="row g-2 mb-2">
            <div className="col-6">
              <select
                aria-label="Левая команда"
                className="form-select form-select-sm bg-body-tertiary text-light border-secondary"
                style={RUSSO_ONE_STYLE}
                value={c.leftTeamId}
                onChange={(e) => c.handleChangeLeftTeam(e.target.value)}
              >
                {c.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-6">
              <select
                aria-label="Правая команда"
                className="form-select form-select-sm bg-body-tertiary text-light border-secondary"
                style={RUSSO_ONE_STYLE}
                value={c.rightTeamId}
                onChange={(e) => c.handleChangeRightTeam(e.target.value)}
              >
                {c.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      <div
        className="flex-grow-1 d-flex flex-column overflow-hidden bg-dark border border-secondary rounded-3 p-2"
        style={{ minHeight: 0 }}
      >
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
        substitutions={c.substitutions}
        getTeamName={c.getTeamName}
        onClosePlayerModal={() => {
          c.setSubMode(false);
          c.setActivePlayer(null);
        }}
        onEnterSubMode={() => c.setSubMode(true)}
        onExitSubMode={() => c.setSubMode(false)}
        onSelectAction={(act) => void c.handleSelectAction(act)}
        onSubstitute={(candidate) => void c.handleSubstitute(candidate)}
        onRevertSubstitution={() => void c.handleRevertSubstitution()}
        onToggleSubPlayedMostOfGame={c.handleToggleSubPlayedMostOfGame}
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
