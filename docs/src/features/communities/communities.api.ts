import { httpRequest } from '../../shared/api/http-client';

export type CommunityRole = 'owner' | 'admin' | 'moderator' | 'member' | 'guest';

export interface UserCommunity {
  id: number;
  chat_id: number;
  chat_type: string;
  title: string;
  is_active: boolean;
  default_player_limit: number;
  scoreboard_enabled: boolean;
  role: CommunityRole;
}

export async function fetchMyCommunities(token: string): Promise<UserCommunity[]> {
  return httpRequest<UserCommunity[]>('/communities', {
    method: 'GET',
    token,
  });
}