import { getSessionToken } from '../auth/session-store';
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

function resolveAuthToken(token?: string | null): string | null {
  return token?.trim() || getSessionToken();
}

function normalizeCommunitiesList(
  raw: UserCommunitiesListResponse | undefined,
): UserCommunity[] {
  const items = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? Array.isArray(raw.items)
        ? raw.items
        : Array.isArray(raw.communities)
          ? raw.communities
          : []
      : [];

  return items.map((item, idx) => ({
    ...item,
    id: String(item.id ?? idx),
    title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : `Сообщество #${idx + 1}`,
  }));
}

export async function fetchMyCommunities(
  token?: string | null,
  options?: Pick<ApiRequestOptions, 'apiBaseUrl' | 'initData' | 'signal'>,
): Promise<UserCommunity[]> {
  const raw = await apiRequest<UserCommunitiesListResponse>('/communities', {
    ...options,
    method: 'GET',
    token: resolveAuthToken(token),
  });
  return normalizeCommunitiesList(raw);
}
