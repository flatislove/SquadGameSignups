import { httpRequest } from '../../shared/api/http-client';

export interface AuthUser {
  id: number;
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

export async function authenticateWithTelegram(initData: string): Promise<TelegramAuthResponse> {
  return httpRequest<TelegramAuthResponse>('/auth/telegram', {
    method: 'POST',
    body: JSON.stringify({ initData }),
  });
}