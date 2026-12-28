import React from "react";
import type { SignupParticipant } from "../../features/signups/signups.api";

interface SignupSuggestedListProps {
  suggestedList: SignupParticipant[];
}

export const SignupSuggestedList: React.FC<SignupSuggestedListProps> = ({ suggestedList }) => (
  <div
    data-bs-theme="dark"
    className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 mt-3"
  >
    <div className="card-body p-3">
      <div className="small text-uppercase fw-semibold mb-2 text-warning">
        Предложенные участники ({suggestedList.length})
      </div>
      {suggestedList.length === 0 ? (
        <div className="small text-body-secondary">Пока никого не предложили.</div>
      ) : (
        <ol className="list-group list-group-numbered list-group-flush small mb-0">
          {suggestedList.map((entry, index) => {
            const displayName = entry.player_name?.trim() || "Игрок";
            const itemKey = entry.id || entry.player_id || `suggested-${index}`;
            return (
              <li
                key={itemKey}
                className="list-group-item bg-transparent text-light px-0 py-1 d-flex justify-content-between align-items-center gap-2"
              >
                <span className="ms-2 flex-grow-1 text-truncate">{displayName}</span>
                <span className="badge text-bg-warning text-dark flex-shrink-0">На одобрении</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  </div>
);
