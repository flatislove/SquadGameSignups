import React, { useEffect } from "react";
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

export const SubScreen: React.FC<SubScreenProps> = ({ title, onBack, children }) => {
  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  return (
    <div data-bs-theme="dark" className="container py-3 bg-dark text-light min-vh-100">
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
          className="h5 text-uppercase m-0 text-light flex-grow-1 min-w-0"
          style={RUSSO_ONE_STYLE}
        >
          {title}
        </h1>
      </div>
      <div>{children}</div>
    </div>
  );
};
