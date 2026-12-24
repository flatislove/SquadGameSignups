import { getSessionToken } from '../auth/session-store';
import { apiRequest, createIdempotencyKey } from '../../shared/api/http-client';

export interface GameSummaryItem {
  id: string;
  community_id: string;
  preset_id?: string | null;
  title: string;
  game_date: string;
  start_time: string;
  end_time: string;
  player_limit: number;
  entry_fee?: number | string;
  organizer_name?: string;
  payment_details?: string;
  status: string;
  confirmed_count: number;
  reserve_count: number;
  announcement_status?: string | null;
}

export interface SignedUpPlayerItem {
  signup_id: string;
  player_id: string;
  name: string;
  telegram_username?: string | null;
  gender: 'male' | 'female' | 'unknown' | string;
  signup_status: string;
  payment_status: string;
}

export interface CommunityActionItem {
  id: string;
  community_id: string;
  title: string;
  points: number;
}

export interface GameTeamItem {
  id: string;
  game_id: string;
  name: string;
  player_ids: string[];
}

export interface GameMatchItem {
  id: string;
  game_id: string;
  team_a_id: string;
  team_b_id: string;
  match_order: number;
  team_a_score: number;
  team_b_score: number;
  match_status: 'pending' | 'scheduled' | 'live' | 'finished';
  finished_at?: string | null;
}

export interface SubstitutionItem {
  id: string;
  game_id: string;
  match_id: string;
  team_id: string;
  outgoing_player_id: string;
  incoming_player_id: string;
  played_full_set: boolean;
  played_most_of_game?: boolean;
  credit_player_id: string;
  created_at: string;
}

export interface MatchSubstitutionPayload {
  team_id: string;
  outgoing_player_id: string;
  incoming_player_id: string;
  played_most_of_game: boolean;
  played_full_set?: boolean;
  credit_player_id?: string;
}

export interface ActionLogItem {
  id: string;
  game_id: string;
  match_id?: string | null;
  action_id: string;
  action_title: string;
  points: number;
  player_id?: string | null;
  player_name?: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface ScoreboardInfo {
  enabled: boolean;
  scoreboard_id?: string | null;
  name?: string | null;
  version: number;
  status?: string | null;
  web_app_url?: string | null;
  last_seen_at?: string | null;
}

export interface LiveTablePublishResult {
  game_id: string;
  status: string;
  delivered: boolean;
  reason?: string;
  chat_id?: number | string | null;
  message_id?: number | null;
  live_table_url?: string | null;
  url?: string | null;
  message?: string | null;
  matches_count?: number;
  error?: string;
}

export interface PublishLiveTablePayload {
  game_id?: string;
  community_id?: string;
  match_id?: string | null;
  match_number?: number;
  left_team_id?: string;
  right_team_id?: string;
  score_left?: number;
  score_right?: number;
  transport?: 'editMessageText' | string;
}

export interface MatchWorkspaceResponse {
  game_id: string;
  community_id: string;
  title: string;
  game_date: string;
  start_time: string;
  end_time: string;
  status: string;
  scoreboard: ScoreboardInfo;
  live_table?: LiveTablePublishResult | null;
  signups: SignedUpPlayerItem[];
  actions: CommunityActionItem[];
  teams: GameTeamItem[];
  matches: GameMatchItem[];
  substitutions: SubstitutionItem[];
  action_logs: ActionLogItem[];
}

export interface MatchTrackerApiOptions {
  apiBaseUrl?: string;
  token?: string | null;
  initDataRaw?: string;
}

function encodeSegment(value: string): string {
  return encodeURIComponent(value.trim());
}

function toRequestOptions(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  options?: MatchTrackerApiOptions,
  body?: unknown,
) {
  const resolvedToken = options?.token?.trim() || getSessionToken();
  return {
    method,
    apiBaseUrl: options?.apiBaseUrl,
    token: resolvedToken,
    initData: options?.initDataRaw,
    body,
    ...(method !== 'GET' ? { idempotencyKey: createIdempotencyKey() } : {}),
  };
}

function normalizeDetails(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function normalizeScoreboardInfo(raw?: ScoreboardInfo | null): ScoreboardInfo {
  return {
    enabled: Boolean(raw?.enabled),
    scoreboard_id: raw?.scoreboard_id ?? null,
    name: raw?.name ?? null,
    version: Number(raw?.version) || 0,
    status: raw?.status ?? null,
    web_app_url: raw?.web_app_url ?? null,
    last_seen_at: raw?.last_seen_at ?? null,
  };
}

function normalizeLiveTableResult(
  raw: LiveTablePublishResult,
): LiveTablePublishResult {
  const resolvedUrl =
    (typeof raw.live_table_url === 'string' && raw.live_table_url.trim()) ||
    (typeof raw.url === 'string' && raw.url.trim()) ||
    null;
  return {
    ...raw,
    live_table_url: resolvedUrl,
    url: resolvedUrl,
  };
}

function normalizeWorkspace(ws: MatchWorkspaceResponse): MatchWorkspaceResponse {
  return {
    ...ws,
    scoreboard: normalizeScoreboardInfo(ws.scoreboard),
    live_table: ws.live_table ? normalizeLiveTableResult(ws.live_table) : null,
    signups: ws.signups ?? [],
    actions: ws.actions ?? [],
    teams: (ws.teams ?? []).map((team) => ({
      ...team,
      player_ids: Array.isArray(team.player_ids) ? team.player_ids : [],
    })),
    matches: (ws.matches ?? []).map((match) => ({
      ...match,
      team_a_score: Number(match.team_a_score) || 0,
      team_b_score: Number(match.team_b_score) || 0,
    })),
    substitutions: ws.substitutions ?? [],
    action_logs: (ws.action_logs ?? []).map((entry) => ({
      ...entry,
      details: normalizeDetails(entry.details),
    })),
  };
}

function normalizeGamesList(raw: unknown): GameSummaryItem[] {
  if (Array.isArray(raw)) {
    return raw as GameSummaryItem[];
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.items)) {
      return obj.items as GameSummaryItem[];
    }
    if (Array.isArray(obj.games)) {
      return obj.games as GameSummaryItem[];
    }
    if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
      const nested = obj.data as Record<string, unknown>;
      if (Array.isArray(nested.items)) {
        return nested.items as GameSummaryItem[];
      }
      if (Array.isArray(nested.games)) {
        return nested.games as GameSummaryItem[];
      }
    }
    if (Array.isArray(obj.data)) {
      return obj.data as GameSummaryItem[];
    }
  }
  return [];
}

export async function fetchCommunityGames(
  communityId: string,
  options?: MatchTrackerApiOptions,
): Promise<GameSummaryItem[]> {
  const raw = await apiRequest<unknown>(
    `/communities/${encodeSegment(communityId)}/games`,
    toRequestOptions('GET', options),
  );
  return normalizeGamesList(raw);
}

export async function fetchMatchWorkspace(
  gameId: string,
  options?: MatchTrackerApiOptions,
): Promise<MatchWorkspaceResponse> {
  const raw = await apiRequest<MatchWorkspaceResponse>(
    `/games/${encodeSegment(gameId)}/match-workspace`,
    toRequestOptions('GET', options),
  );
  return normalizeWorkspace(raw);
}

export async function saveGameRosters(
  gameId: string,
  teams: Array<{ id?: string; name: string; player_ids: string[] }>,
  options?: MatchTrackerApiOptions,
): Promise<GameTeamItem[]> {
  const raw = await apiRequest<GameTeamItem[] | { teams?: GameTeamItem[] }>(
    `/games/${encodeSegment(gameId)}/rosters`,
    toRequestOptions('PUT', options, { teams }),
  );
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.teams)) return raw.teams;
  return [];
}

export async function saveMatchResult(
  gameId: string,
  payload: {
    match_id?: string;
    team_a_id: string;
    team_b_id: string;
    match_order?: number;
    team_a_score: number;
    team_b_score: number;
    match_status?: 'pending' | 'scheduled' | 'live' | 'finished';
    substitutions?: MatchSubstitutionPayload[];
  },
  options?: MatchTrackerApiOptions,
): Promise<GameMatchItem> {
  const raw = await apiRequest<GameMatchItem | { match?: GameMatchItem }>(
    `/games/${encodeSegment(gameId)}/matches`,
    toRequestOptions('POST', options, payload),
  );
  if (raw && typeof raw === 'object' && 'match' in raw && raw.match) {
    return raw.match;
  }
  return raw as GameMatchItem;
}

export async function updateGameMatch(
  gameId: string,
  matchId: string,
  payload: {
    team_a_id?: string;
    team_b_id?: string;
    match_order?: number;
    team_a_score?: number;
    team_b_score?: number;
    match_status?: 'pending' | 'scheduled' | 'live' | 'finished';
  },
  options?: MatchTrackerApiOptions,
): Promise<GameMatchItem> {
  const raw = await apiRequest<GameMatchItem | { match?: GameMatchItem }>(
    `/games/${encodeSegment(gameId)}/matches/${encodeSegment(matchId)}`,
    toRequestOptions('PATCH', options, payload),
  );
  if (raw && typeof raw === 'object' && 'match' in raw && raw.match) {
    return raw.match;
  }
  return raw as GameMatchItem;
}

export async function deleteGameMatch(
  gameId: string,
  matchId: string,
  options?: MatchTrackerApiOptions,
): Promise<void> {
  await apiRequest<void>(
    `/games/${encodeSegment(gameId)}/matches/${encodeSegment(matchId)}`,
    toRequestOptions('DELETE', options),
  );
}

export async function createSubstitution(
  gameId: string,
  payload: {
    match_id?: string | null;
    match_order?: number;
    team_id: string;
    outgoing_player_id: string;
    incoming_player_id: string;
    played_full_set?: boolean;
    played_most_of_game?: boolean;
    credit_player_id?: string;
  },
  options?: MatchTrackerApiOptions,
): Promise<SubstitutionItem> {
  return apiRequest<SubstitutionItem>(
    `/games/${encodeSegment(gameId)}/substitutions`,
    toRequestOptions('POST', options, payload),
  );
}

export async function recordGameAction(
  gameId: string,
  payload: {
    match_id?: string;
    action_id: string;
    player_id?: string;
    increment_score_team_id?: string;
    details?: Record<string, unknown>;
  },
  options?: MatchTrackerApiOptions,
): Promise<ActionLogItem> {
  const item = await apiRequest<ActionLogItem>(
    `/games/${encodeSegment(gameId)}/actions`,
    toRequestOptions('POST', options, payload),
  );
  return { ...item, details: normalizeDetails(item.details) };
}

export async function updateGameAction(
  gameId: string,
  actionId: string,
  payload: {
    title?: string;
    points?: number;
  },
  options?: MatchTrackerApiOptions,
): Promise<CommunityActionItem> {
  return apiRequest<CommunityActionItem>(
    `/games/${encodeSegment(gameId)}/actions/${encodeSegment(actionId)}`,
    toRequestOptions('PATCH', options, payload),
  );
}

export async function deleteGameActionLog(
  gameId: string,
  actionLogId: string,
  options?: MatchTrackerApiOptions,
): Promise<void> {
  await apiRequest<void>(
    `/games/${encodeSegment(gameId)}/actions/${encodeSegment(actionLogId)}`,
    toRequestOptions('DELETE', options),
  );
}

export async function publishOrUpdateLiveTable(
  gameId: string,
  options?: MatchTrackerApiOptions,
  payload?: PublishLiveTablePayload,
): Promise<LiveTablePublishResult> {
  const raw = await apiRequest<LiveTablePublishResult>(
    `/games/${encodeSegment(gameId)}/match-tracker/live-table`,
    toRequestOptions('POST', options, payload),
  );
  return normalizeLiveTableResult(raw);
}
