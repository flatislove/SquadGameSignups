import { apiRequest } from '../../shared/api/http-client';

export type PlayerGender = 'male' | 'female' | 'unknown';

export interface Participant {
  id: string;
  community_id: number;
  name: string;
  gender: PlayerGender;
  telegram_username: string | null;
  telegram_id: number | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface ParticipantCreateInput {
  name: string;
  gender?: PlayerGender;
  telegram_username?: string | null;
  telegram_id?: number | null;
}

export interface ParticipantUpdateInput {
  name: string;
  gender?: PlayerGender;
  telegram_username?: string | null;
  telegram_id?: number | null;
}

export function fetchParticipants(
  communityId: number,
  token: string,
): Promise<Participant[]> {
  return apiRequest<Participant[]>(`/communities/${communityId}/participants`, {
    method: 'GET',
    token,
  });
}

export function createParticipant(
  communityId: number,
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
  communityId: number,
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
  communityId: number,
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