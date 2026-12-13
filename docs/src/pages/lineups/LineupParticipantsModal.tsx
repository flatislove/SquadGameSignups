import React, { useEffect, useMemo } from "react";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../live_match/matchPage.types";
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
  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const sortedParticipants = useMemo(
    () =>
      [...participants].sort((a, b) =>
        a.name.localeCompare(b.name, "ru", { sensitivity: "base" })
      ),
    [participants]
  );

  const targetTeamPlayers = useMemo(() => {
    const team = teams.find((t) => t.id === targetTeamId);
    return new Set(team?.playerIds ?? []);
  }, [teams, targetTeamId]);

  return (
    <div data-bs-theme="dark" className="text-light">
      <div className="modal-backdrop show" />
      <div
        className="modal show d-block"
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        onClick={onClose}
      >
        <div
          className="modal-dialog modal-dialog-centered modal-dialog-scrollable"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-content bg-body-tertiary text-light border border-secondary-subtle rounded-3">
            <div className="modal-header border-secondary">
              <h5
                className="modal-title text-uppercase"
                style={{ ...RUSSO_ONE_STYLE, fontVariantNumeric: "tabular-nums" }}
              >
                Участники ({sortedParticipants.length})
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

              {sortedParticipants.length === 0 ? (
                <div className="small text-body-secondary">Участники не найдены</div>
              ) : (
                <div className="d-grid gap-2">
                  {sortedParticipants.map((player) => {
                    const assignedTeam = teamByPlayerId.get(player.id);
                    const alreadyInTarget = targetTeamPlayers.has(player.id);
                    const cleanUsername = player.username
                      ? `@${player.username.replace(/^@/, "")}`
                      : "";
                    const metaParts = [cleanUsername, assignedTeam].filter(Boolean);
                    return (
                      <div
                        key={player.id}
                        className="bg-body-tertiary border border-secondary-subtle rounded-3 px-3 py-2 d-flex justify-content-between align-items-center gap-2"
                      >
                        <div className="flex-grow-1 min-w-0 overflow-hidden">
                          <div className="fw-semibold text-truncate">
                            {player.name}
                          </div>
                          {metaParts.length > 0 && (
                            <div
                              className="small text-truncate"
                              style={{
                                color: assignedTeam ? ACCENT_COLOR : "#adb5bd",
                              }}
                            >
                              {metaParts.join(" · ")}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm d-inline-flex align-items-center justify-content-center p-0 flex-shrink-0"
                          style={{
                            ...PRIMARY_BTN_STYLE,
                            width: "32px",
                            height: "32px",
                          }}
                          disabled={!targetTeamId || isSaving || alreadyInTarget}
                          aria-label={
                            alreadyInTarget ? "В составе" : "Добавить в состав"
                          }
                          title={
                            alreadyInTarget ? "В составе" : "Добавить в состав"
                          }
                          onClick={() => onQuickAssign(player.id, targetTeamId)}
                        >
                          {alreadyInTarget ? (
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              width="15"
                              height="15"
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
                              width="15"
                              height="15"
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
                              <line x1="19" y1="8" x2="19" y2="14" />
                              <line x1="22" y1="11" x2="16" y2="11" />
                            </svg>
                          )}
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
