import React, { useEffect } from "react";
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
          className="modal-dialog modal-dialog-centered modal-lg"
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
                return (
                  <div
                    key={idx}
                    role="button"
                    tabIndex={0}
                    className={`p-3 mb-3 rounded-3 border ${
                      isSelected
                        ? "border-warning bg-body-tertiary"
                        : "border-secondary bg-body-tertiary"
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
                        return (
                          <div key={tIdx} className={`${colClass} mb-2`}>
                            <div
                              className="small text-body-secondary mb-1 text-uppercase"
                              style={RUSSO_ONE_STYLE}
                            >
                              {teamLabel}
                              {ratingLabel}
                            </div>
                            <div className="d-flex flex-wrap gap-1">
                              {group.map((pid) => {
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
                onClick={() => onApplyVariant(selectedVariantIndex)}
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
