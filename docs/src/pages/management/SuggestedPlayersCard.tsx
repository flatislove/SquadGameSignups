import React from "react";
import type {
  SignupParticipant,
  SignupStatus,
} from "../../features/signups/signups.api";
import { RUSSO_ONE_STYLE } from "../../pages/live_match/matchPage.types";

interface SuggestedPlayersCardProps {
  suggestedList: SignupParticipant[];
  busyEntryId: string | null;
  isStatusPending: boolean;
  isRemovePending: boolean;
  onSetStatus: (
    participant: SignupParticipant,
    nextStatus: SignupStatus
  ) => void;
  onRemove: (participant: SignupParticipant) => void;
}

function getParticipantLabel(entry: SignupParticipant): {
  primary: string;
  secondary: string;
} {
  const record = entry as unknown as Record<string, unknown>;
  const rawName =
    (typeof record.name === "string" && record.name.trim()) ||
    (typeof record.display_name === "string" && record.display_name.trim()) ||
    (typeof record.full_name === "string" && record.full_name.trim()) ||
    (typeof record.player_name === "string" && record.player_name.trim()) ||
    "";

  const rawUsername =
    (typeof record.username === "string" && record.username.trim()) ||
    (typeof record.tg_username === "string" && record.tg_username.trim()) ||
    "";
  const cleanUsername = rawUsername
    ? `@${rawUsername.replace(/^@/, "")}`
    : "";

  const primary =
    rawName ||
    cleanUsername ||
    (entry.tg_user_id ? `TG ${entry.tg_user_id}` : `Игрок ${entry.player_id}`);
  const secondary = rawName && cleanUsername ? cleanUsername : "";

  return { primary, secondary };
}

export const SuggestedPlayersCard: React.FC<SuggestedPlayersCardProps> = ({
  suggestedList,
  busyEntryId,
  isStatusPending,
  isRemovePending,
  onSetStatus,
  onRemove,
}) => {
  if (suggestedList.length === 0) return null;

  return (
    <div className="card bg-body-tertiary text-light border border-warning-subtle rounded-3 mb-3">
      <div className="card-body p-3">
        <div
          className="small text-uppercase mb-2"
          style={{ ...RUSSO_ONE_STYLE, color: "#ffc107" }}
        >
          Предложенные игроки ({suggestedList.length})
        </div>
        <div className="d-flex flex-column gap-2">
          {suggestedList.map((entry) => {
            const isBusy = busyEntryId === entry.id;
            const { primary, secondary } = getParticipantLabel(entry);
            return (
              <div
                key={entry.id}
                className="d-flex align-items-center justify-content-between gap-2 bg-dark border border-secondary-subtle rounded-2 px-2 py-2"
              >
                <div className="small text-truncate">
                  <span className="fw-semibold">{primary}</span>
                  {secondary ? (
                    <span className="text-body-secondary ms-1">
                      {secondary}
                    </span>
                  ) : null}
                </div>
                <div className="d-flex gap-1 flex-shrink-0">
                  <button
                    type="button"
                    className="btn btn-success btn-sm py-0 px-2"
                    disabled={isBusy || isStatusPending}
                    onClick={() =>
                      onSetStatus(entry, "confirmed" as SignupStatus)
                    }
                  >
                    В основу
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm py-0 px-2 text-light"
                    disabled={isBusy || isStatusPending}
                    onClick={() =>
                      onSetStatus(entry, "reserve" as SignupStatus)
                    }
                  >
                    Резерв
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-danger btn-sm py-0 px-2"
                    disabled={isBusy || isRemovePending}
                    onClick={() => onRemove(entry)}
                  >
                    ×
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
