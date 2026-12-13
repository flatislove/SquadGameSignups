import { ensureSessionToken } from '../auth/session-store';
import { apiRequest, createIdempotencyKey } from '../../shared/api/http-client';
import { buildApiUrl } from '../../app/providers';

export type AnnouncementPublishMode = 'immediate' | 'now' | 'scheduled';
export type AnnouncementStatus = 'draft' | 'scheduled' | 'published' | 'cancelled';

export interface PaymentReminderPayload {
  remind_at: string;
}

export interface AnnouncementCreateRequest {
  community_id: string;
  description?: string | null;
  title?: string | null;
  body?: string | null;
  game_id?: string | null;
  preset_id?: string | null;
  venue_id?: string | null;
  game_date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  slots_count?: number;
  price?: number | string | null;
  organizer?: string | null;
  payment_details?: string | null;
  payment_reminders?: PaymentReminderPayload[];
  publish_mode?: AnnouncementPublishMode;
  publish_at?: string | null;
  target_chat_id?: number | null;
  target_chat_ids?: number[];
}

export interface AnnouncementUpdateRequest {
  description?: string | null;
  title?: string | null;
  body?: string | null;
  venue_id?: string | null;
  game_date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  slots_count?: number;
  price?: number | string | null;
  organizer?: string | null;
  payment_details?: string | null;
  payment_reminders?: PaymentReminderPayload[];
  target_chat_id?: number | null;
  target_chat_ids?: number[];
  publish_mode?: AnnouncementPublishMode;
  publish_at?: string | null;
  status?: AnnouncementStatus;
}

export interface AnnouncementResponse {
  id: string;
  community_id: string;
  game_id?: string | null;
  target_chat_id?: number | null;
  author_user_id?: string | null;
  created_by_user_id?: string | null;
  description?: string | null;
  title?: string | null;
  body?: string | null;
  venue_id?: string | null;
  game_date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  slots_count?: number;
  price?: number | string | null;
  organizer?: string | null;
  payment_details?: string | null;
  payment_reminders?: PaymentReminderPayload[] | null;
  status?: AnnouncementStatus | string | null;
  publish_mode?: AnnouncementPublishMode | string;
  publish_at?: string | null;
  published_messages?: Record<string, unknown> | unknown[] | null;
  target_chat_ids?: number[];
  created_at: string;
  updated_at?: string | null;
}

function resolveAnnouncementsUrl(path: string, apiBaseUrl?: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const base = (apiBaseUrl ?? '').trim().replace(/\/+$/, '');
  const hasApiInBase = /\/api$/i.test(base);
  const hasApiInPath = /^\/api(\/|$)/i.test(cleanPath);
  const normalizedPath = hasApiInBase || hasApiInPath ? cleanPath : `/api${cleanPath}`;
  return buildApiUrl(apiBaseUrl, normalizedPath);
}

async function resolveAuthToken(explicitToken?: string | null): Promise<string | null> {
  return ensureSessionToken(explicitToken);
}

function normalizeAnnouncementsList(raw: unknown): AnnouncementResponse[] {
  if (Array.isArray(raw)) {
    return raw as AnnouncementResponse[];
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.items)) {
      return obj.items as AnnouncementResponse[];
    }
    if (Array.isArray(obj.announcements)) {
      return obj.announcements as AnnouncementResponse[];
    }
    if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
      const nested = obj.data as Record<string, unknown>;
      if (Array.isArray(nested.items)) {
        return nested.items as AnnouncementResponse[];
      }
      if (Array.isArray(nested.announcements)) {
        return nested.announcements as AnnouncementResponse[];
      }
    }
    if (Array.isArray(obj.data)) {
      return obj.data as AnnouncementResponse[];
    }
  }
  return [];
}

function normalizeRequiredId(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`Не указан идентификатор: ${label}`);
  }
  return trimmed;
}

export async function fetchCommunityAnnouncements(
  communityId: string,
  token?: string | null,
  apiBaseUrl?: string,
): Promise<AnnouncementResponse[]> {
  const cleanCommunityId = normalizeRequiredId(communityId, 'communityId');
  const encodedId = encodeURIComponent(cleanCommunityId);
  const url = resolveAnnouncementsUrl(`/announcements/community/${encodedId}`, apiBaseUrl);
  const raw = await apiRequest<unknown>(url, {
    method: 'GET',
    token: await resolveAuthToken(token),
  });
  return normalizeAnnouncementsList(raw);
}

export async function createAnnouncement(
  payload: AnnouncementCreateRequest,
  token?: string | null,
  apiBaseUrl?: string,
): Promise<AnnouncementResponse> {
  const cleanCommunityId = normalizeRequiredId(payload.community_id, 'community_id');
  const url = resolveAnnouncementsUrl('/announcements', apiBaseUrl);
  return apiRequest<AnnouncementResponse>(url, {
    method: 'POST',
    body: {
      ...payload,
      community_id: cleanCommunityId,
    },
    token: await resolveAuthToken(token),
    idempotencyKey: createIdempotencyKey(),
  });
}

export async function updateAnnouncement(
  announcementId: string,
  payload: AnnouncementUpdateRequest,
  token?: string | null,
  apiBaseUrl?: string,
): Promise<AnnouncementResponse> {
  const cleanAnnouncementId = normalizeRequiredId(announcementId, 'announcementId');
  const encodedId = encodeURIComponent(cleanAnnouncementId);
  const url = resolveAnnouncementsUrl(`/announcements/${encodedId}`, apiBaseUrl);
  return apiRequest<AnnouncementResponse>(url, {
    method: 'PATCH',
    body: payload,
    token: await resolveAuthToken(token),
    idempotencyKey: createIdempotencyKey(),
  });
}

export async function deleteAnnouncement(
  announcementId: string,
  token?: string | null,
  apiBaseUrl?: string,
): Promise<void> {
  const cleanAnnouncementId = normalizeRequiredId(announcementId, 'announcementId');
  const encodedId = encodeURIComponent(cleanAnnouncementId);
  const url = resolveAnnouncementsUrl(`/announcements/${encodedId}`, apiBaseUrl);
  return apiRequest<void>(url, {
    method: 'DELETE',
    token: await resolveAuthToken(token),
    idempotencyKey: createIdempotencyKey(),
  });
}
