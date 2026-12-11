import { getSessionToken } from '../auth/session-store';
import { buildApiUrl } from '../../app/providers';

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
  credit_player_id: string;
  created_at: string;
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
}

export interface LiveTablePublishResult {
  game_id: string;
  status: string;
  delivered: boolean;
  reason?: string;
  chat_id?: number | string | null;
  message_id?: number | null;
  live_table_url?: string | null;
  matches_count?: number;
  error?: string;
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
  initDataRaw?: string;
}

function resolveApiUrl(path: string, explicitBaseUrl?: string): string {
  const cleanExplicit = explicitBaseUrl?.trim().replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const hasApiPrefix = /^\/api(\/|$)/i.test(cleanPath);
  const explicitEndsWithApi = cleanExplicit ? /\/api$/i.test(cleanExplicit) : false;

  const targetPath =
    explicitEndsWithApi && hasApiPrefix
      ? cleanPath.slice(4) || '/'
      : !explicitEndsWithApi && !hasApiPrefix
        ? `/api${cleanPath}`
        : cleanPath;

  return buildApiUrl(explicitBaseUrl, targetPath);
}

function buildHeaders(options?: MatchTrackerApiOptions): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getSessionToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (options?.initDataRaw) {
    headers['X-Telegram-Init-Data'] = options.initDataRaw;
  }
  return headers;
}

async function ensureOk(res: Response, fallback: string): Promise<void> {
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || fallback);
  }
}

async function handleJson<T>(res: Response, fallback: string): Promise<T> {
  await ensureOk(res, fallback);
  return res.json() as Promise<T>;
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

function normalizeWorkspace(ws: MatchWorkspaceResponse): MatchWorkspaceResponse {
  return {
    ...ws,
    signups: ws.signups ?? [],
    actions: ws.actions ?? [],
    teams: ws.teams ?? [],
    matches: ws.matches ?? [],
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
  const res = await fetch(
    resolveApiUrl(`/communities/${communityId}/games`, options?.apiBaseUrl),
    { headers: buildHeaders(options) },
  );
  const raw = await handleJson<unknown>(
    res,
    'Не удалось загрузить игры/анонсы группы',
  );
  return normalizeGamesList(raw);
}

export async function fetchMatchWorkspace(
  gameId: string,
  options?: MatchTrackerApiOptions,
): Promise<MatchWorkspaceResponse> {
  const res = await fetch(
    resolveApiUrl(`/games/${gameId}/match-workspace`, options?.apiBaseUrl),
    { headers: buildHeaders(options) },
  );
  const raw = await handleJson<MatchWorkspaceResponse>(
    res,
    'Не удалось загрузить данные матча',
  );
  return normalizeWorkspace(raw);
}

export async function saveGameRosters(
  gameId: string,
  teams: Array<{ id?: string; name: string; player_ids: string[] }>,
  options?: MatchTrackerApiOptions,
): Promise<GameTeamItem[]> {
  const res = await fetch(
    resolveApiUrl(`/games/${gameId}/rosters`, options?.apiBaseUrl),
    {
      method: 'PUT',
      headers: buildHeaders(options),
      body: JSON.stringify({ teams }),
    },
  );
  const raw = await handleJson<GameTeamItem[] | { teams?: GameTeamItem[] }>(
    res,
    'Не удалось сохранить составы',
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
  },
  options?: MatchTrackerApiOptions,
): Promise<GameMatchItem> {
  const res = await fetch(
    resolveApiUrl(`/games/${gameId}/matches`, options?.apiBaseUrl),
    {
      method: 'POST',
      headers: buildHeaders(options),
      body: JSON.stringify(payload),
    },
  );
  const raw = await handleJson<GameMatchItem | { match?: GameMatchItem }>(
    res,
    'Не удалось сохранить результат матча',
  );
  if (raw && typeof raw === 'object' && 'match' in raw && raw.match) {
    return raw.match;
  }
  return raw as GameMatchItem;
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
    credit_player_id?: string;
  },
  options?: MatchTrackerApiOptions,
): Promise<SubstitutionItem> {
  const res = await fetch(
    resolveApiUrl(`/games/${gameId}/substitutions`, options?.apiBaseUrl),
    {
      method: 'POST',
      headers: buildHeaders(options),
      body: JSON.stringify(payload),
    },
  );
  return handleJson<SubstitutionItem>(res, 'Не удалось зафиксировать замену');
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
  const res = await fetch(
    resolveApiUrl(`/games/${gameId}/actions`, options?.apiBaseUrl),
    {
      method: 'POST',
      headers: buildHeaders(options),
      body: JSON.stringify(payload),
    },
  );
  const item = await handleJson<ActionLogItem>(res, 'Не удалось записать активность');
  return { ...item, details: normalizeDetails(item.details) };
}

export async function deleteGameActionLog(
  gameId: string,
  actionLogId: string,
  options?: MatchTrackerApiOptions,
): Promise<void> {
  const res = await fetch(
    resolveApiUrl(`/games/${gameId}/actions/${actionLogId}`, options?.apiBaseUrl),
    {
      method: 'DELETE',
      headers: buildHeaders(options),
    },
  );
  await ensureOk(res, 'Не удалось отменить действие');
}

export async function publishOrUpdateLiveTable(
  gameId: string,
  options?: MatchTrackerApiOptions,
): Promise<LiveTablePublishResult> {
  const res = await fetch(
    resolveApiUrl(`/games/${gameId}/match-tracker/live-table`, options?.apiBaseUrl),
    {
      method: 'POST',
      headers: buildHeaders(options),
    },
  );
  return handleJson<LiveTablePublishResult>(
    res,
    'Не удалось опубликовать или обновить таблицу в группе',
  );
}
