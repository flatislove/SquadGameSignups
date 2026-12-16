export interface PersonalInfoIdentity {
  id: string;
  name: string;
  username?: string | null;
}

export interface CommunityActionStatItem {
  title: string;
  count: number;
}

export interface PersonalReportStats {
  gamesCount: number;
  winRate: number;
  lastVisitDate: string | null;
  totalGamesCount?: number;
  wins?: number;
  losses?: number;
  communityActions?: CommunityActionStatItem[];
}

export interface ReportGameSummary {
  id: string;
  title: string;
  gameDate: string;
  startTime?: string;
  endTime?: string;
  status?: string;
  participated: boolean;
  liveTableUrl?: string | null;
}

export interface PlayerMatchActionRow extends PersonalInfoIdentity {
  playerId: string;
  playerName: string;
  teamId: string;
  teamName: string;
  actionBreakdown: Record<string, number>;
  totalActions: number;
  points: number;
}

export interface TeamRosterMember extends PersonalInfoIdentity {}

export interface DayTeamStandingRow {
  teamId: string;
  teamName: string;
  rank: number;
  played: number;
  wins: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  points: number;
  roster: TeamRosterMember[];
}

export interface LiveMatchScoreSummary {
  matchId?: string;
  teamAName: string;
  teamBName: string;
  scoreA: number;
  scoreB: number;
  setsA?: number | null;
  setsB?: number | null;
  status?: string | null;
}

export interface GameReportDetailsData {
  gameId: string;
  gameTitle: string;
  gameDate: string;
  liveTableUrl?: string | null;
  liveScore?: LiveMatchScoreSummary | null;
  actionColumns: string[];
  playerRows: PlayerMatchActionRow[];
  standings: DayTeamStandingRow[];
}

export interface ReportsOverviewData {
  personalStats: PersonalReportStats;
  games: ReportGameSummary[];
}
