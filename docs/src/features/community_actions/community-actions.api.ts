import { getSessionToken } from '../auth/session-store';
import {
  apiRequest,
  createIdempotencyKey,
  type ApiRequestOptions,
} from '../../shared/api/http-client';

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

function resolveAuthToken(token?: string | null): string | null {
  return token?.trim() || getSessionToken();
}

function normalizeActionsList(
  raw: CommunityActionsListResponse | undefined,
): CommunityAction[] {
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
  token?: string | null,
  options?: Pick<ApiRequestOptions, 'apiBaseUrl' | 'initData' | 'signal'>,
): Promise<CommunityAction[]> {
  const params = new URLSearchParams({ community_id: communityId.trim() });
  const raw = await apiRequest<CommunityActionsListResponse>(
    `/community-actions?${params.toString()}`,
    {
      ...options,
      method: 'GET',
      token: resolveAuthToken(token),
    },
  );
  return normalizeActionsList(raw);
}

export async function createCommunityAction(
  payload: CommunityActionCreatePayload,
  token?: string | null,
  options?: Pick<ApiRequestOptions, 'apiBaseUrl' | 'initData' | 'signal'>,
): Promise<CommunityAction> {
  return apiRequest<CommunityAction>('/community-actions', {
    ...options,
    method: 'POST',
    token: resolveAuthToken(token),
    idempotencyKey: createIdempotencyKey(),
    body: {
      ...payload,
      community_id: payload.community_id.trim(),
    },
  });
}

export async function updateCommunityAction(
  actionId: string,
  payload: CommunityActionUpdatePayload,
  token?: string | null,
  options?: Pick<ApiRequestOptions, 'apiBaseUrl' | 'initData' | 'signal'>,
): Promise<CommunityAction> {
  const encodedId = encodeURIComponent(actionId.trim());
  return apiRequest<CommunityAction>(`/community-actions/${encodedId}`, {
    ...options,
    method: 'PATCH',
    token: resolveAuthToken(token),
    idempotencyKey: createIdempotencyKey(),
    body: payload,
  });
}

export async function deleteCommunityAction(
  actionId: string,
  token?: string | null,
  options?: Pick<ApiRequestOptions, 'apiBaseUrl' | 'initData' | 'signal'>,
): Promise<void> {
  const encodedId = encodeURIComponent(actionId.trim());
  return apiRequest<void>(`/community-actions/${encodedId}`, {
    ...options,
    method: 'DELETE',
    token: resolveAuthToken(token),
    idempotencyKey: createIdempotencyKey(),
  });
}
