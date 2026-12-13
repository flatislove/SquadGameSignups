import React, { useEffect, useRef, useState } from "react";

export interface SwipeDigitZoneProps {
  ariaLabel: string;
  value: number;
  direction: "up" | "down" | "none";
  animTick: number;
  onSwipeDelta: (delta: number) => void;
}

const ACCENT_COLOR = "#d98a00";
const RUSSO_ONE_STYLE: React.CSSProperties = {
  fontFamily: '"Russo One", sans-serif',
  fontWeight: 400,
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
  const [isSwiping, setIsSwiping] = useState<boolean>(false);

  const SWIPE_THRESHOLD = 18;

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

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
    setIsSwiping(true);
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
    setIsSwiping(false);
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

  const digitColor =
    animTick === 0 || direction === "none"
      ? ACCENT_COLOR
      : direction === "up"
        ? "#4ade80"
        : "#fbbf24";

  return (
    <div data-bs-theme="dark" className="text-light">
      <div
        role="button"
        tabIndex={0}
        aria-label={ariaLabel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onKeyDown={handleKeyDown}
        style={{
          touchAction: isSwiping ? "none" : "pan-y",
          fontVariantNumeric: "tabular-nums",
        }}
        className="card bg-body-tertiary border border-secondary-subtle rounded-3 py-3 px-2 user-select-none d-flex align-items-center justify-content-center"
      >
        <div
          ref={digitRef}
          className="display-4 lh-1"
          style={{
            ...RUSSO_ONE_STYLE,
            color: digitColor,
          }}
        >
          {value}
        </div>
      </div>
    </div>
  );
};
