import { apiRequest, createIdempotencyKey } from '../../shared/api/http-client';

export interface UserProfileResponse {
  id: string;
  tg_user_id: number;
  username: string | null;
  first_name: string;
  last_name?: string | null;
}

export interface SessionResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: UserProfileResponse;
}

function normalizeToken(accessToken: string): string {
  const cleaned = accessToken.trim();
  if (!cleaned) {
    throw new Error('Access token must not be empty');
  }
  return cleaned;
}

export function authenticateTelegram(initData: string): Promise<SessionResponse> {
  const cleanedInitData = initData.trim();
  if (!cleanedInitData) {
    throw new Error('Telegram initData must not be empty');
  }
  return apiRequest<SessionResponse>('/auth/telegram', {
    method: 'POST',
    body: { init_data: cleanedInitData },
  });
}

export function fetchCurrentUser(
  accessToken: string,
): Promise<UserProfileResponse> {
  return apiRequest<UserProfileResponse>('/auth/me', {
    method: 'GET',
    token: normalizeToken(accessToken),
  });
}

export function applyCommunity(
  accessToken: string,
  communityId: string,
  initData?: string | null,
): Promise<UserProfileResponse> {
  const cleanedCommunityId = communityId.trim();
  if (!cleanedCommunityId) {
    throw new Error('Community ID must not be empty');
  }
  return apiRequest<UserProfileResponse>('/auth/apply', {
    method: 'POST',
    token: normalizeToken(accessToken),
    idempotencyKey: createIdempotencyKey(),
    body: {
      community_id: cleanedCommunityId,
      init_data: initData && initData.trim() ? initData.trim() : null,
    },
  });
}
