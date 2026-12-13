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
  return (
    <section className="card bg-body-tertiary border border-secondary-subtle rounded-3">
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
            {actionLogs.map((log) => {
              const logNote = extractLogNote(log.details);
              return (
                <div
                  key={log.id}
                  className="border border-secondary-subtle rounded-3 p-2 bg-dark d-flex justify-content-between gap-2 align-items-center"
                >
                  <div className="small">
                    <div style={{ fontVariantNumeric: "tabular-nums" }}>
                      {log.action_title}: {log.points > 0 ? "+" : ""}
                      {log.points}
                      {log.player_name ? ` · ${log.player_name}` : ""}
                    </div>
                    {logNote && (
                      <div className="text-body-secondary">{logNote}</div>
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
                    className="btn btn-sm btn-danger d-inline-flex align-items-center"
                    title="Удалить запись активности"
                    aria-label="Удалить запись активности"
                    disabled={busy !== null}
                    onClick={() => onDeleteLog(log.id)}
                  >
                    <DeleteSvgIcon />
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
            className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
            value={note}
            onChange={(e) => onNoteChange(e.target.value)}
            placeholder="Заметка (необязательно)"
          />
          <button
            disabled={busy !== null || !actionId}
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
