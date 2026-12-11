import React, { useEffect } from "react";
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

const ACCENT_COLOR = "#d98a00";
const DARK_INK_COLOR = "#1e2024";
const RUSSO_ONE_STYLE: React.CSSProperties = {
  fontFamily: '"Russo One", sans-serif',
  fontWeight: 400,
};

const PRIMARY_BTN_STYLE: React.CSSProperties = {
  ...RUSSO_ONE_STYLE,
  backgroundColor: ACCENT_COLOR,
  borderColor: ACCENT_COLOR,
  color: DARK_INK_COLOR,
};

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
  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  return (
    <div data-bs-theme="dark" className="text-light">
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
          <div className="modal-content bg-body-tertiary text-light border border-secondary-subtle rounded-3">
            <div className="modal-header border-secondary">
              <h5 className="modal-title text-uppercase" style={RUSSO_ONE_STYLE}>
                Участники ({participants.length})
              </h5>
              <button
                type="button"
                className="btn-close btn-close-white"
                aria-label="Закрыть"
                onClick={onClose}
              />
            </div>
            <div className="modal-body bg-dark border-top border-bottom border-secondary">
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
                    style={RUSSO_ONE_STYLE}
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
                <div className="small text-body-secondary">Участники не найдены</div>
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
                        className="bg-body-tertiary border border-secondary-subtle rounded-3 px-3 py-2 d-flex justify-content-between align-items-center gap-2"
                      >
                        <div className="min-w-0">
                          <div className="fw-semibold text-truncate">
                            {player.name}
                          </div>
                          <div className="small text-body-secondary text-truncate">
                            {cleanUsername}
                            {assignedTeam ? ` · ${assignedTeam}` : ""}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm text-nowrap text-uppercase"
                          style={PRIMARY_BTN_STYLE}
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
                className="btn text-uppercase"
                style={PRIMARY_BTN_STYLE}
                onClick={onClose}
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
