import { apiRequest } from '../../shared/api/http-client';

export interface UserProfileResponse {
  id: string;
  tg_user_id: number;
  username: string | null;
  first_name: string;
  last_name: string | null;
  is_active: boolean;
  trueskill_mu: number;
  trueskill_sigma: number;
  games_played: number;
}

export interface SessionResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: UserProfileResponse;
}

export function authenticateTelegram(initData: string): Promise<SessionResponse> {
  return apiRequest<SessionResponse>('/auth/telegram', {
    method: 'POST',
    body: { init_data: initData },
  });
}

export function fetchCurrentUser(accessToken: string): Promise<UserProfileResponse> {
  return apiRequest<UserProfileResponse>('/auth/me', {
    method: 'GET',
    token: accessToken,
  });
}