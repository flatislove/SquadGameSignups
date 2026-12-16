import { apiRequest } from '../../shared/api/http-client';
import type {
  CommunityActionStatItem,
  DayTeamStandingRow,
  GameReportDetailsData,
  LiveMatchScoreSummary,
  PersonalReportStats,
  PlayerMatchActionRow,
  ReportGameSummary,
  ReportsOverviewData,
  TeamRosterMember,
} from '../../pages/reports/reports.types';

export interface ReportsRequestOptions {
  apiBaseUrl?: string;
  token?: string | null;
  initData?: string;
}

function encodeSegment(value: string): string {
  return encodeURIComponent(value.trim());
}

function unwrapPayload(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  if (obj.report && typeof obj.report === 'object' && !Array.isArray(obj.report)) {
    return obj.report as Record<string, unknown>;
  }
  if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
    const nested = obj.data as Record<string, unknown>;
    if (
      nested.report &&
      typeof nested.report === 'object' &&
      !Array.isArray(nested.report)
    ) {
      return nested.report as Record<string, unknown>;
    }
    return nested;
  }
  return obj;
}

function parseNumberValue(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const num = Number(value);
    return Number.isFinite(num) ? num : 0;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const candidate = obj.count ?? obj.total ?? obj.value ?? 0;
    const num = Number(candidate);
    return Number.isFinite(num) ? num : 0;
  }
  return 0;
}

function pickNumber(obj: Record<string, unknown>, keys: string[]): number {
  for (const key of keys) {
    if (key in obj && obj[key] !== undefined && obj[key] !== null) {
      const parsed = parseNumberValue(obj[key]);
      if (parsed !== 0 || String(obj[key]).trim() === '0') {
        return parsed;
      }
    }
  }
  return 0;
}

function normalizeCommunityActions(
  payload: Record<string, unknown>,
  statsRaw: Record<string, unknown>,
): CommunityActionStatItem[] {
  const source =
    payload.community_actions ??
    payload.communityActions ??
    statsRaw.community_actions ??
    statsRaw.communityActions ??
    statsRaw.actions ??
    statsRaw.action_breakdown ??
    statsRaw.actionBreakdown ??
    [];

  const merged = new Map<string, number>();

  if (Array.isArray(source)) {
    for (const item of source) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const title = String(
        obj.title ?? obj.name ?? obj.action_title ?? obj.label ?? '',
      ).trim();
      if (!title) continue;
      const count = parseNumberValue(obj.count ?? obj.total ?? obj.value ?? 0);
      merged.set(title, (merged.get(title) ?? 0) + count);
    }
  } else if (source && typeof source === 'object') {
    for (const [key, val] of Object.entries(source as Record<string, unknown>)) {
      const title = String(key).trim();
      if (!title) continue;
      merged.set(title, (merged.get(title) ?? 0) + parseNumberValue(val));
    }
  }

  return Array.from(merged.entries()).map(([title, count]) => ({
    title,
    count,
  }));
}

function normalizeLiveScore(
  payload: Record<string, unknown>,
): LiveMatchScoreSummary | null {
  const rawScoreObj =
    (payload.live_score ??
      payload.liveScore ??
      payload.current_score ??
      payload.currentScore ??
      payload.score) as Record<string, unknown> | undefined;

  const activeMatch = Array.isArray(payload.matches)
    ? ((payload.matches as Record<string, unknown>[]).find(
        (m) => String(m.match_status ?? m.status ?? '').toLowerCase() !== 'finished',
      ) ?? (payload.matches[0] as Record<string, unknown> | undefined))
    : undefined;

  const source = rawScoreObj && typeof rawScoreObj === 'object' ? rawScoreObj : activeMatch;
  if (!source) {
    return null;
  }

  const teamAName = String(
    source.team_a_name ??
      source.teamAName ??
      source.team1_name ??
      source.home_name ??
      'Команда А',
  );
  const teamBName = String(
    source.team_b_name ??
      source.teamBName ??
      source.team2_name ??
      source.away_name ??
      'Команда Б',
  );
  const scoreA = pickNumber(source, [
    'score_a',
    'scoreA',
    'points_a',
    'pointsA',
    'team_a_score',
    'home_score',
    'score1',
  ]);
  const scoreB = pickNumber(source, [
    'score_b',
    'scoreB',
    'points_b',
    'pointsB',
    'team_b_score',
    'away_score',
    'score2',
  ]);

  const setsARaw = source.sets_a ?? source.setsA ?? source.set_wins_a ?? null;
  const setsBRaw = source.sets_b ?? source.setsB ?? source.set_wins_b ?? null;
  const setsA =
    setsARaw !== null && setsARaw !== undefined && setsARaw !== ''
      ? parseNumberValue(setsARaw)
      : null;
  const setsB =
    setsBRaw !== null && setsBRaw !== undefined && setsBRaw !== ''
      ? parseNumberValue(setsBRaw)
      : null;

  const statusVal =
    typeof source.match_status === 'string'
      ? source.match_status
      : typeof source.status === 'string'
        ? source.status
        : null;

  return {
    matchId:
      typeof source.id === 'string'
        ? source.id
        : typeof source.match_id === 'string'
          ? source.match_id
          : undefined,
    teamAName,
    teamBName,
    scoreA,
    scoreB,
    setsA,
    setsB,
    status: statusVal,
  };
}

function normalizeReportsOverview(raw: unknown): ReportsOverviewData {
  const payload = unwrapPayload(raw);
  const statsRaw = (payload.personal_stats ??
    payload.personalStats ??
    payload.stats ??
    {}) as Record<string, unknown>;

  const gamesCount = pickNumber(statsRaw, [
    'games_count',
    'gamesCount',
    'days_count',
    'daysCount',
  ]);
  const wins = pickNumber(statsRaw, ['wins', 'win_count', 'winCount']);
  const losses = pickNumber(statsRaw, ['losses', 'loss_count', 'lossCount']);
  const explicitTotalGames = pickNumber(statsRaw, [
    'total_games',
    'totalGames',
    'matches_count',
    'matchesCount',
  ]);
  const totalGamesCount =
    explicitTotalGames > 0
      ? explicitTotalGames
      : wins + losses > 0
        ? wins + losses
        : gamesCount;

  const rawWinRate = pickNumber(statsRaw, [
    'win_rate',
    'winRate',
    'winrate',
  ]);
  const winRate =
    rawWinRate > 0
      ? rawWinRate <= 1
        ? rawWinRate * 100
        : rawWinRate
      : wins + losses > 0
        ? (wins / (wins + losses)) * 100
        : 0;

  const communityActions = normalizeCommunityActions(payload, statsRaw);

  const lastVisitRaw =
    statsRaw.last_visit_date ??
    statsRaw.lastVisitDate ??
    statsRaw.last_visit ??
    null;

  const personalStats: PersonalReportStats = {
    gamesCount,
    winRate,
    lastVisitDate:
      typeof lastVisitRaw === 'string' && lastVisitRaw.trim()
        ? lastVisitRaw.trim()
        : null,
    totalGamesCount,
    wins,
    losses,
    communityActions,
  };

  const gamesListRaw = Array.isArray(payload.games)
    ? payload.games
    : Array.isArray(payload.items)
      ? payload.items
      : [];

  const games: ReportGameSummary[] = gamesListRaw.map(
    (item: unknown, idx: number) => {
      const g = (item ?? {}) as Record<string, unknown>;
      const gameDate = String(g.game_date ?? g.gameDate ?? g.date ?? '');
      const liveTableRaw = g.live_table_url ?? g.liveTableUrl ?? null;
      return {
        id: String(g.id ?? g.game_id ?? idx),
        title: String(
          g.title ?? (gameDate ? `Игра ${gameDate}` : `Игра #${idx + 1}`),
        ),
        gameDate,
        startTime: typeof g.start_time === 'string' ? g.start_time : undefined,
        endTime: typeof g.end_time === 'string' ? g.end_time : undefined,
        status: typeof g.status === 'string' ? g.status : undefined,
        participated: Boolean(
          g.participated ??
            g.is_participant ??
            g.attended ??
            g.user_participated ??
            false,
        ),
        liveTableUrl:
          typeof liveTableRaw === 'string' && liveTableRaw.trim()
            ? liveTableRaw.trim()
            : null,
      };
    },
  );

  return { personalStats, games };
}

function normalizeGameReport(
  raw: unknown,
  fallbackGameId: string,
): GameReportDetailsData {
  const payload = unwrapPayload(raw);
  const rawPlayerRows = Array.isArray(payload.player_rows)
    ? payload.player_rows
    : Array.isArray(payload.players)
      ? payload.players
      : Array.isArray(payload.player_stats)
        ? payload.player_stats
        : [];

  const columnSet = new Set<string>(
    Array.isArray(payload.action_columns)
      ? payload.action_columns.map((c) => String(c)).filter(Boolean)
      : [],
  );

  const playerRows: PlayerMatchActionRow[] = rawPlayerRows.map(
    (item: unknown, index: number) => {
      const row = (item ?? {}) as Record<string, unknown>;
      const breakdownRaw = row.action_breakdown ?? row.actions ?? {};
      const actionBreakdown: Record<string, number> = {};
      let totalFromBreakdown = 0;

      if (Array.isArray(breakdownRaw)) {
        for (const entry of breakdownRaw) {
          if (!entry || typeof entry !== 'object') continue;
          const eObj = entry as Record<string, unknown>;
          const title = String(
            eObj.action_title ?? eObj.title ?? eObj.name ?? eObj.action_name ?? '',
          ).trim();
          if (!title) continue;
          const count = parseNumberValue(
            eObj.count ?? eObj.total ?? eObj.quantity ?? 1,
          );
          actionBreakdown[title] = (actionBreakdown[title] ?? 0) + count;
          totalFromBreakdown += count;
          columnSet.add(title);
        }
      } else if (breakdownRaw && typeof breakdownRaw === 'object') {
        for (const [k, v] of Object.entries(
          breakdownRaw as Record<string, unknown>,
        )) {
          const key = String(k).trim();
          if (!key) continue;
          const count = parseNumberValue(v);
          actionBreakdown[key] = count;
          totalFromBreakdown += count;
          columnSet.add(key);
        }
      }

      const totalActions =
        typeof row.total_actions === 'number'
          ? row.total_actions
          : typeof row.totalActions === 'number'
            ? row.totalActions
            : totalFromBreakdown;

      const playerName = String(
        row.player_name ?? row.playerName ?? row.name ?? 'Игрок',
      );
      const playerId = String(row.player_id ?? row.playerId ?? row.id ?? index);

      return {
        id: playerId,
        name: playerName,
        playerId,
        playerName,
        username:
          typeof row.telegram_username === 'string'
            ? row.telegram_username
            : typeof row.username === 'string'
              ? row.username
              : null,
        teamId: String(row.team_id ?? row.teamId ?? ''),
        teamName: String(row.team_name ?? row.teamName ?? '—'),
        actionBreakdown,
        totalActions,
        points: Number(row.points ?? 0) || 0,
      };
    },
  );

  const rawStandings = Array.isArray(payload.standings)
    ? payload.standings
    : Array.isArray(payload.team_standings)
      ? payload.team_standings
      : Array.isArray(payload.teams)
        ? payload.teams
        : [];

  const standings: DayTeamStandingRow[] = rawStandings.map(
    (item: unknown, idx: number) => {
      const s = (item ?? {}) as Record<string, unknown>;
      const rawRoster = Array.isArray(s.roster)
        ? s.roster
        : Array.isArray(s.players)
          ? s.players
          : [];

      const roster: TeamRosterMember[] = rawRoster.map(
        (m: unknown, mIdx: number) => {
          const member = (m ?? {}) as Record<string, unknown>;
          return {
            id: String(member.id ?? member.player_id ?? mIdx),
            name: String(member.name ?? member.player_name ?? 'Игрок'),
            username:
              typeof member.telegram_username === 'string'
                ? member.telegram_username
                : typeof member.username === 'string'
                  ? member.username
                  : null,
          };
        },
      );

      return {
        teamId: String(s.team_id ?? s.teamId ?? s.id ?? idx),
        teamName: String(s.team_name ?? s.teamName ?? s.name ?? 'Команда'),
        rank: Number(s.rank ?? s.place ?? idx + 1) || idx + 1,
        played: Number(s.played ?? s.matches_played ?? 0) || 0,
        wins: Number(s.wins ?? 0) || 0,
        losses: Number(s.losses ?? 0) || 0,
        pointsFor: Number(s.points_for ?? s.pointsFor ?? s.scored ?? 0) || 0,
        pointsAgainst:
          Number(s.points_against ?? s.pointsAgainst ?? s.conceded ?? 0) || 0,
        points: Number(s.points ?? s.score ?? 0) || 0,
        roster,
      };
    },
  );

  const liveTableRaw = payload.live_table_url ?? payload.liveTableUrl ?? null;

  return {
    gameId: String(payload.game_id ?? payload.id ?? fallbackGameId),
    gameTitle: String(payload.game_title ?? payload.title ?? 'Отчёт по игре'),
    gameDate: String(
      payload.game_date ?? payload.gameDate ?? payload.date ?? '',
    ),
    liveTableUrl:
      typeof liveTableRaw === 'string' && liveTableRaw.trim()
        ? liveTableRaw.trim()
        : null,
    liveScore: normalizeLiveScore(payload),
    actionColumns: Array.from(columnSet),
    playerRows,
    standings,
  };
}

async function requestReportsEndpoint(
  path: string,
  options: ReportsRequestOptions,
): Promise<Record<string, unknown>> {
  return apiRequest<Record<string, unknown>>(path, {
    method: 'GET',
    apiBaseUrl: options.apiBaseUrl,
    token: options.token,
    initData: options.initData,
  });
}

export async function fetchReportsOverview(
  communityId: string,
  options: ReportsRequestOptions = {},
): Promise<ReportsOverviewData> {
  const raw = await requestReportsEndpoint(
    `/communities/${encodeSegment(communityId)}/reports`,
    options,
  );
  return normalizeReportsOverview(raw);
}

export async function fetchGameReportDetails(
  communityId: string,
  gameId: string,
  options: ReportsRequestOptions = {},
): Promise<GameReportDetailsData> {
  const raw = await requestReportsEndpoint(
    `/communities/${encodeSegment(communityId)}/reports/games/${encodeSegment(gameId)}`,
    options,
  );
  return normalizeGameReport(raw, gameId);
}

export async function publishGameReport(
  communityId: string,
  gameId: string,
  tokenOrOptions?: string | null | ReportsRequestOptions,
): Promise<{ queued: boolean }> {
  const options: ReportsRequestOptions =
    typeof tokenOrOptions === 'string' || tokenOrOptions == null
      ? { token: tokenOrOptions }
      : tokenOrOptions;

  return apiRequest<{ queued: boolean }>(
    `/communities/${encodeSegment(communityId)}/reports/games/${encodeSegment(gameId)}/publish`,
    {
      method: 'POST',
      apiBaseUrl: options.apiBaseUrl,
      token: options.token,
      initData: options.initData,
    },
  );
}
