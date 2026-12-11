import React, { useEffect, useRef } from "react";

export interface SwipeDigitZoneProps {
  ariaLabel: string;
  value: number;
  direction: "up" | "down" | "none";
  animTick: number;
  onSwipeDelta: (delta: number) => void;
}

export const SwipeDigitZone: React.FC<SwipeDigitZoneProps> = ({
  ariaLabel,
  value,
  direction,
  animTick,
  onSwipeDelta,
}) => {
  const startXRef = useRef<number | null>(null);
  const firedRef = useRef<boolean>(false);
  const digitRef = useRef<HTMLDivElement | null>(null);

  const SWIPE_THRESHOLD = 18;

  useEffect(() => {
    if (animTick === 0 || direction === "none" || !digitRef.current) return;
    const offsetY = direction === "up" ? 16 : -16;
    const anim = digitRef.current.animate(
      [
        { opacity: 0.2, transform: `translateY(${offsetY}px) scale(0.86)` },
        { opacity: 1, transform: "translateY(0px) scale(1.1)" },
        { opacity: 1, transform: "translateY(0px) scale(1)" },
      ],
      { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
    );
    return () => {
      anim.cancel();
    };
  }, [value, direction, animTick]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    try {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    } catch {
      // Ignore pointer capture errors in restricted WebViews
    }
    startXRef.current = e.clientX;
    firedRef.current = false;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startXRef.current === null || firedRef.current) return;
    e.stopPropagation();
    const dx = e.clientX - startXRef.current;
    if (Math.abs(dx) >= 8 && e.cancelable) {
      e.preventDefault();
    }
    if (Math.abs(dx) >= SWIPE_THRESHOLD) {
      firedRef.current = true;
      onSwipeDelta(dx > 0 ? 1 : -1);
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore pointer release errors
    }
    startXRef.current = null;
    firedRef.current = false;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      onSwipeDelta(1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      onSwipeDelta(-1);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      onKeyDown={handleKeyDown}
      style={{ touchAction: "pan-y", fontVariantNumeric: "tabular-nums" }}
      className="py-3 px-2 user-select-none"
    >
      <div ref={digitRef} className="fw-bold display-4 lh-1">
        {value}
      </div>
    </div>
  );
};
