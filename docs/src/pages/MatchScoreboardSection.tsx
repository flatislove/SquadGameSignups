import React from "react";
import type { MatchTeam } from "./matchPage.types";

export interface ScoreAnimState {
  dir: "up" | "down" | "none";
  tick: number;
}

export interface MatchScoreboardSectionProps {
  teams: MatchTeam[];
  leftTeamId: string;
  rightTeamId: string;
  scoreLeft: number;
  scoreRight: number;
  animLeft: ScoreAnimState;
  animRight: ScoreAnimState;
  getTeamName: (teamId: string) => string;
  onChangeLeftTeam: (teamId: string) => void;
  onChangeRightTeam: (teamId: string) => void;
  onSwipeDelta: (side: "left" | "right", delta: number) => void;
}

interface SwipeDigitZoneProps {
  side: "left" | "right";
  label: string;
  value: number;
  anim: ScoreAnimState;
  onSwipeDelta: (side: "left" | "right", delta: number) => void;
}

const SwipeDigitZone: React.FC<SwipeDigitZoneProps> = ({
  side,
  label,
  value,
  anim,
  onSwipeDelta,
}) => {
  const startYRef = React.useRef<number | null>(null);
  const triggeredRef = React.useRef<boolean>(false);
  const threshold = 20;

  const processDeltaY = (dy: number) => {
    if (startYRef.current === null || triggeredRef.current) return;
    if (dy <= -threshold) {
      triggeredRef.current = true;
      onSwipeDelta(side, 1);
    } else if (dy >= threshold) {
      triggeredRef.current = true;
      onSwipeDelta(side, -1);
    }
  };

  const resetGesture = () => {
    startYRef.current = null;
    triggeredRef.current = false;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    startYRef.current = e.clientY;
    triggeredRef.current = false;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startYRef.current === null) return;
    processDeltaY(e.clientY - startYRef.current);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length > 0) {
      startYRef.current = e.touches[0].clientY;
      triggeredRef.current = false;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (startYRef.current === null || e.touches.length === 0) return;
    processDeltaY(e.touches[0].clientY - startYRef.current);
  };

  const animClass =
    anim.tick === 0 || anim.dir === "none"
      ? ""
      : anim.dir === "up"
        ? "text-success"
        : "text-warning";

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${label}: ${value}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={resetGesture}
      onPointerCancel={resetGesture}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={resetGesture}
      onTouchCancel={resetGesture}
      className="card bg-dark text-light border border-secondary text-center user-select-none px-2 py-2 d-flex flex-column justify-content-center"
    >
      <div className="small text-secondary text-truncate lh-1 mb-1">{label}</div>
      <div
        key={`${side}-${anim.tick}`}
        className={`fw-bold fs-2 lh-1 ${animClass}`}
      >
        {value}
      </div>
    </div>
  );
};

export const MatchScoreboardSection: React.FC<MatchScoreboardSectionProps> = ({
  teams,
  leftTeamId,
  rightTeamId,
  scoreLeft,
  scoreRight,
  animLeft,
  animRight,
  getTeamName,
  onChangeLeftTeam,
  onChangeRightTeam,
  onSwipeDelta,
}) => {
  return (
    <>
      <div className="row g-2 align-items-center mb-2">
        <div className="col">
          <SwipeDigitZone
            side="left"
            label={getTeamName(leftTeamId) || "K1"}
            value={scoreLeft}
            anim={animLeft}
            onSwipeDelta={onSwipeDelta}
          />
        </div>
        <div className="col-auto px-1 fw-bold fs-5 text-secondary">:</div>
        <div className="col">
          <SwipeDigitZone
            side="right"
            label={getTeamName(rightTeamId) || "K2"}
            value={scoreRight}
            anim={animRight}
            onSwipeDelta={onSwipeDelta}
          />
        </div>
      </div>

      <div className="row g-2 mb-2">
        <div className="col-6">
          <select
            aria-label="Левая команда"
            className="form-select form-select-sm bg-dark text-light border-secondary"
            value={leftTeamId}
            onChange={(e) => onChangeLeftTeam(e.target.value)}
          >
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <div className="col-6">
          <select
            aria-label="Правая команда"
            className="form-select form-select-sm bg-dark text-light border-secondary"
            value={rightTeamId}
            onChange={(e) => onChangeRightTeam(e.target.value)}
          >
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      </div>
    </>
  );
};