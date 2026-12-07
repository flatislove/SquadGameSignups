import { apiRequest } from '../../shared/api/http-client';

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

export async function fetchMyCommunities(token: string): Promise<UserCommunity[]> {
  return apiRequest<UserCommunity[]>('/communities', {
    method: 'GET',
    token,
  });
}