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
  canAssignWildcard?: boolean;
  onSetStatus: (
    participant: SignupParticipant,
    nextStatus: SignupStatus
  ) => void;
  onAssignWildcard?: (participant: SignupParticipant) => void;
  onRemove: (
    participant: SignupParticipant,
    options?: { rejectPlusOne?: boolean }
  ) => void;
}

function getParticipantLabel(entry: SignupParticipant): {
  primary: string;
  secondary: string;
  isPlusOne: boolean;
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
  const rawKind = String(entry.signup_kind ?? "");
  const isPlusOne =
    rawKind === "plus_one" ||
    rawKind === "guest_plus_one" ||
    Boolean(entry.suggested_by_player_id);

  return { primary, secondary, isPlusOne };
}

export const SuggestedPlayersCard: React.FC<SuggestedPlayersCardProps> = ({
  suggestedList,
  busyEntryId,
  isStatusPending,
  isRemovePending,
  canAssignWildcard = true,
  onSetStatus,
  onAssignWildcard,
  onRemove,
}) => {
  if (suggestedList.length === 0) return null;

  const hasBusyEntry = busyEntryId !== null;

  return (
    <div
      data-bs-theme="dark"
      className="card bg-body-tertiary text-light border border-warning-subtle rounded-3 mb-3"
    >
      <div className="card-body p-3">
        <div
          className="small text-uppercase mb-2"
          style={{
            ...RUSSO_ONE_STYLE,
            color: "#ffc107",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          Предложенные игроки ({suggestedList.length})
        </div>
        <div className="d-flex flex-column gap-2">
          {suggestedList.map((entry, index) => {
            const isEntryBusy = busyEntryId === entry.id;
            const disableStatus = isEntryBusy || isStatusPending || hasBusyEntry;
            const disableRemove = isEntryBusy || isRemovePending || hasBusyEntry;
            const { primary, secondary, isPlusOne } = getParticipantLabel(entry);

            return (
              <div
                key={entry.id || `${entry.player_id}-${index}`}
                className="d-flex align-items-center justify-content-between gap-2 bg-dark border border-secondary-subtle rounded-2 px-2 py-2"
              >
                <div className="small text-truncate min-w-0 flex-grow-1">
                  <span className="fw-semibold">{primary}</span>
                  {isPlusOne ? (
                    <span className="badge text-bg-secondary ms-1">+1</span>
                  ) : null}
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
                    disabled={disableStatus}
                    onClick={() =>
                      onSetStatus(entry, "confirmed" as SignupStatus)
                    }
                  >
                    В основу
                  </button>
                  {canAssignWildcard && onAssignWildcard ? (
                    <button
                      type="button"
                      className="btn btn-outline-warning btn-sm py-0 px-2"
                      disabled={disableStatus}
                      onClick={() => onAssignWildcard(entry)}
                    >
                      WC
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm py-0 px-2 text-light"
                    disabled={disableStatus}
                    onClick={() =>
                      onSetStatus(entry, "reserve" as SignupStatus)
                    }
                  >
                    Резерв
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-danger btn-sm py-0 px-2"
                    aria-label={`Отклонить предложение игрока ${primary}`}
                    title={`Отклонить предложение игрока ${primary}`}
                    disabled={disableRemove}
                    onClick={() => onRemove(entry, { rejectPlusOne: true })}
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
