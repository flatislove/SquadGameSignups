import { apiRequest } from '../../shared/api/http-client';

export interface UserProfileResponse {
  id: string;
  tg_user_id: number;
  username: string | null;
  first_name: string;
  last_name: string | null;
  is_superuser: boolean;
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

export function applyCommunity(
  accessToken: string,
  communityId: string,
  initData?: string | null,
): Promise<UserProfileResponse> {
  return apiRequest<UserProfileResponse>('/auth/apply', {
    method: 'POST',
    token: accessToken,
    body: {
      community_id: communityId,
      init_data: initData ?? null,
    },
  });
}