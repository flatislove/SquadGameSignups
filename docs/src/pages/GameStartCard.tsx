import React from "react";
import type { GameSummaryItem } from "../features/match-tracker/match-tracker.api";
import { formatGameStatus } from "../shared/game-status";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
} from "../pages/live_match/matchPage.types";
import { formatTimeRange, getGameVenueName } from "./gamesList.helpers";

export interface GameStartCardProps {
  game: GameSummaryItem;
  mode: "started" | "ready";
  canManage: boolean;
  isOpening: boolean;
  isStarting: boolean;
  isAnyOpening: boolean;
  isAnyStarting: boolean;
  onOpenLiveGame: (game: GameSummaryItem) => void;
  onRequestStartGame: (game: GameSummaryItem) => void;
}

export const GameStartCard: React.FC<GameStartCardProps> = ({
  game: g,
  mode,
  canManage,
  isOpening,
  isStarting,
  isAnyOpening,
  isAnyStarting,
  onOpenLiveGame,
  onRequestStartGame,
}) => {
  const isStartedMode = mode === "started";
  const isBusy = isAnyOpening || isAnyStarting;
  const isCardActionAllowed = isStartedMode ? !isBusy : canManage && !isBusy;
  const venueName = getGameVenueName(g);

  const triggerCardAction = () => {
    if (!isCardActionAllowed) return;
    if (isStartedMode) {
      onOpenLiveGame(g);
    } else {
      onRequestStartGame(g);
    }
  };

  const handleCardKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!isCardActionAllowed) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      triggerCardAction();
    }
  };

  return (
    <div
      role={isCardActionAllowed ? "button" : undefined}
      tabIndex={isCardActionAllowed ? 0 : undefined}
      className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 p-3"
      style={{
        cursor: isCardActionAllowed ? "pointer" : "default",
        userSelect: "none",
      }}
      onClick={triggerCardAction}
      onKeyDown={handleCardKeyDown}
    >
      <div className="d-flex justify-content-between align-items-start gap-2">
        <div className="flex-grow-1 min-w-0">
          <div className="d-flex align-items-center flex-wrap gap-2">
            <span
              className="text-uppercase fs-6"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              {g.title || `Игра ${g.game_date}`}
            </span>
            <span
              className="badge border text-uppercase"
              style={{
                ...RUSSO_ONE_STYLE,
                backgroundColor: isStartedMode ? ACCENT_COLOR : DARK_INK_COLOR,
                borderColor: isStartedMode ? DARK_INK_COLOR : "#6c757d",
                color: isStartedMode ? DARK_INK_COLOR : ACCENT_COLOR,
              }}
            >
              {formatGameStatus(g.status)}
            </span>
          </div>

          {venueName && (
            <div className="small text-light mt-1 text-truncate">
              {venueName}
            </div>
          )}

          <div
            className="small text-body-secondary mt-1"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {g.game_date} · {formatTimeRange(g.start_time, g.end_time)}
          </div>
          <div
            className="small mt-1"
            style={{
              color: ACCENT_COLOR,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            Записано: {g.confirmed_count}/{g.player_limit}
            {g.reserve_count > 0 ? ` · Резерв: ${g.reserve_count}` : ""}
          </div>
        </div>

        <div className="d-flex align-items-center gap-2 flex-shrink-0">
          {isStartedMode ? (
            <button
              type="button"
              className="btn btn-sm d-inline-flex align-items-center justify-content-center p-0"
              style={{
                ...PRIMARY_BTN_STYLE,
                width: "34px",
                height: "34px",
              }}
              disabled={isBusy}
              aria-label="Войти в игру"
              title="Войти в игру"
              onClick={(e) => {
                e.stopPropagation();
                onOpenLiveGame(g);
              }}
            >
              {isOpening ? (
                <span
                  className="spinner-border spinner-border-sm"
                  style={{ color: DARK_INK_COLOR }}
                  role="status"
                  aria-hidden="true"
                />
              ) : (
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ color: DARK_INK_COLOR }}
                  aria-hidden="true"
                >
                  <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                  <polyline points="10 17 15 12 10 7" />
                  <line x1="15" y1="12" x2="3" y2="12" />
                </svg>
              )}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-sm d-inline-flex align-items-center justify-content-center p-0"
              style={{
                ...PRIMARY_BTN_STYLE,
                width: "34px",
                height: "34px",
              }}
              disabled={!canManage || isBusy}
              aria-label="Стартовать игру"
              title="Стартовать игру"
              onClick={(e) => {
                e.stopPropagation();
                onRequestStartGame(g);
              }}
            >
              {isStarting ? (
                <span
                  className="spinner-border spinner-border-sm"
                  style={{ color: DARK_INK_COLOR }}
                  role="status"
                  aria-hidden="true"
                />
              ) : (
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  style={{ color: DARK_INK_COLOR }}
                  aria-hidden="true"
                >
                  <polygon points="7 5 20 12 7 19 7 5" />
                </svg>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
