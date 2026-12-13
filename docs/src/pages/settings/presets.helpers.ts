import {
  fetchDefaultCommunityPreset,
  upsertDefaultCommunityPreset,
  type CommunityPreset,
  type UpsertCommunityPresetRequest,
} from "../../features/presets/presets.api";
import type { Venue } from "../../features/venues/venues.api";
import { apiRequest, createIdempotencyKey } from "../../shared/api/http-client";

export interface PresetFormState {
  name: string;
  default_venue_id: string;
  game_day_weekday?: number | null;
  default_start_time: string;
  default_end_time: string;
  default_entry_fee: string;
  default_player_limit: string;
  organizer_name: string;
  payment_details: string;
  use_scoreboard?: boolean;
  is_default: boolean;
}

export interface PreservedPresetMeta {
  game_day_weekday: number | null;
  use_scoreboard: boolean;
  extraSettings: Record<string, unknown>;
}

type VenueWithAliases = Venue & {
  venue_id?: string | null;
  uuid?: string | null;
};

type PresetWithExtras = CommunityPreset & {
  game_day_weekday?: number | null;
  use_scoreboard?: boolean;
  settings?: Record<string, unknown> | null;
};

export const INITIAL_FORM: PresetFormState = {
  name: "Основной пресет",
  default_venue_id: "",
  game_day_weekday: null,
  default_start_time: "19:00",
  default_end_time: "22:00",
  default_entry_fee: "0",
  default_player_limit: "18",
  organizer_name: "",
  payment_details: "",
  use_scoreboard: false,
  is_default: true,
};

export const INITIAL_META: PreservedPresetMeta = {
  game_day_weekday: null,
  use_scoreboard: false,
  extraSettings: {},
};

function getHttpStatus(err: unknown): number | undefined {
  if (!err || typeof err !== "object" || !("status" in err)) {
    return undefined;
  }
  const rawStatus = (err as { status?: unknown }).status;
  return typeof rawStatus === "number" ? rawStatus : undefined;
}

export function normalizeTimeInput(val: unknown, fallback: string): string {
  if (typeof val !== "string" || !val.trim()) return fallback;
  return val.trim().slice(0, 5);
}

export function parseTimeToMinutes(hhmm: string): number {
  const [hoursStr, minutesStr] = hhmm.split(":");
  const hours = Number(hoursStr);
  const minutes = Number(minutesStr ?? "0");
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return -1;
  return hours * 60 + minutes;
}

export function parseEntryFee(rawValue: string): number {
  const normalized = rawValue.trim().replace(",", ".");
  if (!normalized) return 0;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100) / 100;
}

export function buildVenuesLookup(allVenues: Venue[]): Map<string, Venue> {
  const map = new Map<string, Venue>();
  for (const v of allVenues) {
    if (v.id) {
      map.set(v.id, v);
      map.set(v.id.toLowerCase(), v);
    }
    const extra = v as VenueWithAliases;
    if (extra.venue_id) {
      map.set(extra.venue_id, v);
      map.set(extra.venue_id.toLowerCase(), v);
    }
    if (extra.uuid) {
      map.set(extra.uuid, v);
      map.set(extra.uuid.toLowerCase(), v);
    }
  }
  return map;
}

export function resolveVenueName(
  venueId: string | null | undefined,
  venuesById: Map<string, Venue>,
  allVenues: Venue[],
): string {
  if (!venueId) return "Не выбрана";
  const normalizedId = venueId.trim().toLowerCase();
  const direct = venuesById.get(venueId) ?? venuesById.get(normalizedId);
  if (direct?.name) return direct.name;

  const fallback = allVenues.find((v) => {
    const candidate = v as VenueWithAliases;
    return (
      String(v.id ?? "").toLowerCase() === normalizedId ||
      String(candidate.venue_id ?? "").toLowerCase() === normalizedId ||
      String(candidate.uuid ?? "").toLowerCase() === normalizedId
    );
  });

  return fallback?.name ?? "Не выбрана";
}

export function extractPresetFormAndMeta(
  preset: CommunityPreset,
): { form: PresetFormState; meta: PreservedPresetMeta } {
  const rec = preset as PresetWithExtras;
  const rawSettings =
    rec.settings && typeof rec.settings === "object" && !Array.isArray(rec.settings)
      ? rec.settings
      : {};

  const {
    use_scoreboard: _ignoredUseScoreboard,
    game_day_weekday: _ignoredWeekday,
    ...restSettings
  } = rawSettings;

  const weekdayRaw = rec.game_day_weekday ?? rawSettings.game_day_weekday ?? null;
  const parsedWeekday =
    typeof weekdayRaw === "number" &&
    Number.isInteger(weekdayRaw) &&
    weekdayRaw >= 0 &&
    weekdayRaw <= 6
      ? weekdayRaw
      : null;

  const useScoreboard = Boolean(
    rec.use_scoreboard ?? rawSettings.use_scoreboard ?? false,
  );

  const limitNum = Number(preset.default_player_limit);
  const validLimit =
    Number.isFinite(limitNum) && limitNum >= 1 && limitNum <= 100
      ? Math.trunc(limitNum)
      : 18;

  return {
    form: {
      name: String(preset.name || "Основной пресет").trim() || "Основной пресет",
      default_venue_id: preset.default_venue_id
        ? String(preset.default_venue_id)
        : "",
      game_day_weekday: parsedWeekday,
      default_start_time: normalizeTimeInput(preset.default_start_time, "19:00"),
      default_end_time: normalizeTimeInput(preset.default_end_time, "22:00"),
      default_entry_fee:
        preset.default_entry_fee !== undefined && preset.default_entry_fee !== null
          ? String(preset.default_entry_fee)
          : "0",
      default_player_limit: String(validLimit),
      organizer_name: String(preset.organizer_name || ""),
      payment_details: String(preset.payment_details || ""),
      use_scoreboard: useScoreboard,
      is_default: Boolean(preset.is_default),
    },
    meta: {
      game_day_weekday: parsedWeekday,
      use_scoreboard: useScoreboard,
      extraSettings: restSettings,
    },
  };
}

export function buildPresetPayload(
  form: PresetFormState,
  meta: PreservedPresetMeta,
): UpsertCommunityPresetRequest {
  const parsedLimit = Number(form.default_player_limit);
  const safeLimit =
    Number.isFinite(parsedLimit) && parsedLimit >= 1 && parsedLimit <= 100
      ? Math.trunc(parsedLimit)
      : 18;

  const effectiveWeekday =
    form.game_day_weekday !== undefined
      ? form.game_day_weekday
      : meta.game_day_weekday;
  const effectiveUseScoreboard =
    form.use_scoreboard !== undefined
      ? Boolean(form.use_scoreboard)
      : meta.use_scoreboard;

  const mergedSettings: Record<string, unknown> = {
    ...meta.extraSettings,
    use_scoreboard: effectiveUseScoreboard,
  };

  return {
    name: form.name.trim() || "Основной пресет",
    default_venue_id: form.default_venue_id.trim() || null,
    default_start_time: normalizeTimeInput(form.default_start_time, "19:00"),
    default_end_time: normalizeTimeInput(form.default_end_time, "22:00"),
    default_entry_fee: parseEntryFee(form.default_entry_fee),
    default_player_limit: safeLimit,
    organizer_name: form.organizer_name.trim(),
    payment_details: form.payment_details.trim(),
    game_day_weekday: effectiveWeekday,
    is_default: Boolean(form.is_default),
    settings: mergedSettings,
  } as UpsertCommunityPresetRequest;
}

export async function fetchCommunityPresetsList(
  communityId: string,
  token: string,
): Promise<CommunityPreset[]> {
  try {
    const items = await apiRequest<
      CommunityPreset[] | { items?: CommunityPreset[] }
    >(`/communities/${encodeURIComponent(communityId.trim())}/presets`, {
      method: "GET",
      token,
    });
    if (Array.isArray(items)) return items;
    if (items && Array.isArray(items.items)) return items.items;
  } catch (err: unknown) {
    const status = getHttpStatus(err);
    if (status !== 404 && status !== 405) {
      throw err;
    }
  }

  const singleDefault = await fetchDefaultCommunityPreset(communityId, token);
  return singleDefault ? [singleDefault] : [];
}

export async function saveCommunityPresetItem(
  communityId: string,
  presetId: string | null,
  payload: UpsertCommunityPresetRequest,
  token: string,
): Promise<CommunityPreset> {
  const encodedCommunityId = encodeURIComponent(communityId.trim());

  if (presetId) {
    try {
      return await apiRequest<CommunityPreset>(
        `/communities/${encodedCommunityId}/presets/${encodeURIComponent(presetId)}`,
        {
          method: "PATCH",
          body: payload,
          token,
          idempotencyKey: createIdempotencyKey(),
        },
      );
    } catch (err: unknown) {
      const status = getHttpStatus(err);
      if (status !== 404 && status !== 405) {
        throw err;
      }
    }
  } else {
    try {
      return await apiRequest<CommunityPreset>(
        `/communities/${encodedCommunityId}/presets`,
        {
          method: "POST",
          body: payload,
          token,
          idempotencyKey: createIdempotencyKey(),
        },
      );
    } catch (err: unknown) {
      const status = getHttpStatus(err);
      if (status !== 404 && status !== 405) {
        throw err;
      }
    }
  }

  return upsertDefaultCommunityPreset(communityId, payload, token);
}

export async function deleteCommunityPresetItem(
  communityId: string,
  presetId: string,
  token: string,
): Promise<void> {
  await apiRequest<void>(
    `/communities/${encodeURIComponent(communityId.trim())}/presets/${encodeURIComponent(presetId)}`,
    {
      method: "DELETE",
      token,
    },
  );
}
