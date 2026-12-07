import React from "react";

interface SubScreenProps {
  title: string;
  onBack: () => void;
  children?: React.ReactNode;
}

export const SubScreen: React.FC<SubScreenProps> = ({ title, onBack, children }) => {
  return (
    <div data-bs-theme="dark" className="container py-3 bg-dark text-light min-vh-100">
      <div className="d-flex align-items-center gap-2 pb-2 mb-3 border-bottom border-secondary-subtle">
        <button
          type="button"
          className="btn btn-outline-info btn-sm"
          onClick={onBack}
        >
          ← Назад
        </button>
        <h1 className="h5 m-0 text-light">{title}</h1>
      </div>
      <div>{children}</div>
    </div>
  );
};