import React, { useCallback, useEffect, useRef } from "react";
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
  const boxRef = useRef<HTMLDivElement | null>(null);
  const startYRef = useRef<number | null>(null);
  const triggeredRef = useRef<boolean>(false);
  const cleanupPointerListenersRef = useRef<(() => void) | null>(null);
  const threshold = 16;

  const tryStep = useCallback(
    (dy: number) => {
      if (startYRef.current === null || triggeredRef.current) return;
      if (dy <= -threshold) {
        triggeredRef.current = true;
        onSwipeDelta(side, 1);
      } else if (dy >= threshold) {
        triggeredRef.current = true;
        onSwipeDelta(side, -1);
      }
    },
    [onSwipeDelta, side]
  );

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;

    el.style.touchAction = "none";

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        startYRef.current = e.touches[0].clientY;
        triggeredRef.current = false;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (startYRef.current === null || e.touches.length === 0) return;
      const dy = e.touches[0].clientY - startYRef.current;
      if (Math.abs(dy) >= 6 && e.cancelable) {
        e.preventDefault();
      }
      tryStep(dy);
    };

    const onTouchEnd = () => {
      startYRef.current = null;
      triggeredRef.current = false;
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [tryStep]);

  useEffect(() => {
    return () => {
      cleanupPointerListenersRef.current?.();
      cleanupPointerListenersRef.current = null;
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") return;
    cleanupPointerListenersRef.current?.();

    startYRef.current = e.clientY;
    triggeredRef.current = false;

    const onWindowPointerMove = (ev: PointerEvent) => {
      if (startYRef.current === null) return;
      tryStep(ev.clientY - startYRef.current);
    };

    const cleanup = () => {
      startYRef.current = null;
      triggeredRef.current = false;
      window.removeEventListener("pointermove", onWindowPointerMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      cleanupPointerListenersRef.current = null;
    };

    cleanupPointerListenersRef.current = cleanup;
    window.addEventListener("pointermove", onWindowPointerMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      onSwipeDelta(side, 1);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      onSwipeDelta(side, -1);
    }
  };

  const animClass =
    anim.tick === 0 || anim.dir === "none"
      ? ""
      : anim.dir === "up"
        ? "text-success"
        : "text-warning";

  return (
    <div
      ref={boxRef}
      role="button"
      tabIndex={0}
      aria-label={`${label}: ${value}`}
      onPointerDown={handlePointerDown}
      onKeyDown={handleKeyDown}
      className="card bg-dark text-light border border-secondary text-center user-select-none px-2 py-2 d-flex align-items-center justify-content-center"
    >
      <div
        key={`${side}-${anim.tick}`}
        className={`fw-bold fs-1 lh-1 ${animClass}`}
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
        <div className="col-auto px-1 fw-bold fs-4 text-secondary">:</div>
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
