import React from "react";
import type { LineupTeam, SignupPlayer } from "./lineups.utils";

export interface LineupParticipantsModalProps {
  participants: SignupPlayer[];
  teams: LineupTeam[];
  teamByPlayerId: Map<string, string>;
  searchQuery: string;
  targetTeamId: string;
  isSaving: boolean;
  onSearchChange: (value: string) => void;
  onTargetTeamChange: (teamId: string) => void;
  onQuickAssign: (playerId: string, teamId: string) => void;
  onClose: () => void;
}

export const LineupParticipantsModal: React.FC<LineupParticipantsModalProps> = ({
  participants,
  teams,
  teamByPlayerId,
  searchQuery,
  targetTeamId,
  isSaving,
  onSearchChange,
  onTargetTeamChange,
  onQuickAssign,
  onClose,
}) => {
  return (
    <>
      <div className="modal-backdrop show" />
      <div
        className="modal show d-block"
        tabIndex={-1}
        role="dialog"
        onClick={onClose}
      >
        <div
          className="modal-dialog modal-dialog-centered modal-dialog-scrollable"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-content bg-dark text-light border-secondary">
            <div className="modal-header border-secondary">
              <h5 className="modal-title">Участники ({participants.length})</h5>
              <button
                type="button"
                className="btn-close btn-close-white"
                aria-label="Закрыть"
                onClick={onClose}
              />
            </div>
            <div className="modal-body">
              <div className="row g-2 mb-3">
                <div className="col-7">
                  <input
                    type="text"
                    className="form-control form-control-sm bg-dark text-light border-secondary"
                    placeholder="Поиск игрока..."
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                  />
                </div>
                <div className="col-5">
                  <select
                    aria-label="Команда для добавления"
                    className="form-select form-select-sm bg-dark text-light border-secondary"
                    value={targetTeamId}
                    onChange={(e) => onTargetTeamChange(e.target.value)}
                  >
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        В {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {participants.length === 0 ? (
                <div className="small text-secondary">Участники не найдены</div>
              ) : (
                <div className="d-grid gap-2">
                  {participants.map((player) => {
                    const assignedTeam = teamByPlayerId.get(player.id);
                    const cleanUsername = player.username
                      ? `@${player.username.replace(/^@/, "")}`
                      : "";
                    return (
                      <div
                        key={player.id}
                        className="border border-secondary rounded px-3 py-2 d-flex justify-content-between align-items-center gap-2"
                      >
                        <div className="min-w-0">
                          <div className="fw-semibold text-truncate">
                            {player.name}
                          </div>
                          <div className="small text-secondary text-truncate">
                            {cleanUsername}
                            {assignedTeam ? ` · ${assignedTeam}` : ""}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-info text-nowrap"
                          disabled={!targetTeamId || isSaving}
                          onClick={() => onQuickAssign(player.id, targetTeamId)}
                        >
                          + В состав
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="modal-footer border-secondary">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onClose}
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
