import React from "react";
import type { CommunityActionItem, MatchPlayer } from "./GameMatchPage";

export interface MatchModalsProps {
  activePlayer: MatchPlayer | null;
  subMode: boolean;
  actions: CommunityActionItem[];
  actionsLoading: boolean;
  benchPlayers: MatchPlayer[];
  getTeamName: (teamId: string) => string;
  onClosePlayerModal: () => void;
  onEnterSubMode: () => void;
  onExitSubMode: () => void;
  onSelectAction: (action: CommunityActionItem) => void;
  onSubstitute: (replacement: MatchPlayer) => void;
  finishModalOpen: boolean;
  matchNumber: number;
  leftTeamId: string;
  rightTeamId: string;
  finalScoreLeft: string;
  finalScoreRight: string;
  isSubmitting: boolean;
  errorMessage: string | null;
  onChangeFinalScoreLeft: (value: string) => void;
  onChangeFinalScoreRight: (value: string) => void;
  onCloseFinishModal: () => void;
  onConfirmFinish: () => void;
}

export const MatchModals: React.FC<MatchModalsProps> = ({
  activePlayer,
  subMode,
  actions,
  actionsLoading,
  benchPlayers,
  getTeamName,
  onClosePlayerModal,
  onEnterSubMode,
  onExitSubMode,
  onSelectAction,
  onSubstitute,
  finishModalOpen,
  matchNumber,
  leftTeamId,
  rightTeamId,
  finalScoreLeft,
  finalScoreRight,
  isSubmitting,
  errorMessage,
  onChangeFinalScoreLeft,
  onChangeFinalScoreRight,
  onCloseFinishModal,
  onConfirmFinish,
}) => {
  return (
    <>
      {activePlayer && (
        <div
          className="modal fade show d-block bg-dark bg-opacity-75"
          role="dialog"
          aria-modal="true"
          onClick={onClosePlayerModal}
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
                  onClick={onClosePlayerModal}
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
      )}

      {finishModalOpen && (
        <div
          className="modal fade show d-block bg-dark bg-opacity-75"
          role="dialog"
          aria-modal="true"
          onClick={() => !isSubmitting && onCloseFinishModal()}
        >
          <div
            className="modal-dialog modal-dialog-centered px-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-content bg-dark text-light border border-secondary">
              <div className="modal-header border-secondary">
                <h5 className="modal-title fs-6 fw-bold mb-0">
                  Завершение матча №{matchNumber}
                </h5>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  aria-label="Закрыть"
                  disabled={isSubmitting}
                  onClick={onCloseFinishModal}
                />
              </div>

              <div className="modal-body">
                <div className="small text-secondary mb-3">
                  Счёт подставлен — при необходимости измените и подтвердите завершение.
                </div>

                <div className="row g-2 mb-3">
                  <div className="col-6">
                    <label className="form-label small text-secondary">
                      {getTeamName(leftTeamId)}
                    </label>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      className="form-control form-control-lg bg-dark text-light border-secondary text-center fw-bold"
                      value={finalScoreLeft}
                      onChange={(e) => onChangeFinalScoreLeft(e.target.value)}
                    />
                  </div>
                  <div className="col-6">
                    <label className="form-label small text-secondary">
                      {getTeamName(rightTeamId)}
                    </label>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      className="form-control form-control-lg bg-dark text-light border-secondary text-center fw-bold"
                      value={finalScoreRight}
                      onChange={(e) => onChangeFinalScoreRight(e.target.value)}
                    />
                  </div>
                </div>

                {errorMessage && (
                  <div className="alert alert-danger py-2 small mb-3">{errorMessage}</div>
                )}

                <div className="d-flex gap-2">
                  <button
                    type="button"
                    className="btn btn-outline-secondary text-light flex-fill py-2"
                    disabled={isSubmitting}
                    onClick={onCloseFinishModal}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    className="btn btn-success flex-fill py-2 fw-semibold"
                    disabled={isSubmitting}
                    onClick={onConfirmFinish}
                  >
                    {isSubmitting ? "Сохранение..." : "Подтвердить"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};