import React from "react";

interface SubScreenProps {
  title: string;
  onBack: () => void;
  children?: React.ReactNode;
}

export const SubScreen: React.FC<SubScreenProps> = ({ title, onBack, children }) => {
  return (
    <div className="container py-3">
      <div className="d-flex align-items-center gap-2 mb-3">
        <button
          type="button"
          className="btn btn-outline-secondary btn-sm"
          onClick={onBack}
        >
          ← Назад
        </button>
        <h1 className="h5 m-0">{title}</h1>
      </div>
      <div>{children}</div>
    </div>
  );
};