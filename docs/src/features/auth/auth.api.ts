import { apiRequest } from '../../shared/api/http-client';

export interface AuthUser {
  id: string;
  telegram_id: number;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  is_superuser: boolean;
}

export interface TelegramAuthResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

export async function authenticateWithTelegram(
  initData: string,
): Promise<TelegramAuthResponse> {
  return apiRequest<TelegramAuthResponse>('/auth/telegram', {
    method: 'POST',
    body: { initData },
  });
}