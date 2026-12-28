import React from "react";
import type {
  CommunityActionItem,
  MatchWorkspaceResponse,
} from "../../features/match-tracker/match-tracker.api";
import {
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
} from "../../pages/live_match/matchPage.types";
import { DeleteSvgIcon } from "./GameDetailsIcons";

interface GameActivityLogSectionProps {
  actionLogs: MatchWorkspaceResponse["action_logs"];
  actions: CommunityActionItem[];
  signups: MatchWorkspaceResponse["signups"];
  actionId: string;
  playerId: string;
  note: string;
  busy: string | null;
  onActionIdChange: (val: string) => void;
  onPlayerIdChange: (val: string) => void;
  onNoteChange: (val: string) => void;
  onDeleteLog: (logId: string) => void;
  onSubmit: (event: React.FormEvent) => void;
}

function formatLogTimestamp(rawCreatedAt: string): string {
  if (!rawCreatedAt) {
    return "—";
  }
  const parsed = new Date(rawCreatedAt);
  if (Number.isNaN(parsed.getTime())) {
    return rawCreatedAt;
  }
  return parsed.toLocaleString("ru-RU");
}

function extractLogNote(details: unknown): string | null {
  if (!details || typeof details !== "object") {
    return null;
  }
  const record = details as Record<string, unknown>;
  if (typeof record.note === "string" && record.note.trim()) {
    return record.note.trim();
  }
  return null;
}

export const GameActivityLogSection: React.FC<GameActivityLogSectionProps> = ({
  actionLogs,
  actions,
  signups,
  actionId,
  playerId,
  note,
  busy,
  onActionIdChange,
  onPlayerIdChange,
  onNoteChange,
  onDeleteLog,
  onSubmit,
}) => {
  const isBusy = busy !== null;

  return (
    <section
      data-bs-theme="dark"
      className="card bg-body-tertiary border border-secondary-subtle rounded-3"
    >
      <div className="card-body d-grid gap-3">
        <div
          className="small text-uppercase text-body-secondary"
          style={{ ...RUSSO_ONE_STYLE, fontVariantNumeric: "tabular-nums" }}
        >
          Лог активности ({actionLogs.length})
        </div>
        {actionLogs.length === 0 ? (
          <p className="small text-body-secondary mb-0">
            Записей активности пока нет.
          </p>
        ) : (
          <div className="d-grid gap-2">
            {actionLogs.map((log, index) => {
              const logNote = extractLogNote(log.details);
              const isDeletingLog =
                busy === `delete-log:${log.id}` || busy === `delete:${log.id}`;
              return (
                <div
                  key={log.id || `log-${index}`}
                  className="border border-secondary-subtle rounded-3 p-2 bg-dark d-flex justify-content-between gap-2 align-items-center"
                >
                  <div className="small min-w-0 flex-grow-1">
                    <div style={{ fontVariantNumeric: "tabular-nums" }}>
                      {log.action_title}: {log.points > 0 ? "+" : ""}
                      {log.points}
                      {log.player_name ? ` · ${log.player_name}` : ""}
                    </div>
                    {logNote && (
                      <div className="text-body-secondary text-break">
                        {logNote}
                      </div>
                    )}
                    <div
                      className="text-body-secondary"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {formatLogTimestamp(log.created_at)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger d-inline-flex align-items-center justify-content-center flex-shrink-0"
                    title="Удалить запись активности"
                    aria-label="Удалить запись активности"
                    disabled={isBusy}
                    onClick={() => onDeleteLog(log.id)}
                  >
                    {isDeletingLog ? (
                      <span
                        className="spinner-border spinner-border-sm"
                        role="status"
                        aria-label="Удаление"
                      />
                    ) : (
                      <DeleteSvgIcon />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <form onSubmit={onSubmit} className="d-grid gap-2">
          <select
            className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
            style={{ fontVariantNumeric: "tabular-nums" }}
            value={actionId}
            disabled={isBusy}
            onChange={(e) => onActionIdChange(e.target.value)}
          >
            <option value="">— выберите активность —</option>
            {actions.map((action) => (
              <option key={action.id} value={action.id}>
                {action.title} ({action.points > 0 ? "+" : ""}
                {action.points})
              </option>
            ))}
          </select>
          <select
            className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
            value={playerId}
            disabled={isBusy}
            onChange={(e) => onPlayerIdChange(e.target.value)}
          >
            <option value="">— игрок не указан —</option>
            {signups.map((signup) => (
              <option key={signup.player_id} value={signup.player_id}>
                {signup.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
            value={note}
            disabled={isBusy}
            onChange={(e) => onNoteChange(e.target.value)}
            placeholder="Заметка (необязательно)"
          />
          <button
            type="submit"
            disabled={isBusy || !actionId}
            className="btn w-100 py-2 text-uppercase"
            style={PRIMARY_BTN_STYLE}
          >
            {busy === "action" ? "Запись..." : "Записать активность"}
          </button>
        </form>
      </div>
    </section>
  );
};
