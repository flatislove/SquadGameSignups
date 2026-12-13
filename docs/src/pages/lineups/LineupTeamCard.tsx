import React from "react";
import {
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
} from "../live_match/matchPage.types";
import type { LineupTeam, SignupPlayer } from "./lineups.utils";

export interface LineupTeamCardProps {
  team: LineupTeam;
  playerMap: Map<string, SignupPlayer>;
  canRemoveTeam?: boolean;
  onRenameTeam: (teamId: string, nextName: string) => void;
  onOpenAddPlayers: (team: LineupTeam) => void;
  onRemoveTeam?: (teamId: string) => void;
  onRemovePlayer: (teamId: string, playerId: string) => void;
}

export const LineupTeamCard: React.FC<LineupTeamCardProps> = ({
  team,
  playerMap,
  canRemoveTeam = true,
  onRenameTeam,
  onOpenAddPlayers,
  onRemoveTeam,
  onRemovePlayer,
}) => {
  const sortedTeamPlayerIds = [...team.playerIds].sort((a, b) => {
    const nameA = playerMap.get(a)?.name ?? a;
    const nameB = playerMap.get(b)?.name ?? b;
    return nameA.localeCompare(nameB, "ru", { sensitivity: "base" });
  });

  return (
    <div className="bg-body-tertiary border border-secondary-subtle rounded-3 p-3">
      <div className="d-flex gap-2 mb-2">
        <input
          type="text"
          aria-label="Название команды"
          className="form-control form-control-sm bg-dark text-light border-secondary"
          style={RUSSO_ONE_STYLE}
          value={team.name}
          onChange={(e) => onRenameTeam(team.id, e.target.value)}
        />
        <button
          type="button"
          className="btn btn-sm d-inline-flex align-items-center justify-content-center p-0 flex-shrink-0"
          style={{
            ...PRIMARY_BTN_STYLE,
            width: "32px",
            height: "32px",
          }}
          aria-label="Добавить игроков"
          title="Добавить игроков"
          onClick={() => onOpenAddPlayers(team)}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ color: DARK_INK_COLOR }}
            aria-hidden="true"
          >
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <line x1="19" y1="8" x2="19" y2="14" />
            <line x1="22" y1="11" x2="16" y2="11" />
          </svg>
        </button>
        {onRemoveTeam && (
          <button
            type="button"
            className="btn btn-sm btn-outline-danger d-inline-flex align-items-center justify-content-center p-0 flex-shrink-0"
            style={{ width: "32px", height: "32px" }}
            disabled={!canRemoveTeam}
            aria-label="Удалить команду"
            title={
              canRemoveTeam
                ? "Удалить команду"
                : "Должна остаться минимум одна команда"
            }
            onClick={() => onRemoveTeam(team.id)}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 6h18" />
              <path d="M8 6V4h8v2" />
              <path d="M19 6l-1 14H6L5 6" />
              <line x1="10" y1="11" x2="10" y2="17" />
              <line x1="14" y1="11" x2="14" y2="17" />
            </svg>
          </button>
        )}
      </div>

      {sortedTeamPlayerIds.length === 0 ? (
        <div className="small text-body-secondary">Игроки не выбраны</div>
      ) : (
        <div className="d-grid gap-1">
          {sortedTeamPlayerIds.map((pid) => {
            const p = playerMap.get(pid);
            return (
              <div
                key={pid}
                className="d-flex justify-content-between align-items-center bg-dark border border-secondary rounded px-2 py-1 small"
              >
                <span>{p ? p.name : pid}</span>
                <button
                  type="button"
                  className="btn btn-sm py-0 px-2"
                  style={PRIMARY_BTN_STYLE}
                  onClick={() => onRemovePlayer(team.id, pid)}
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
