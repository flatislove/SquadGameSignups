import React, { useEffect } from "react";
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";
import type { TeamRosterMember } from "./reports.types";

export interface TeamRosterModalProps {
  teamName: string;
  members: TeamRosterMember[];
  onClose: () => void;
}

export const TeamRosterModal: React.FC<TeamRosterModalProps> = ({
  teamName,
  members,
  onClose,
}) => {
  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  return (
    <div data-bs-theme="dark" className="text-light">
      <div className="modal-backdrop show" />
      <div
        className="modal fade show d-block"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onClick={onClose}
      >
        <div
          className="modal-dialog modal-dialog-centered px-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-content bg-body-tertiary text-light border border-secondary-subtle rounded-3">
            <div className="modal-header border-secondary">
              <div>
                <h5
                  className="modal-title fs-6 text-uppercase mb-0"
                  style={RUSSO_ONE_STYLE}
                >
                  Состав команды «{teamName}»
                </h5>
                <div
                  className="small text-body-secondary mt-1"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  Игроков в составе:{" "}
                  <span style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}>
                    {members.length}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="btn-close btn-close-white"
                aria-label="Закрыть"
                onClick={onClose}
              />
            </div>

            <div className="modal-body bg-dark border-top border-secondary rounded-bottom-3">
              {members.length === 0 ? (
                <div className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 mb-3">
                  <div className="card-body py-2 px-3 small text-body-secondary">
                    Состав команды за этот день не указан.
                  </div>
                </div>
              ) : (
                <div className="d-grid gap-2 mb-3">
                  {members.map((member, idx) => (
                    <div
                      key={`${member.id}-${idx}`}
                      className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3"
                    >
                      <div className="card-body py-2 px-3 d-flex justify-content-between align-items-center gap-2">
                        <div className="text-truncate">
                          <span
                            className="small me-2"
                            style={{
                              ...RUSSO_ONE_STYLE,
                              color: ACCENT_COLOR,
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
                            {idx + 1}.
                          </span>
                          <span className="fw-semibold">{member.name}</span>
                        </div>
                        {member.username && (
                          <span className="small text-body-secondary text-nowrap">
                            @{member.username.replace(/^@/, "")}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="button"
                className="btn w-100 py-2 text-uppercase"
                style={PRIMARY_BTN_STYLE}
                onClick={onClose}
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
