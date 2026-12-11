import React, { useEffect, useMemo } from "react";
import type { CommunityActionItem, MatchPlayer } from "./matchPage.types";

export interface PlayerActionOrSubModalProps {
  activePlayer: MatchPlayer;
  subMode: boolean;
  actions: CommunityActionItem[];
  actionsLoading: boolean;
  benchPlayers: MatchPlayer[];
  getTeamName: (teamId: string) => string;
  onClose: () => void;
  onEnterSubMode: () => void;
  onExitSubMode: () => void;
  onSelectAction: (action: CommunityActionItem) => void;
  onSubstitute: (replacement: MatchPlayer) => void;
}

function resolveActionWeight(act: CommunityActionItem): number {
  if (typeof act.points === "number" && act.points !== 0) {
    return act.points;
  }
  const deltaSum = (act.deltaLeft ?? 0) + (act.deltaRight ?? 0);
  if (deltaSum !== 0) {
    return deltaSum;
  }
  if (act.title.includes("(+)")) return 1;
  if (act.title.includes("(-)")) return -1;
  return act.points ?? 0;
}

function getActionButtonClass(weight: number): string {
  if (weight > 0) return "btn btn-outline-success text-start py-2 fw-semibold";
  if (weight < 0) return "btn btn-outline-danger text-start py-2 fw-semibold";
  return "btn btn-outline-light text-start py-2";
}

export const PlayerActionOrSubModal: React.FC<PlayerActionOrSubModalProps> = ({
  activePlayer,
  subMode,
  actions,
  actionsLoading,
  benchPlayers,
  getTeamName,
  onClose,
  onEnterSubMode,
  onExitSubMode,
  onSelectAction,
  onSubstitute,
}) => {
  const sortedActions = useMemo(() => {
    return actions
      .map((act, index) => ({
        act,
        weight: resolveActionWeight(act),
        index,
      }))
      .sort((a, b) => {
        if (b.weight !== a.weight) {
          return b.weight - a.weight;
        }
        const byTitle = a.act.title.localeCompare(b.act.title, "ru", {
          sensitivity: "base",
        });
        return byTitle !== 0 ? byTitle : a.index - b.index;
      })
      .map((entry) => ({ act: entry.act, weight: entry.weight }));
  }, [actions]);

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
        if (subMode) {
          onExitSubMode();
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, onExitSubMode, subMode]);

  return (
    <>
      <div className="modal-backdrop show" />
      <div
        className="modal fade show d-block"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onClick={onClose}
      >
        <div
          className="modal-dialog modal-dialog-centered px-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-content bg-dark text-light border border-secondary">
            <div className="modal-header border-secondary">
              <div>
                <h5 className="modal-title fs-6 fw-bold mb-0">{activePlayer.name}</h5>
                <div className="small text-secondary">
                  {getTeamName(activePlayer.teamId)}
                </div>
              </div>
              <button
                type="button"
                className="btn-close btn-close-white"
                aria-label="Закрыть"
                onClick={onClose}
              />
            </div>

            <div className="modal-body">
              {!subMode ? (
                <>
                  <div className="small text-secondary mb-2">Активности</div>
                  {actionsLoading ? (
                    <div className="small text-secondary py-2">Загрузка...</div>
                  ) : sortedActions.length === 0 ? (
                    <div className="small text-secondary py-2">
                      Нет активностей в сообществе
                    </div>
                  ) : (
                    <div className="d-grid gap-2 mb-3">
                      {sortedActions.map(({ act, weight }) => (
                        <button
                          key={act.id}
                          type="button"
                          className={getActionButtonClass(weight)}
                          onClick={() => onSelectAction(act)}
                        >
                          {act.title}
                        </button>
                      ))}
                    </div>
                  )}

                  <hr className="border-secondary" />

                  <button
                    type="button"
                    className="btn btn-warning text-dark w-100 py-2 fw-semibold"
                    onClick={onEnterSubMode}
                  >
                    ⇄ Замена
                  </button>
                </>
              ) : (
                <>
                  <div className="small text-secondary mb-2">
                    Выберите игрока для замены ({activePlayer.name})
                  </div>
                  {benchPlayers.length === 0 ? (
                    <div className="small text-secondary py-2 mb-3">
                      Нет доступных игроков для замены
                    </div>
                  ) : (
                    <div className="d-grid gap-2 mb-3">
                      {benchPlayers.map((candidate) => (
                        <button
                          key={candidate.id}
                          type="button"
                          className="btn btn-outline-info text-start py-2"
                          onClick={() => onSubstitute(candidate)}
                        >
                          {candidate.name}{" "}
                          <span className="small text-secondary">
                            ({getTeamName(candidate.teamId)})
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    className="btn btn-outline-secondary text-light w-100 py-2"
                    onClick={onExitSubMode}
                  >
                    Назад к активностям
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
