import { apiRequest, type ApiRequestOptions } from '../../shared/api/http-client';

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

type CommunityActionsListResponse =
  | CommunityAction[]
  | { items?: CommunityAction[]; actions?: CommunityAction[] };

function normalizeActionsList(raw: CommunityActionsListResponse | undefined): CommunityAction[] {
  if (Array.isArray(raw)) {
    return raw;
  }
  if (raw && typeof raw === 'object') {
    if (Array.isArray(raw.items)) return raw.items;
    if (Array.isArray(raw.actions)) return raw.actions;
  }
  return [];
}

export async function fetchCommunityActions(
  communityId: string,
  token: string,
  options?: Pick<ApiRequestOptions, 'apiBaseUrl' | 'initData' | 'signal'>,
): Promise<CommunityAction[]> {
  const params = new URLSearchParams({ community_id: communityId });
  const raw = await apiRequest<CommunityActionsListResponse>(
    `/community-actions?${params.toString()}`,
    {
      ...options,
      method: 'GET',
      token: token?.trim() || undefined,
    },
  );
  return normalizeActionsList(raw);
}

export async function createCommunityAction(
  payload: CommunityActionCreatePayload,
  token: string,
  options?: Pick<ApiRequestOptions, 'apiBaseUrl' | 'initData' | 'signal'>,
): Promise<CommunityAction> {
  return apiRequest<CommunityAction>('/community-actions', {
    ...options,
    method: 'POST',
    token: token?.trim() || undefined,
    body: payload,
  });
}

export async function updateCommunityAction(
  actionId: string,
  payload: CommunityActionUpdatePayload,
  token: string,
  options?: Pick<ApiRequestOptions, 'apiBaseUrl' | 'initData' | 'signal'>,
): Promise<CommunityAction> {
  return apiRequest<CommunityAction>(`/community-actions/${actionId}`, {
    ...options,
    method: 'PATCH',
    token: token?.trim() || undefined,
    body: payload,
  });
}

export async function deleteCommunityAction(
  actionId: string,
  token: string,
  options?: Pick<ApiRequestOptions, 'apiBaseUrl' | 'initData' | 'signal'>,
): Promise<void> {
  return apiRequest<void>(`/community-actions/${actionId}`, {
    ...options,
    method: 'DELETE',
    token: token?.trim() || undefined,
  });
}
