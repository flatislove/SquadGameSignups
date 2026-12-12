import { apiRequest, createIdempotencyKey } from '../../shared/api/http-client';

export interface CommunityPreset {
  id: string;
  community_id: string;
  name: string;
  default_player_limit: number;
  default_entry_fee: number | string;
  default_start_time: string;
  default_end_time: string;
  default_venue_id?: string | null;
  game_day_weekday?: number | null;
  organizer_name?: string | null;
  payment_details?: string | null;
  use_scoreboard?: boolean;
  settings?: Record<string, unknown> | null;
  is_default?: boolean;
}

export interface UpsertCommunityPresetRequest {
  id?: string | null;
  community_id: string;
  name: string;
  default_player_limit: number;
  default_entry_fee: number;
  default_start_time: string;
  default_end_time: string;
  default_venue_id?: string | null;
  game_day_weekday: number | null;
  organizer_name: string;
  payment_details: string;
  use_scoreboard: boolean;
  settings: Record<string, unknown>;
  is_default: boolean;
}

type PresetsListResponse =
  | CommunityPreset[]
  | { items?: CommunityPreset[]; presets?: CommunityPreset[] };

function presetsCollectionPath(communityId: string): string {
  return `/communities/${encodeURIComponent(communityId.trim())}/presets`;
}

function presetItemPath(communityId: string, presetId: string): string {
  return `${presetsCollectionPath(communityId)}/${encodeURIComponent(presetId.trim())}`;
}

function defaultPresetPath(communityId: string): string {
  return `${presetsCollectionPath(communityId)}/default`;
}

function getHttpStatus(err: unknown): number | undefined {
  if (err && typeof err === 'object' && 'status' in err) {
    return (err as { status?: number }).status;
  }
  return undefined;
}

export function fetchDefaultCommunityPreset(
  communityId: string,
  token: string,
): Promise<CommunityPreset | null> {
  return apiRequest<CommunityPreset>(
    defaultPresetPath(communityId),
    {
      method: 'GET',
      token,
    },
  ).catch((err: unknown) => {
    if (getHttpStatus(err) === 404) {
      return null;
    }
    throw err;
  });
}

export async function fetchCommunityPresets(
  communityId: string,
  token: string,
): Promise<CommunityPreset[]> {
  try {
    const response = await apiRequest<PresetsListResponse>(
      presetsCollectionPath(communityId),
      {
        method: 'GET',
        token,
      },
    );
    if (Array.isArray(response)) {
      return response;
    }
    if (response && Array.isArray(response.items)) {
      return response.items;
    }
    if (response && Array.isArray(response.presets)) {
      return response.presets;
    }
    return [];
  } catch (err: unknown) {
    const status = getHttpStatus(err);
    if (status === 404 || status === 405) {
      const singleDefault = await fetchDefaultCommunityPreset(communityId, token);
      return singleDefault ? [singleDefault] : [];
    }
    throw err;
  }
}

export function upsertDefaultCommunityPreset(
  communityId: string,
  payload: UpsertCommunityPresetRequest,
  token: string,
): Promise<CommunityPreset> {
  return apiRequest<CommunityPreset>(
    defaultPresetPath(communityId),
    {
      method: 'PUT',
      body: payload,
      token,
      idempotencyKey: createIdempotencyKey(),
    },
  );
}

export async function createCommunityPreset(
  communityId: string,
  payload: UpsertCommunityPresetRequest,
  token: string,
): Promise<CommunityPreset> {
  try {
    return await apiRequest<CommunityPreset>(
      presetsCollectionPath(communityId),
      {
        method: 'POST',
        body: payload,
        token,
        idempotencyKey: createIdempotencyKey(),
      },
    );
  } catch (err: unknown) {
    const status = getHttpStatus(err);
    if (status === 404 || status === 405) {
      return upsertDefaultCommunityPreset(communityId, payload, token);
    }
    throw err;
  }
}

export async function updateCommunityPreset(
  communityId: string,
  presetId: string,
  payload: UpsertCommunityPresetRequest,
  token: string,
): Promise<CommunityPreset> {
  try {
    return await apiRequest<CommunityPreset>(
      presetItemPath(communityId, presetId),
      {
        method: 'PATCH',
        body: payload,
        token,
        idempotencyKey: createIdempotencyKey(),
      },
    );
  } catch (err: unknown) {
    const status = getHttpStatus(err);
    if (status === 404 || status === 405) {
      return upsertDefaultCommunityPreset(communityId, payload, token);
    }
    throw err;
  }
}

export function deleteCommunityPreset(
  communityId: string,
  presetId: string,
  token: string,
): Promise<void> {
  return apiRequest<void>(
    presetItemPath(communityId, presetId),
    {
      method: 'DELETE',
      token,
      idempotencyKey: createIdempotencyKey(),
    },
  );
}
