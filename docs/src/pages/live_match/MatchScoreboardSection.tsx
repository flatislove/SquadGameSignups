import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  LIGHT_TEXT_COLOR,
  POSITIVE_ACTION_COLOR,
  NEGATIVE_ACTION_COLOR,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
  type MatchTeam,
} from "./matchPage.types";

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
  showScoreboard?: boolean;
}

interface ScoreboardSwipeZoneProps {
  side: "left" | "right";
  label: string;
  value: number;
  anim: ScoreAnimState;
  onSwipeDelta: (side: "left" | "right", delta: number) => void;
}

const ScoreboardSwipeZone: React.FC<ScoreboardSwipeZoneProps> = ({
  side,
  label,
  value,
  anim,
  onSwipeDelta,
}) => {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const triggeredRef = useRef<boolean>(false);
  const cleanupPointerListenersRef = useRef<(() => void) | null>(null);
  const [pulseActive, setPulseActive] = useState<boolean>(false);
  const threshold = 16;

  useEffect(() => {
    if (anim.tick === 0 || anim.dir === "none") return;
    setPulseActive(true);
    const timer = window.setTimeout(() => {
      setPulseActive(false);
    }, 340);
    return () => window.clearTimeout(timer);
  }, [anim.dir, anim.tick]);

  const tryStep = useCallback(
    (clientX: number, clientY: number) => {
      if (!startPosRef.current || triggeredRef.current) return;
      const dx = clientX - startPosRef.current.x;
      const dy = clientY - startPosRef.current.y;

      if (dx >= threshold || dy <= -threshold) {
        triggeredRef.current = true;
        onSwipeDelta(side, 1);
      } else if (dx <= -threshold || dy >= threshold) {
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
        startPosRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
        };
        triggeredRef.current = false;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!startPosRef.current || e.touches.length === 0) return;
      const touch = e.touches[0];
      const dx = touch.clientX - startPosRef.current.x;
      const dy = touch.clientY - startPosRef.current.y;
      if ((Math.abs(dx) >= 6 || Math.abs(dy) >= 6) && e.cancelable) {
        e.preventDefault();
      }
      tryStep(touch.clientX, touch.clientY);
    };

    const onTouchEnd = () => {
      startPosRef.current = null;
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

    startPosRef.current = { x: e.clientX, y: e.clientY };
    triggeredRef.current = false;

    const onWindowPointerMove = (ev: PointerEvent) => {
      if (!startPosRef.current) return;
      tryStep(ev.clientX, ev.clientY);
    };

    const cleanup = () => {
      startPosRef.current = null;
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
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      onSwipeDelta(side, 1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      onSwipeDelta(side, -1);
    }
  };

  const swipeGlowColor =
    anim.dir === "up" ? POSITIVE_ACTION_COLOR : NEGATIVE_ACTION_COLOR;
  const digitTransform = !pulseActive
    ? "translateY(0px) scale(1)"
    : anim.dir === "up"
      ? "translateY(-4px) scale(1.22)"
      : anim.dir === "down"
        ? "translateY(4px) scale(0.86)"
        : "translateY(0px) scale(1.06)";

  return (
    <div
      ref={boxRef}
      role="button"
      tabIndex={0}
      aria-label={`${label}: ${value}`}
      onPointerDown={handlePointerDown}
      onKeyDown={handleKeyDown}
      className="card bg-body-tertiary border rounded-3 text-center user-select-none px-2 py-2 d-flex align-items-center justify-content-center"
      style={{
        borderColor: pulseActive ? swipeGlowColor : undefined,
        boxShadow: pulseActive
          ? `0 0 0 2px ${swipeGlowColor}, 0 8px 20px rgba(0, 0, 0, 0.45)`
          : undefined,
        transform: pulseActive ? "scale(1.03)" : "scale(1)",
        transition:
          "transform 240ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 240ms ease, border-color 240ms ease",
      }}
    >
      <div
        key={`${side}-${anim.tick}`}
        className="fs-1 lh-1"
        style={{
          ...RUSSO_ONE_STYLE,
          color: LIGHT_TEXT_COLOR,
          fontVariantNumeric: "tabular-nums",
          transform: digitTransform,
          textShadow: pulseActive
            ? `0 0 14px ${swipeGlowColor}`
            : "0 2px 6px rgba(0, 0, 0, 0.35)",
          transition:
            "transform 260ms cubic-bezier(0.22, 1, 0.36, 1), text-shadow 260ms ease",
        }}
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
  showScoreboard = true,
}) => {
  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  return (
    <div data-bs-theme="dark" className="text-light">
      {showScoreboard && (
        <div className="row g-2 align-items-center mb-2">
          <div className="col">
            <ScoreboardSwipeZone
              side="left"
              label={getTeamName(leftTeamId) || "K1"}
              value={scoreLeft}
              anim={animLeft}
              onSwipeDelta={onSwipeDelta}
            />
          </div>
          <div
            className="col-auto px-1 fs-4 text-body-secondary"
            style={RUSSO_ONE_STYLE}
          >
            :
          </div>
          <div className="col">
            <ScoreboardSwipeZone
              side="right"
              label={getTeamName(rightTeamId) || "K2"}
              value={scoreRight}
              anim={animRight}
              onSwipeDelta={onSwipeDelta}
            />
          </div>
        </div>
      )}

      <div className="row g-2 mb-2">
        <div className="col-6">
          <select
            aria-label="Левая команда"
            className="form-select form-select-sm bg-body-tertiary text-light border-secondary"
            style={RUSSO_ONE_STYLE}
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
            className="form-select form-select-sm bg-body-tertiary text-light border-secondary"
            style={RUSSO_ONE_STYLE}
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
    </div>
  );
};
