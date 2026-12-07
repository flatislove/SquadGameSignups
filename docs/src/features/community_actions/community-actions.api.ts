import { apiRequest } from '../../shared/api/http-client';

export interface CommunityAction {
  id: string;
  community_id: string;
  title: string;
  points: number;
  created_at: string;
}

export interface CommunityActionCreatePayload {
  community_id: string;
  title: string;
  points: number;
}

export interface CommunityActionUpdatePayload {
  title?: string;
  points?: number;
}

export async function fetchCommunityActions(
  communityId: string,
  token: string,
): Promise<CommunityAction[]> {
  const params = new URLSearchParams({ community_id: communityId });
  return apiRequest<CommunityAction[]>(`/community-actions?${params.toString()}`, {
    method: 'GET',
    token,
  });
}

export async function createCommunityAction(
  payload: CommunityActionCreatePayload,
  token: string,
): Promise<CommunityAction> {
  return apiRequest<CommunityAction>('/community-actions', {
    method: 'POST',
    token,
    body: JSON.stringify(payload),
  });
}

export async function updateCommunityAction(
  actionId: string,
  payload: CommunityActionUpdatePayload,
  token: string,
): Promise<CommunityAction> {
  return apiRequest<CommunityAction>(`/community-actions/${actionId}`, {
    method: 'PATCH',
    token,
    body: JSON.stringify(payload),
  });
}

export async function deleteCommunityAction(
  actionId: string,
  token: string,
): Promise<void> {
  return apiRequest<void>(`/community-actions/${actionId}`, {
    method: 'DELETE',
    token,
  });
}