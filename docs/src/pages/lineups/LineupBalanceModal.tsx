import React from "react";
import type {
  BalanceVariant,
  LineupTeam,
  SignupPlayer,
} from "./lineups.utils";

export interface LineupBalanceModalProps {
  variants: BalanceVariant[];
  selectedVariantIndex: number;
  teams: LineupTeam[];
  playerMap: Map<string, SignupPlayer>;
  isBusy: boolean;
  onSelectVariant: (index: number) => void;
  onApplyVariant: (index: number) => void;
  onClose: () => void;
}

export const LineupBalanceModal: React.FC<LineupBalanceModalProps> = ({
  variants,
  selectedVariantIndex,
  teams,
  playerMap,
  isBusy,
  onSelectVariant,
  onApplyVariant,
  onClose,
}) => {
  const colClass = teams.length === 2 ? "col-6" : "col-12 col-sm-6";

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
          className="modal-dialog modal-dialog-centered modal-lg"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-content bg-dark text-light border-secondary">
            <div className="modal-header border-secondary">
              <h5 className="modal-title">Варианты составов</h5>
              <button
                type="button"
                className="btn-close btn-close-white"
                aria-label="Закрыть"
                onClick={onClose}
              />
            </div>
            <div className="modal-body">
              {variants.map((variant, idx) => {
                const isSelected = selectedVariantIndex === idx;
                return (
                  <div
                    key={idx}
                    role="button"
                    tabIndex={0}
                    className={`p-3 mb-3 rounded border ${
                      isSelected
                        ? "border-info bg-body-tertiary"
                        : "border-secondary"
                    }`}
                    onClick={() => {
                      onSelectVariant(idx);
                      onApplyVariant(idx);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectVariant(idx);
                        onApplyVariant(idx);
                      }
                    }}
                  >
                    <div className="d-flex justify-content-between align-items-center mb-2">
                      <span className="fw-semibold">Вариант {idx + 1}</span>
                      <span className="badge text-bg-info text-dark">
                        Разброс: {variant.rating_spread.toFixed(1)}
                      </span>
                    </div>
                    <div className="row">
                      {variant.teams.map((group, tIdx) => {
                        const teamLabel =
                          teams[tIdx]?.name?.trim() || `Команда ${tIdx + 1}`;
                        const ratingLabel =
                          variant.team_ratings[tIdx] !== undefined
                            ? ` · ${variant.team_ratings[tIdx].toFixed(1)}`
                            : "";
                        return (
                          <div key={tIdx} className={`${colClass} mb-2`}>
                            <div className="small text-secondary mb-1">
                              {teamLabel}
                              {ratingLabel}
                            </div>
                            <div className="d-flex flex-wrap gap-1">
                              {group.map((pid) => {
                                const p = playerMap.get(pid);
                                return (
                                  <span
                                    key={pid}
                                    className="badge bg-secondary"
                                  >
                                    {p ? p.name : pid}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="modal-footer border-secondary">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onApplyVariant(selectedVariantIndex)}
                disabled={isBusy}
              >
                Применить выбранный вариант
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onClose}
                disabled={isBusy}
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
