import React, { useEffect } from "react";
import {
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../live_match/matchPage.types";
import { LineupPlayerPickerModal } from "../live_match/LineupPlayerPickerModal";
import { LineupParticipantsModal } from "./LineupParticipantsModal";
import { LineupBalanceModal } from "./LineupBalanceModal";
import { LineupTeamCard } from "./LineupTeamCard";
import { LineupsAutoSplitModal } from "./LineupsAutoSplitModal";
import { LineupsHeaderBar } from "./LineupsHeaderBar";
import { useGameLineupsController } from "./useGameLineupsController";
import type {
  LineupTeam,
  MatchLineupPlayer,
  MatchLineupTeam,
} from "./lineups.utils";

export type {
  LineupTeam,
  MatchLineupPlayer,
  MatchLineupTeam,
  SignupPlayer,
} from "./lineups.utils";

export interface GameLineupsPageProps {
  gameId: string;
  communityId: string;
  apiBaseUrl?: string;
  token?: string;
  initialTeams?: LineupTeam[];
  onLineupsChange?: (payload: {
    teams: LineupTeam[];
    matchTeams: MatchLineupTeam[];
    matchPlayers: MatchLineupPlayer[];
  }) => void;
  onBack: () => void;
}

export const GameLineupsPage: React.FC<GameLineupsPageProps> = ({
  gameId,
  communityId,
  apiBaseUrl = "",
  token,
  initialTeams,
  onLineupsChange,
  onBack,
}) => {
  const c = useGameLineupsController({
    gameId,
    communityId,
    apiBaseUrl,
    token,
    initialTeams,
    onLineupsChange,
  });

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  return (
    <div
      data-bs-theme="dark"
      className="container py-3 bg-body-tertiary border border-secondary-subtle text-light rounded-3"
    >
      <LineupsHeaderBar
        playersCount={c.signedUpPlayers.length}
        teamsCount={c.teams.length}
        isBalancing={c.isBalancing}
        isSaving={c.isSaving}
        onBack={onBack}
        onOpenAutoSplit={c.openAutoSplitModal}
        onToggleNewTeam={c.toggleNewTeamForm}
        onOpenParticipants={() => c.setIsParticipantsModalOpen(true)}
      />

      {c.statusMessage && (
        <div className="alert alert-success py-2 small mb-3">
          {c.statusMessage}
        </div>
      )}
      {c.errorMessage && (
        <div className="alert alert-danger py-2 small mb-3">
          {c.errorMessage}
        </div>
      )}
      {c.balanceError && (
        <div className="alert alert-danger py-2 small mb-3">
          {c.balanceError}
        </div>
      )}

      {c.isNewTeamOpen && (
        <div className="input-group mb-3">
          <input
            type="text"
            className="form-control bg-dark text-light border-secondary"
            placeholder="Название новой команды"
            value={c.newTeamName}
            onChange={(e) => c.setNewTeamName(e.target.value)}
            onKeyDown={c.handleNewTeamKeyDown}
          />
          <button
            type="button"
            className="btn text-uppercase"
            style={PRIMARY_BTN_STYLE}
            onClick={c.handleAddTeam}
          >
            Создать
          </button>
        </div>
      )}

      <div className="card bg-dark text-light border border-secondary p-3 mb-3 rounded-3">
        <div className="text-uppercase mb-2" style={RUSSO_ONE_STYLE}>
          Команды
        </div>

        <div className="d-grid gap-3">
          {c.teams.map((team) => (
            <LineupTeamCard
              key={team.id}
              team={team}
              playerMap={c.playerMap}
              canRemoveTeam={c.teams.length > 1}
              onRenameTeam={c.handleRenameTeam}
              onOpenAddPlayers={c.openAddPlayersModal}
              onRemoveTeam={c.handleRemoveTeam}
              onRemovePlayer={(teamId, playerId) =>
                void c.removePlayerFromTeam(teamId, playerId)
              }
            />
          ))}
        </div>

        <button
          type="button"
          className="btn w-100 py-2 text-uppercase mt-3"
          style={PRIMARY_BTN_STYLE}
          disabled={c.isSaving}
          onClick={() => void c.persistRosters(c.teams)}
        >
          {c.isSaving ? "Сохранение составов..." : "Сохранить составы в БД"}
        </button>
      </div>

      <button
        type="button"
        className="btn w-100 py-2 text-uppercase"
        style={PRIMARY_BTN_STYLE}
        disabled={c.isSaving}
        onClick={async () => {
          const ok = await c.persistRosters(c.teams);
          if (ok) {
            onBack();
          }
        }}
      >
        Вернуться к матчу
      </button>

      {c.isAutoSplitConfigOpen && (
        <LineupsAutoSplitModal
          teamCountInput={c.autoTeamCountInput}
          playersPerTeamInput={c.autoPlayersPerTeamInput}
          availablePlayersCount={c.signedUpPlayers.length}
          isValid={c.isAutoSplitConfigValid}
          isBalancing={c.isBalancing}
          onChangeTeamCount={c.setAutoTeamCountInput}
          onChangePlayersPerTeam={c.setAutoPlayersPerTeamInput}
          onConfirm={() =>
            void c.runBalanceWithConfig(
              c.parsedTeamCount,
              c.parsedPlayersPerTeam
            )
          }
          onClose={() => c.setIsAutoSplitConfigOpen(false)}
        />
      )}

      {c.isParticipantsModalOpen && (
        <LineupParticipantsModal
          participants={c.filteredParticipants}
          teams={c.teams}
          teamByPlayerId={c.teamByPlayerId}
          searchQuery={c.participantSearch}
          targetTeamId={c.targetTeamForQuickAdd}
          isSaving={c.isSaving}
          onSearchChange={c.setParticipantSearch}
          onTargetTeamChange={c.setTargetTeamForQuickAdd}
          onQuickAssign={(playerId, teamId) =>
            void c.handleQuickAssignPlayer(playerId, teamId)
          }
          onClose={() => c.setIsParticipantsModalOpen(false)}
        />
      )}

      {c.activePickerTeam && (
        <LineupPlayerPickerModal
          team={c.activePickerTeam}
          teams={c.teams}
          signedUpPlayers={c.signedUpPlayers}
          selectedIds={c.selectedIds}
          onTogglePlayer={c.togglePlayerSelection}
          onClose={c.closeAddPlayersModal}
          onConfirm={() => void c.confirmAddPlayers()}
        />
      )}

      {c.isBalanceModalOpen && c.balanceVariants.length > 0 && (
        <LineupBalanceModal
          variants={c.balanceVariants}
          selectedVariantIndex={c.selectedBalanceVariant}
          teams={c.teams}
          playerMap={c.playerMap}
          isBusy={c.isBalancing || c.isSaving}
          onSelectVariant={c.setSelectedBalanceVariant}
          onApplyVariant={(idx) => void c.applyBalanceVariant(idx)}
          onClose={() => c.setIsBalanceModalOpen(false)}
        />
      )}
    </div>
  );
};
