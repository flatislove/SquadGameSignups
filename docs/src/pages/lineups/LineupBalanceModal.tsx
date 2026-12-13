import React, { useEffect } from "react";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../live_match/matchPage.types";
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

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const triggerApply = (idx: number) => {
    if (isBusy) return;
    onSelectVariant(idx);
    onApplyVariant(idx);
  };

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
          className="modal-dialog modal-dialog-centered modal-lg modal-dialog-scrollable"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-content bg-body-tertiary text-light border border-secondary-subtle rounded-3">
            <div className="modal-header border-secondary">
              <h5 className="modal-title text-uppercase" style={RUSSO_ONE_STYLE}>
                Варианты составов
              </h5>
              <button
                type="button"
                className="btn-close btn-close-white"
                aria-label="Закрыть"
                onClick={onClose}
              />
            </div>
            <div className="modal-body bg-dark border-top border-bottom border-secondary">
              {variants.map((variant, idx) => {
                const isSelected = selectedVariantIndex === idx;
                const variantKey = `variant-${idx}-${variant.rating_spread.toFixed(2)}`;
                return (
                  <div
                    key={variantKey}
                    role="button"
                    tabIndex={isBusy ? -1 : 0}
                    aria-disabled={isBusy}
                    className={`p-3 mb-3 rounded-3 border ${
                      isSelected
                        ? "border-warning bg-body-tertiary"
                        : "border-secondary bg-body-tertiary"
                    }`}
                    style={{
                      borderColor: isSelected ? ACCENT_COLOR : undefined,
                      opacity: isBusy ? 0.65 : 1,
                      cursor: isBusy ? "not-allowed" : "pointer",
                    }}
                    onClick={() => triggerApply(idx)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        triggerApply(idx);
                      }
                    }}
                  >
                    <div className="d-flex justify-content-between align-items-center mb-2">
                      <span className="text-uppercase" style={RUSSO_ONE_STYLE}>
                        Вариант {idx + 1}
                      </span>
                      <span
                        className="badge border text-uppercase"
                        style={{
                          ...RUSSO_ONE_STYLE,
                          backgroundColor: ACCENT_COLOR,
                          borderColor: DARK_INK_COLOR,
                          color: DARK_INK_COLOR,
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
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
                        const sortedPlayerIds = [...group].sort((a, b) => {
                          const nameA = playerMap.get(a)?.name ?? a;
                          const nameB = playerMap.get(b)?.name ?? b;
                          return nameA.localeCompare(nameB, "ru", {
                            sensitivity: "base",
                          });
                        });
                        return (
                          <div key={`team-${tIdx}`} className={`${colClass} mb-2`}>
                            <div
                              className="small text-body-secondary mb-1 text-uppercase"
                              style={{
                                ...RUSSO_ONE_STYLE,
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {teamLabel}
                              {ratingLabel}
                            </div>
                            <div className="d-flex flex-wrap gap-1">
                              {sortedPlayerIds.map((pid) => {
                                const p = playerMap.get(pid);
                                return (
                                  <span
                                    key={pid}
                                    className="badge bg-dark text-light border border-secondary"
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
                className="btn text-uppercase"
                style={PRIMARY_BTN_STYLE}
                onClick={() => triggerApply(selectedVariantIndex)}
                disabled={isBusy}
              >
                Применить выбранный вариант
              </button>
              <button
                type="button"
                className="btn text-uppercase"
                style={PRIMARY_BTN_STYLE}
                onClick={onClose}
                disabled={isBusy}
              >
                Отмена
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
