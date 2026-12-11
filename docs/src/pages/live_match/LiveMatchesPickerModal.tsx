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
    ensureRussoOneFontLoaded();
  }, []);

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
    <div data-bs-theme="dark" className="text-light">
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
          <div className="modal-content bg-body-tertiary text-light border border-secondary-subtle rounded-3">
            <div className="modal-header border-secondary">
              <div>
                <h5
                  className="modal-title fs-6 text-uppercase mb-0"
                  style={RUSSO_ONE_STYLE}
                >
                  Незавершённые матчи в игре
                </h5>
                <div className="small text-body-secondary">{gameTitle}</div>
              </div>
              <button
                type="button"
                className="btn-close btn-close-white"
                aria-label="Закрыть"
                onClick={onCancel}
              />
            </div>

            <div className="modal-body bg-dark border-top border-secondary rounded-bottom-3">
              <div className="small text-body-secondary mb-2">
                Найдено несколько live-матчей. Выберите, какой продолжить:
              </div>

              {orderedMatches.length === 0 ? (
                <div className="small text-body-secondary py-2 mb-3">
                  Нет незавершённых матчей
                </div>
              ) : (
                <div className="d-grid gap-2 mb-3">
                  {orderedMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="btn text-start py-2 px-3 d-flex justify-content-between align-items-center"
                      style={PRIMARY_BTN_STYLE}
                      onClick={() => onSelectMatch(m)}
                    >
                      <div>
                        <div className="text-uppercase" style={RUSSO_ONE_STYLE}>
                          Матч №{m.match_order}
                        </div>
                        <div className="small" style={{ color: DARK_INK_COLOR }}>
                          {getTeamName(m.team_a_id)} — {getTeamName(m.team_b_id)}
                        </div>
                      </div>
                      <span
                        className="badge border fs-6"
                        style={{
                          ...RUSSO_ONE_STYLE,
                          backgroundColor: DARK_INK_COLOR,
                          borderColor: DARK_INK_COLOR,
                          color: ACCENT_COLOR,
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {m.team_a_score}:{m.team_b_score}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                className="btn w-100 py-2 text-uppercase"
                style={PRIMARY_BTN_STYLE}
                onClick={onCancel}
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
