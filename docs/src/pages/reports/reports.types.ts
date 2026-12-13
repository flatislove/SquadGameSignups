export interface PersonalInfoIdentity {
  id: string;
  name: string;
  username?: string | null;
}

export interface PersonalReportStats {
  gamesCount: number;
  winRate: number;
  lastVisitDate: string | null;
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

export interface GameReportDetailsData {
  gameId: string;
  gameTitle: string;
  gameDate: string;
  liveTableUrl?: string | null;
  actionColumns: string[];
  playerRows: PlayerMatchActionRow[];
  standings: DayTeamStandingRow[];
}

export interface ReportsOverviewData {
  personalStats: PersonalReportStats;
  games: ReportGameSummary[];
}
