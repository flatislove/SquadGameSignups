import type { MatchWorkspaceResponse } from "../features/match-tracker/match-tracker.api";

export interface MatchTeam {
  id: string;
  name: string;
}

export interface MatchPlayer {
  id: string;
  name: string;
  username?: string | null;
  teamId: string;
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

export interface GameMatchPageProps {
  gameId: string;
  communityId?: string;
  apiBaseUrl?: string;
  token?: string;
  initialTeams?: MatchTeam[];
  initialPlayers?: MatchPlayer[];
  initialWorkspace?: MatchWorkspaceResponse;
  onOpenLineups: () => void;
  onBack: () => void;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function buildPlayersFromWorkspace(ws: MatchWorkspaceResponse): MatchPlayer[] {
  if (!ws.teams || ws.teams.length === 0) return [];
  const signupMap = new Map(
    (ws.signups ?? []).map((s) => [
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
      });
    }
  }
  return result;
}