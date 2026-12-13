import type { CSSProperties } from "react";
import type { MatchWorkspaceResponse } from "../../features/match-tracker/match-tracker.api";

// export const ACCENT_COLOR = "#d98a00";
export const ACCENT_COLOR = "#1E776D";
export const POSITIVE_ACTION_COLOR = "#2f855a";
export const NEGATIVE_ACTION_COLOR = "#c53030";
// export const DARK_INK_COLOR = "#1e2024";
export const DARK_INK_COLOR = "#fff";
export const LIGHT_TEXT_COLOR = "#f8f9fa";

export const RUSSO_ONE_STYLE: CSSProperties = {
  fontFamily: '"Russo One", sans-serif',
  fontWeight: 400,
};

export const PRIMARY_BTN_STYLE: CSSProperties = {
  ...RUSSO_ONE_STYLE,
  backgroundColor: ACCENT_COLOR,
  borderColor: ACCENT_COLOR,
  color: DARK_INK_COLOR,
};

export const POSITIVE_ACTION_BTN_STYLE: CSSProperties = {
  ...RUSSO_ONE_STYLE,
  backgroundColor: POSITIVE_ACTION_COLOR,
  borderColor: POSITIVE_ACTION_COLOR,
  color: LIGHT_TEXT_COLOR,
};

export const NEGATIVE_ACTION_BTN_STYLE: CSSProperties = {
  ...RUSSO_ONE_STYLE,
  backgroundColor: NEGATIVE_ACTION_COLOR,
  borderColor: NEGATIVE_ACTION_COLOR,
  color: LIGHT_TEXT_COLOR,
};

export function ensureRussoOneFontLoaded(): void {
  if (typeof document === "undefined") {
    return;
  }
  const linkId = "google-font-russo-one";
  if (document.getElementById(linkId)) {
    return;
  }
  const link = document.createElement("link");
  link.id = linkId;
  link.rel = "stylesheet";
  link.href =
    "https://fonts.googleapis.com/css2?family=Russo+One&subset=cyrillic&display=swap";
  document.head.appendChild(link);
}

export interface MatchTeam {
  id: string;
  name: string;
}

export interface MatchPlayer {
  id: string;
  name: string;
  username?: string | null;
  teamId: string;
  isSubstitute?: boolean;
  replacedPlayerId?: string | null;
  replacedPlayerName?: string | null;
  playedMostOfGameAsSub?: boolean;
}

export interface SubstitutionRecord {
  id: string;
  teamId: string;
  outgoingPlayerId: string;
  outgoingPlayerName: string;
  incomingPlayerId: string;
  incomingPlayerName: string;
  playedMostOfGame: boolean;
}

export interface CommunityActionItem {
  id: string;
  title: string;
  points?: number;
  deltaLeft?: number;
  deltaRight?: number;
}

export interface MatchLogEntry {
  id: string;
  serverLogId?: string;
  timestamp: string;
  playerId: string;
  playerName: string;
  teamId: string;
  teamName: string;
  actionId: string;
  actionTitle: string;
  kind: "activity";
  scoreSnapshot: { left: number; right: number };
}

export interface LiveTableWorkspaceFields {
  live_table_url?: string | null;
  liveTableUrl?: string | null;
}

export interface GameMatchPageProps {
  gameId: string;
  communityId?: string;
  apiBaseUrl?: string;
  token?: string;
  initialTeams?: MatchTeam[];
  initialPlayers?: MatchPlayer[];
  initialWorkspace?: MatchWorkspaceResponse & LiveTableWorkspaceFields;
  onOpenLineups: () => void;
  onBack: () => void;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RESERVE_STATUSES = new Set(["reserve", "резерв"]);

export function isUuid(value: string): boolean {
  return UUID_RE.test(value.trim());
}

function formatLogTimestamp(raw?: string | null): string {
  if (!raw) return "";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function buildPlayersFromWorkspace(ws: MatchWorkspaceResponse): MatchPlayer[] {
  if (!ws.teams || ws.teams.length === 0) return [];
  const activeSignups = (ws.signups ?? []).filter((s) => {
    const status = String(
      (s as unknown as Record<string, unknown>).signup_status ??
        (s as unknown as Record<string, unknown>).status ??
        ""
    )
      .trim()
      .toLowerCase();
    return !RESERVE_STATUSES.has(status);
  });
  const signupMap = new Map(
    activeSignups.map((s) => [
      s.player_id,
      { name: s.name, username: s.telegram_username ?? null },
    ])
  );
  const result: MatchPlayer[] = [];
  for (const team of ws.teams) {
    for (const pid of team.player_ids ?? []) {
      const info = signupMap.get(pid);
      result.push({
        id: pid,
        name: info?.name ?? pid.slice(0, 8),
        username: info?.username ?? null,
        teamId: team.id,
        isSubstitute: false,
        replacedPlayerId: null,
        replacedPlayerName: null,
        playedMostOfGameAsSub: false,
      });
    }
  }
  return result.sort((a, b) =>
    a.name.localeCompare(b.name, "ru", { sensitivity: "base" })
  );
}

export function mapWorkspaceLogsForMatch(
  ws: MatchWorkspaceResponse,
  matchId: string | null,
  fallbackLeft: number,
  fallbackRight: number
): MatchLogEntry[] {
  const source = ws.action_logs ?? [];
  const teamNameById = new Map((ws.teams ?? []).map((t) => [t.id, t.name]));
  const communityActionIds = new Set(
    (ws.actions ?? []).map((act) => act.id).filter(Boolean)
  );
  const hasCommunityActions = communityActionIds.size > 0;

  const filtered = matchId
    ? source.filter((item) => item.match_id === matchId)
    : source.filter((item) => item.match_id == null);

  return filtered
    .filter((item) => {
      if (!item.action_title || !item.action_title.trim()) return false;
      if (hasCommunityActions) {
        return Boolean(item.action_id && communityActionIds.has(item.action_id));
      }
      return true;
    })
    .map((item) => {
      const details = (item.details ?? {}) as Record<string, unknown>;
      const leftVal = Number(details.score_left);
      const rightVal = Number(details.score_right);
      const teamId = String(details.team_id ?? "");
      const teamName =
        String(details.team_name ?? "").trim() || teamNameById.get(teamId) || "";

      return {
        id: item.id,
        serverLogId: item.id,
        timestamp: formatLogTimestamp(item.created_at),
        playerId: item.player_id ?? "",
        playerName: item.player_name ?? "Игрок",
        teamId,
        teamName,
        actionId: item.action_id,
        actionTitle: item.action_title.trim(),
        kind: "activity",
        scoreSnapshot: {
          left: Number.isFinite(leftVal) ? Math.max(0, leftVal) : fallbackLeft,
          right: Number.isFinite(rightVal) ? Math.max(0, rightVal) : fallbackRight,
        },
      };
    });
}
