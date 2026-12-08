import { apiRequest } from '../../shared/api/http-client';

export type TelegramGroupRole = 'creator' | 'administrator' | 'member';
export type ParticipantGender = 'male' | 'female' | 'unknown';

export interface Participant {
  id: string;
  community_id: string;
  name: string;
  role?: TelegramGroupRole;
  gender?: ParticipantGender | null;
  telegram_username: string | null;
  telegram_id: number | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface ParticipantCreateInput {
  name: string;
  role?: TelegramGroupRole;
  gender?: ParticipantGender | null;
  telegram_username?: string | null;
  telegram_id?: number | null;
}

export interface ParticipantUpdateInput {
  name?: string;
  role?: TelegramGroupRole;
  gender?: ParticipantGender | null;
  telegram_username?: string | null;
  telegram_id?: number | null;
  is_active?: boolean;
}

export function fetchParticipants(
  communityId: string,
  token: string,
): Promise<Participant[]> {
  return apiRequest<Participant[]>(`/communities/${communityId}/participants`, {
    method: 'GET',
    token,
  });
}

export function createParticipant(
  communityId: string,
  payload: ParticipantCreateInput,
  token: string,
): Promise<Participant> {
  return apiRequest<Participant>(`/communities/${communityId}/participants`, {
    method: 'POST',
    body: payload,
    token,
  });
}

export function updateParticipant(
  communityId: string,
  participantId: string,
  payload: ParticipantUpdateInput,
  token: string,
): Promise<Participant> {
  return apiRequest<Participant>(
    `/communities/${communityId}/participants/${participantId}`,
    {
      method: 'PATCH',
      body: payload,
      token,
    },
  );
}

export function deleteParticipant(
  communityId: string,
  participantId: string,
  token: string,
): Promise<void> {
  return apiRequest<void>(
    `/communities/${communityId}/participants/${participantId}`,
    {
      method: 'DELETE',
      token,
    },
  );
}