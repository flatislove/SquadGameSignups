import { getSessionToken } from '../auth/session-store';
import {
  apiRequest,
  createIdempotencyKey,
  type ApiRequestOptions,
} from '../../shared/api/http-client';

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
  use_scoreboard?: boolean;
  settings?: Record<string, unknown>;
  role: CommunityRole;
}

export interface UpdateCommunitySettingsRequest {
  use_scoreboard?: boolean;
  default_player_limit?: number;
  default_start_time?: string | null;
  default_venue_id?: string | null;
  game_day_weekday?: number | null;
  settings?: Record<string, unknown>;
}

type UserCommunitiesListResponse =
  | UserCommunity[]
  | { items?: UserCommunity[]; communities?: UserCommunity[] };

function resolveAuthToken(token?: string | null): string | null {
  return token?.trim() || getSessionToken();
}

function normalizeCommunity(item: UserCommunity, idx: number): UserCommunity {
  const settings =
    item.settings && typeof item.settings === 'object'
      ? item.settings
      : undefined;
  const settingsScoreboard =
    settings && typeof settings.use_scoreboard === 'boolean'
      ? settings.use_scoreboard
      : undefined;
  const useScoreboard =
    typeof item.use_scoreboard === 'boolean'
      ? item.use_scoreboard
      : (settingsScoreboard ?? false);

  return {
    ...item,
    id: String(item.id ?? idx),
    title:
      typeof item.title === 'string' && item.title.trim()
        ? item.title.trim()
        : `Сообщество #${idx + 1}`,
    use_scoreboard: useScoreboard,
    settings: settings
      ? { ...settings, use_scoreboard: useScoreboard }
      : { use_scoreboard: useScoreboard },
  };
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

  return items.map(normalizeCommunity);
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

export async function updateCommunitySettings(
  communityId: string,
  payload: UpdateCommunitySettingsRequest,
  token?: string | null,
  options?: Pick<ApiRequestOptions, 'apiBaseUrl' | 'initData' | 'signal'>,
): Promise<UserCommunity> {
  const useScoreboard =
    typeof payload.use_scoreboard === 'boolean'
      ? payload.use_scoreboard
      : typeof payload.settings?.use_scoreboard === 'boolean'
        ? payload.settings.use_scoreboard
        : undefined;

  const body: UpdateCommunitySettingsRequest = {
    ...payload,
    ...(typeof useScoreboard === 'boolean'
      ? {
          use_scoreboard: useScoreboard,
          settings: {
            ...(payload.settings ?? {}),
            use_scoreboard: useScoreboard,
          },
        }
      : {}),
  };

  const raw = await apiRequest<UserCommunity>(
    `/communities/${encodeURIComponent(communityId.trim())}`,
    {
      ...options,
      method: 'PATCH',
      body,
      token: resolveAuthToken(token),
      idempotencyKey: createIdempotencyKey(),
    },
  );
  return normalizeCommunity(raw, 0);
}
