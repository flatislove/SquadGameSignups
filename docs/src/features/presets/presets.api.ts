import { apiRequest, createIdempotencyKey } from '../../shared/api/http-client';

export interface PresetPolicySettings {
  wildcard_slots?: number;
  member_priority_window_hours?: number;
  signup_deadline_hours?: number;
  payment_deadline_hours?: number;
  late_payment_grace_minutes?: number;
  promo_response_timeout_minutes?: number;
  [key: string]: unknown;
}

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
  settings?: PresetPolicySettings | Record<string, unknown> | null;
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
  settings: PresetPolicySettings;
  is_default: boolean;
}

type PresetsListResponse =
  | CommunityPreset[]
  | { items?: CommunityPreset[]; presets?: CommunityPreset[] };

const DEFAULT_PRESET_SETTINGS: Required<
  Pick<
    PresetPolicySettings,
    | 'wildcard_slots'
    | 'member_priority_window_hours'
    | 'signup_deadline_hours'
    | 'payment_deadline_hours'
    | 'late_payment_grace_minutes'
    | 'promo_response_timeout_minutes'
  >
> = {
  wildcard_slots: 0,
  member_priority_window_hours: 0,
  signup_deadline_hours: 0,
  payment_deadline_hours: 12,
  late_payment_grace_minutes: 60,
  promo_response_timeout_minutes: 30,
};

export function normalizePresetSettings(
  raw?: PresetPolicySettings | Record<string, unknown> | null,
): PresetPolicySettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PRESET_SETTINGS };
  }
  return {
    ...DEFAULT_PRESET_SETTINGS,
    ...raw,
  };
}

export function resolvePresetWildcardSlots(
  preset?: Pick<CommunityPreset, 'default_player_limit' | 'settings'> | null,
): number {
  if (!preset) return 0;
  const raw = preset.settings?.wildcard_slots;
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  const limit = Number(preset.default_player_limit);
  if (Number.isFinite(limit) && limit > 0) {
    return Math.min(Math.floor(parsed), Math.max(0, Math.floor(limit) - 1));
  }
  return Math.floor(parsed);
}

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
  if (!err || typeof err !== 'object' || !('status' in err)) {
    return undefined;
  }
  const rawStatus = (err as { status?: unknown }).status;
  return typeof rawStatus === 'number' ? rawStatus : undefined;
}

function serializePresetPayload(
  payload: UpsertCommunityPresetRequest,
): UpsertCommunityPresetRequest {
  return {
    ...payload,
    settings: normalizePresetSettings(payload.settings),
  };
}

export function fetchDefaultCommunityPreset(
  communityId: string,
  token: string,
): Promise<CommunityPreset | null> {
  return apiRequest<CommunityPreset>(defaultPresetPath(communityId), {
    method: 'GET',
    token,
  }).catch((err: unknown) => {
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
  return apiRequest<CommunityPreset>(defaultPresetPath(communityId), {
    method: 'PUT',
    body: serializePresetPayload(payload),
    token,
    idempotencyKey: createIdempotencyKey(),
  });
}

export async function createCommunityPreset(
  communityId: string,
  payload: UpsertCommunityPresetRequest,
  token: string,
): Promise<CommunityPreset> {
  const body = serializePresetPayload(payload);
  try {
    return await apiRequest<CommunityPreset>(presetsCollectionPath(communityId), {
      method: 'POST',
      body,
      token,
      idempotencyKey: createIdempotencyKey(),
    });
  } catch (err: unknown) {
    const status = getHttpStatus(err);
    if (status === 404 || status === 405) {
      return upsertDefaultCommunityPreset(communityId, body, token);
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
  const body = serializePresetPayload(payload);
  try {
    return await apiRequest<CommunityPreset>(
      presetItemPath(communityId, presetId),
      {
        method: 'PATCH',
        body,
        token,
        idempotencyKey: createIdempotencyKey(),
      },
    );
  } catch (err: unknown) {
    const status = getHttpStatus(err);
    if (status === 404 || status === 405) {
      return upsertDefaultCommunityPreset(communityId, body, token);
    }
    throw err;
  }
}

export function deleteCommunityPreset(
  communityId: string,
  presetId: string,
  token: string,
): Promise<void> {
  return apiRequest<void>(presetItemPath(communityId, presetId), {
    method: 'DELETE',
    token,
    idempotencyKey: createIdempotencyKey(),
  });
}
