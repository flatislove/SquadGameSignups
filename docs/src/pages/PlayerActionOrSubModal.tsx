import React from "react";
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
  return (
    <div
      className="modal fade show d-block bg-dark bg-opacity-75"
      role="dialog"
      aria-modal="true"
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
              <div className="small text-secondary">{getTeamName(activePlayer.teamId)}</div>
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
                ) : actions.length === 0 ? (
                  <div className="small text-secondary py-2">
                    Нет активностей в сообществе
                  </div>
                ) : (
                  <div className="d-grid gap-2 mb-3">
                    {actions.map((act) => (
                      <button
                        key={act.id}
                        type="button"
                        className="btn btn-outline-light text-start py-2"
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
  );
};