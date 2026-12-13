import { ensureSessionToken } from '../auth/session-store';
import { apiRequest, createIdempotencyKey } from '../../shared/api/http-client';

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

function participantsCollectionPath(communityId: string): string {
  return `/communities/${encodeURIComponent(communityId.trim())}/participants`;
}

function participantItemPath(
  communityId: string,
  participantId: string,
): string {
  return `${participantsCollectionPath(communityId)}/${encodeURIComponent(participantId.trim())}`;
}

async function resolveToken(explicitToken?: string): Promise<string | null> {
  return ensureSessionToken(explicitToken);
}

export async function fetchParticipants(
  communityId: string,
  token?: string,
): Promise<Participant[]> {
  return apiRequest<Participant[]>(participantsCollectionPath(communityId), {
    method: 'GET',
    token: await resolveToken(token),
  });
}

export async function createParticipant(
  communityId: string,
  payload: ParticipantCreateInput,
  token?: string,
): Promise<Participant> {
  return apiRequest<Participant>(participantsCollectionPath(communityId), {
    method: 'POST',
    body: payload,
    token: await resolveToken(token),
    idempotencyKey: createIdempotencyKey(),
  });
}

export async function updateParticipant(
  communityId: string,
  participantId: string,
  payload: ParticipantUpdateInput,
  token?: string,
): Promise<Participant> {
  return apiRequest<Participant>(
    participantItemPath(communityId, participantId),
    {
      method: 'PATCH',
      body: payload,
      token: await resolveToken(token),
      idempotencyKey: createIdempotencyKey(),
    },
  );
}

export async function deleteParticipant(
  communityId: string,
  participantId: string,
  token?: string,
): Promise<void> {
  return apiRequest<void>(participantItemPath(communityId, participantId), {
    method: 'DELETE',
    token: await resolveToken(token),
    idempotencyKey: createIdempotencyKey(),
  });
}
