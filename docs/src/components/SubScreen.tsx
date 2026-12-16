import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../pages/live_match/matchPage.types";

interface SubScreenProps {
  title: React.ReactNode;
  onBack: () => void;
  children?: React.ReactNode;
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

const SubScreenTitleMarquee: React.FC<{ title: React.ReactNode }> = ({ title }) => {
  const animId = useId().replace(/:/g, "");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const [shiftPx, setShiftPx] = useState(0);

  const measure = useCallback(() => {
    const container = containerRef.current;
    const content = measureRef.current;
    if (!container || !content) return;

    const containerWidth = container.clientWidth;
    const contentWidth = content.scrollWidth;

    if (containerWidth > 0 && contentWidth > containerWidth + 2) {
      setShiftPx(Math.ceil(contentWidth + 32));
    } else {
      setShiftPx(0);
    }
  }, []);

  useEffect(() => {
    measure();
    const raf = window.requestAnimationFrame(measure);

    if (typeof ResizeObserver === "undefined") {
      return () => window.cancelAnimationFrame(raf);
    }

    const observer = new ResizeObserver(measure);
    if (containerRef.current) observer.observe(containerRef.current);
    if (measureRef.current) observer.observe(measureRef.current);

    return () => {
      window.cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [title, measure]);

  if (title === null || title === undefined || title === false) {
    return null;
  }

  const isMarquee = shiftPx > 0;
  const durationSec = Math.max(5, Math.min(18, shiftPx / 38 + 2));

  return (
    <div
      ref={containerRef}
      className="w-100 overflow-hidden position-relative"
      style={{ maxWidth: "100%" }}
    >
      {isMarquee ? (
        <>
          <style>
            {`@keyframes ${animId} {
              0%, 15% { transform: translate3d(0, 0, 0); }
              100% { transform: translate3d(-${shiftPx}px, 0, 0); }
            }`}
          </style>
          <div
            className="d-inline-flex text-nowrap"
            style={{
              animation: `${animId} ${durationSec}s linear infinite`,
              willChange: "transform",
            }}
          >
            <span
              ref={measureRef}
              className="d-inline-block"
              style={{ paddingRight: "2rem" }}
            >
              {title}
            </span>
            <span
              className="d-inline-block"
              style={{ paddingRight: "2rem" }}
              aria-hidden="true"
            >
              {title}
            </span>
          </div>
        </>
      ) : (
        <span ref={measureRef} className="d-block text-truncate">
          {title}
        </span>
      )}
    </div>
  );
};

export const SubScreen: React.FC<SubScreenProps> = ({ title, onBack, children }) => {
  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  return (
    <div
      data-bs-theme="dark"
      className="container py-3 bg-dark text-light min-vh-100 overflow-hidden"
    >
      <div className="d-flex align-items-center gap-2 pb-2 mb-3 border-bottom border-secondary-subtle">
        <button
          type="button"
          className="btn btn-sm text-uppercase d-inline-flex align-items-center gap-1 flex-shrink-0"
          style={PRIMARY_BTN_STYLE}
          onClick={onBack}
        >
          <BackChevronIcon />
          <span>Назад</span>
        </button>
        <h1
          className="h5 text-uppercase m-0 text-light flex-grow-1 min-w-0 overflow-hidden"
          style={RUSSO_ONE_STYLE}
        >
          <SubScreenTitleMarquee title={title} />
        </h1>
      </div>
      <div>{children}</div>
    </div>
  );
};
