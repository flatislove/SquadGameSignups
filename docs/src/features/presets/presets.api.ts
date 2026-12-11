import { apiRequest, createIdempotencyKey } from '../../shared/api/http-client';

export interface CommunityPreset {
  id: string;
  community_id: string;
  name: string;
  default_player_limit: number;
  default_entry_fee: number | string;
  default_start_time: string;
  default_end_time: string;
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
  game_day_weekday: number | null;
  organizer_name: string;
  payment_details: string;
  use_scoreboard: boolean;
  settings: Record<string, unknown>;
  is_default: boolean;
}

function defaultPresetPath(communityId: string): string {
  return `/communities/${encodeURIComponent(communityId.trim())}/presets/default`;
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
    if (
      err &&
      typeof err === 'object' &&
      'status' in err &&
      (err as { status?: number }).status === 404
    ) {
      return null;
    }
    throw err;
  });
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
