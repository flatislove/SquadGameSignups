import { apiRequest } from '../../shared/api/http-client';
import type {
  DayTeamStandingRow,
  GameReportDetailsData,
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

function unwrapPayload(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  if (obj.data && typeof obj.data === 'object') {
    return obj.data as Record<string, unknown>;
  }
  return obj;
}

function normalizeReportsOverview(raw: unknown): ReportsOverviewData {
  const payload = unwrapPayload(raw);
  const statsRaw = (payload.personal_stats ??
    payload.personalStats ??
    payload.stats ??
    {}) as Record<string, unknown>;

  const gamesCount =
    Number(statsRaw.games_count ?? statsRaw.gamesCount ?? statsRaw.days_count ?? 0) || 0;
  const rawWinRate =
    Number(statsRaw.win_rate ?? statsRaw.winRate ?? statsRaw.winrate ?? 0) || 0;
  const winRate = rawWinRate > 0 && rawWinRate <= 1 ? rawWinRate * 100 : rawWinRate;
  const lastVisitRaw =
    statsRaw.last_visit_date ?? statsRaw.lastVisitDate ?? statsRaw.last_visit ?? null;

  const personalStats: PersonalReportStats = {
    gamesCount,
    winRate,
    lastVisitDate:
      typeof lastVisitRaw === 'string' && lastVisitRaw.trim()
        ? lastVisitRaw.trim()
        : null,
  };

  const gamesListRaw = Array.isArray(payload.games)
    ? payload.games
    : Array.isArray(payload.items)
      ? payload.items
      : [];

  const games: ReportGameSummary[] = gamesListRaw.map((item: unknown, idx: number) => {
    const g = (item ?? {}) as Record<string, unknown>;
    const gameDate = String(g.game_date ?? g.gameDate ?? g.date ?? '');
    const liveTableRaw = g.live_table_url ?? g.liveTableUrl ?? null;
    return {
      id: String(g.id ?? g.game_id ?? idx),
      title: String(g.title ?? (gameDate ? `Игра ${gameDate}` : `Игра #${idx + 1}`)),
      gameDate,
      startTime: typeof g.start_time === 'string' ? g.start_time : undefined,
      endTime: typeof g.end_time === 'string' ? g.end_time : undefined,
      status: typeof g.status === 'string' ? g.status : undefined,
      participated: Boolean(
        g.participated ?? g.is_participant ?? g.attended ?? g.user_participated ?? false
      ),
      liveTableUrl: typeof liveTableRaw === 'string' && liveTableRaw.trim() ? liveTableRaw.trim() : null,
    };
  });

  return { personalStats, games };
}

function normalizeGameReport(
  raw: unknown,
  fallbackGameId: string
): GameReportDetailsData {
  const payload = unwrapPayload(raw);
  const rawPlayerRows = Array.isArray(payload.player_rows)
    ? payload.player_rows
    : Array.isArray(payload.players)
      ? payload.players
      : [];

  const columnSet = new Set<string>(
    Array.isArray(payload.action_columns)
      ? payload.action_columns.map((c) => String(c))
      : []
  );

  const playerRows: PlayerMatchActionRow[] = rawPlayerRows.map(
    (item: unknown, index: number) => {
      const row = (item ?? {}) as Record<string, unknown>;
      const breakdownRaw =
        (row.action_breakdown ?? row.actions ?? {}) as Record<string, unknown>;
      const actionBreakdown: Record<string, number> = {};
      let totalFromBreakdown = 0;

      for (const [k, v] of Object.entries(breakdownRaw)) {
        const count = Number(v) || 0;
        actionBreakdown[k] = count;
        totalFromBreakdown += count;
        columnSet.add(k);
      }

      const totalActions =
        typeof row.total_actions === 'number'
          ? row.total_actions
          : typeof row.totalActions === 'number'
            ? row.totalActions
            : totalFromBreakdown;

      return {
        playerId: String(row.player_id ?? row.playerId ?? row.id ?? index),
        playerName: String(row.player_name ?? row.playerName ?? row.name ?? 'Игрок'),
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
    }
  );

  const rawStandings = Array.isArray(payload.standings)
    ? payload.standings
    : Array.isArray(payload.team_standings)
      ? payload.team_standings
      : [];

  const standings: DayTeamStandingRow[] = rawStandings.map(
    (item: unknown, idx: number) => {
      const s = (item ?? {}) as Record<string, unknown>;
      const rawRoster = Array.isArray(s.roster)
        ? s.roster
        : Array.isArray(s.players)
          ? s.players
          : [];

      const roster: TeamRosterMember[] = rawRoster.map((m: unknown, mIdx: number) => {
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
      });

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
    }
  );

  const liveTableRaw = payload.live_table_url ?? payload.liveTableUrl ?? null;

  return {
    gameId: String(payload.game_id ?? payload.id ?? fallbackGameId),
    gameTitle: String(payload.game_title ?? payload.title ?? 'Отчёт по игре'),
    gameDate: String(payload.game_date ?? payload.gameDate ?? payload.date ?? ''),
    liveTableUrl: typeof liveTableRaw === 'string' && liveTableRaw.trim() ? liveTableRaw.trim() : null,
    actionColumns: Array.from(columnSet),
    playerRows,
    standings,
  };
}

async function requestReportsEndpoint(
  path: string,
  options: ReportsRequestOptions
): Promise<Record<string, unknown>> {
  const base = (options.apiBaseUrl ?? '').trim().replace(/\/+$/, '');
  if (base) {
    const headers: Record<string, string> = {};
    if (options.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }
    if (options.initData) {
      headers['X-Telegram-Init-Data'] = options.initData;
    }
    const response = await fetch(`${base}${path}`, { method: 'GET', headers });
    if (!response.ok) {
      let detail = '';
      try {
        const errBody = (await response.json()) as Record<string, unknown>;
        if (typeof errBody.detail === 'string' && errBody.detail.trim()) {
          detail = `: ${errBody.detail.trim()}`;
        }
      } catch {
        // Игнорируем не-JSON тело ошибки
      }
      throw new Error(`Ошибка запроса отчётов (${response.status})${detail}`);
    }
    return (await response.json()) as Record<string, unknown>;
  }

  return apiRequest<Record<string, unknown>>(path, {
    method: 'GET',
    token: options.token,
    initData: options.initData,
  });
}

export async function fetchReportsOverview(
  communityId: string,
  options: ReportsRequestOptions = {}
): Promise<ReportsOverviewData> {
  const raw = await requestReportsEndpoint(
    `/communities/${communityId}/reports`,
    options
  );
  return normalizeReportsOverview(raw);
}

export async function fetchGameReportDetails(
  communityId: string,
  gameId: string,
  options: ReportsRequestOptions = {}
): Promise<GameReportDetailsData> {
  const raw = await requestReportsEndpoint(
    `/communities/${communityId}/reports/games/${gameId}`,
    options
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
    `/communities/${communityId}/reports/games/${gameId}/publish`,
    {
      method: 'POST',
      token: options.token,
      initData: options.initData,
    },
  );
}
