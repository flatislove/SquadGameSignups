import React from "react";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
} from "../live_match/matchPage.types";

export interface LineupsHeaderBarProps {
  playersCount: number;
  teamsCount: number;
  isBalancing: boolean;
  isSaving: boolean;
  onBack: () => void;
  onOpenAutoSplit: () => void;
  onToggleNewTeam: () => void;
  onOpenParticipants: () => void;
}

const BackChevronIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <polyline points="15 18 9 12 15 6" />
  </svg>
);

export const LineupsHeaderBar: React.FC<LineupsHeaderBarProps> = ({
  playersCount,
  teamsCount,
  isBalancing,
  isSaving,
  onBack,
  onOpenAutoSplit,
  onToggleNewTeam,
  onOpenParticipants,
}) => {
  return (
    <>
      <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
        <button
          type="button"
          className="btn btn-sm text-uppercase fw-normal d-inline-flex align-items-center gap-1 flex-shrink-0"
          style={PRIMARY_BTN_STYLE}
          onClick={onBack}
        >
          <BackChevronIcon />
          <span>К матчу</span>
        </button>

        <h1
          className="h5 text-uppercase mb-0 text-center flex-grow-1 text-truncate"
          style={RUSSO_ONE_STYLE}
        >
          Составы
        </h1>

        <div className="d-flex align-items-center gap-1 flex-shrink-0">
          <button
            type="button"
            className="btn btn-sm d-inline-flex align-items-center justify-content-center p-0"
            style={{
              ...PRIMARY_BTN_STYLE,
              width: "34px",
              height: "34px",
            }}
            aria-label="Автоделение составов"
            title="Автоделение составов"
            disabled={isBalancing || isSaving || playersCount < 2}
            onClick={onOpenAutoSplit}
          >
            {isBalancing ? (
              <span
                className="spinner-border spinner-border-sm"
                style={{ color: DARK_INK_COLOR }}
                role="status"
                aria-hidden="true"
              />
            ) : (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ color: DARK_INK_COLOR }}
                aria-hidden="true"
              >
                <path d="M16 3h5v5" />
                <path d="M4 20 21 3" />
                <path d="M21 16v5h-5" />
                <path d="m15 15 6 6" />
                <path d="m4 4 5 5" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="btn btn-sm d-inline-flex align-items-center justify-content-center p-0"
            style={{
              ...PRIMARY_BTN_STYLE,
              width: "34px",
              height: "34px",
            }}
            aria-label="Добавить команду"
            title="Добавить команду"
            onClick={onToggleNewTeam}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ color: DARK_INK_COLOR }}
              aria-hidden="true"
            >
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>
        </div>
      </div>

      <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
        <span
          className="badge border text-uppercase"
          style={{
            ...RUSSO_ONE_STYLE,
            backgroundColor: ACCENT_COLOR,
            borderColor: DARK_INK_COLOR,
            color: DARK_INK_COLOR,
          }}
        >
          {playersCount} чел. · {teamsCount} ком.
        </span>
        <button
          type="button"
          className="btn btn-sm text-uppercase"
          style={PRIMARY_BTN_STYLE}
          onClick={onOpenParticipants}
        >
          Участники ({playersCount})
        </button>
      </div>
    </>
  );
};
