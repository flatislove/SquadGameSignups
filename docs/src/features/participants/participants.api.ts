import { apiRequest } from '../../shared/api/http-client';

export interface Participant {
  id: number;
  community_id: number;
  tg_user_id: number;
  name: string;
}

export interface ParticipantCreateInput {
  name: string;
  tg_user_id: number;
}

export interface ParticipantUpdateInput {
  name: string;
  tg_user_id: number;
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
  participantId: number,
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
  participantId: number,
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