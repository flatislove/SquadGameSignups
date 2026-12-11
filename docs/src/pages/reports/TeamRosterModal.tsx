import React, { useEffect } from "react";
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
    <>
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
          <div className="modal-content bg-dark text-light border border-secondary">
            <div className="modal-header border-secondary">
              <div>
                <h5 className="modal-title fs-6 fw-bold mb-0">
                  Состав команды «{teamName}»
                </h5>
                <div className="small text-secondary">
                  Игроков в составе: {members.length}
                </div>
              </div>
              <button
                type="button"
                className="btn-close btn-close-white"
                aria-label="Закрыть"
                onClick={onClose}
              />
            </div>

            <div className="modal-body">
              {members.length === 0 ? (
                <div className="small text-secondary py-2">
                  Состав команды за этот день не указан.
                </div>
              ) : (
                <div className="list-group list-group-flush mb-3">
                  {members.map((member, idx) => (
                    <div
                      key={`${member.id}-${idx}`}
                      className="list-group-item bg-dark text-light border-secondary px-2 py-2 d-flex justify-content-between align-items-center"
                    >
                      <div>
                        <span className="text-secondary small me-2">
                          {idx + 1}.
                        </span>
                        <span className="fw-semibold">{member.name}</span>
                        {member.username && (
                          <span className="small text-secondary ms-2">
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
                className="btn btn-outline-secondary text-light w-100 py-2"
                onClick={onClose}
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
