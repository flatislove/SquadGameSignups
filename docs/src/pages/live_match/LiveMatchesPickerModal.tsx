import React, { useEffect, useMemo } from "react";
import type { MatchWorkspaceResponse } from "../../features/match-tracker/match-tracker.api";

export type LiveWorkspaceMatch = MatchWorkspaceResponse["matches"][number];

export interface LiveMatchesPickerModalProps {
  gameTitle: string;
  liveMatches: LiveWorkspaceMatch[];
  getTeamName: (teamId: string) => string;
  onSelectMatch: (match: LiveWorkspaceMatch) => void;
  onCancel: () => void;
}

export const LiveMatchesPickerModal: React.FC<LiveMatchesPickerModalProps> = ({
  gameTitle,
  liveMatches,
  getTeamName,
  onSelectMatch,
  onCancel,
}) => {
  const orderedMatches = useMemo(
    () => [...liveMatches].sort((a, b) => a.match_order - b.match_order),
    [liveMatches]
  );

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCancel();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  return (
    <>
      <div className="modal-backdrop show" />
      <div
        className="modal fade show d-block"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onClick={onCancel}
      >
        <div
          className="modal-dialog modal-dialog-centered px-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-content bg-dark text-light border border-secondary">
            <div className="modal-header border-secondary">
              <div>
                <h5 className="modal-title fs-6 fw-bold mb-0">
                  Незавершённые матчи в игре
                </h5>
                <div className="small text-secondary">{gameTitle}</div>
              </div>
              <button
                type="button"
                className="btn-close btn-close-white"
                aria-label="Закрыть"
                onClick={onCancel}
              />
            </div>

            <div className="modal-body">
              <div className="small text-secondary mb-2">
                Найдено несколько live-матчей. Выберите, какой продолжить:
              </div>

              {orderedMatches.length === 0 ? (
                <div className="small text-secondary py-2 mb-3">
                  Нет незавершённых матчей
                </div>
              ) : (
                <div className="d-grid gap-2 mb-3">
                  {orderedMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="btn btn-outline-info text-start py-2 px-3 d-flex justify-content-between align-items-center"
                      onClick={() => onSelectMatch(m)}
                    >
                      <div>
                        <div className="fw-semibold">Матч №{m.match_order}</div>
                        <div className="small opacity-75">
                          {getTeamName(m.team_a_id)} — {getTeamName(m.team_b_id)}
                        </div>
                      </div>
                      <span
                        className="badge text-bg-secondary fs-6"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {m.team_a_score}:{m.team_b_score}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                className="btn btn-outline-secondary text-light w-100 py-2"
                onClick={onCancel}
              >
                Отмена
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
