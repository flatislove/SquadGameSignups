import { apiRequest, type ApiRequestOptions } from '../../shared/api/http-client';

export type CommunityRole = 'creator' | 'administrator' | 'member';

export interface UserCommunity {
  id: string;
  chat_id: number;
  chat_type: string;
  title: string;
  is_active: boolean;
  default_player_limit: number;
  default_start_time?: string | null;
  default_venue_id?: string | null;
  game_day_weekday?: number | null;
  settings?: Record<string, unknown>;
  role: CommunityRole;
}

type UserCommunitiesListResponse =
  | UserCommunity[]
  | { items?: UserCommunity[]; communities?: UserCommunity[] };

function normalizeCommunitiesList(
  raw: UserCommunitiesListResponse | undefined,
): UserCommunity[] {
  if (Array.isArray(raw)) {
    return raw;
  }
  if (raw && typeof raw === 'object') {
    if (Array.isArray(raw.items)) return raw.items;
    if (Array.isArray(raw.communities)) return raw.communities;
  }
  return [];
}

function withApiPrefix(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return /^\/api(\/|$)/i.test(clean) ? clean : `/api${clean}`;
}

export async function fetchMyCommunities(
  token: string,
  options?: Pick<ApiRequestOptions, 'apiBaseUrl' | 'initData' | 'signal'>,
): Promise<UserCommunity[]> {
  const raw = await apiRequest<UserCommunitiesListResponse>(withApiPrefix('/communities'), {
    ...options,
    method: 'GET',
    token: token?.trim() || undefined,
  });
  return normalizeCommunitiesList(raw);
}
