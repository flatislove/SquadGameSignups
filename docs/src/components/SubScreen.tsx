import React, { useEffect } from "react";
import {
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../pages/live_match/matchPage.types";

interface SubScreenProps {
  title: string;
  onBack: () => void;
  children?: React.ReactNode;
}

export const SubScreen: React.FC<SubScreenProps> = ({ title, onBack, children }) => {
  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  return (
    <div data-bs-theme="dark" className="container py-3 bg-dark text-light min-vh-100">
      <div className="d-flex align-items-center gap-2 pb-2 mb-3 border-bottom border-secondary-subtle">
        <button
          type="button"
          className="btn btn-sm text-uppercase"
          style={PRIMARY_BTN_STYLE}
          onClick={onBack}
        >
          ← Назад
        </button>
        <h1
          className="h5 text-uppercase m-0 text-light text-truncate"
          style={RUSSO_ONE_STYLE}
        >
          {title}
        </h1>
      </div>
      <div>{children}</div>
    </div>
  );
};
