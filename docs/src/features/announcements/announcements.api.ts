import { apiRequest } from '../../shared/api/http-client';

export type AnnouncementPublishMode = 'immediate' | 'scheduled';

export interface AnnouncementCreateRequest {
  community_id: string;
  title: string;
  body: string;
  venue_id?: string | null;
  game_date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  slots_count?: number;
  price?: number | string | null;
  organizer?: string | null;
  payment_details?: string | null;
  publish_mode?: AnnouncementPublishMode;
  publish_at?: string | null;
  target_chat_ids?: number[];
}

export interface AnnouncementResponse {
  id: string;
  community_id: string;
  author_user_id: string;
  title: string;
  body: string;
  venue_id?: string | null;
  game_date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  slots_count?: number;
  price?: number | string | null;
  organizer?: string | null;
  payment_details?: string | null;
  publish_mode?: AnnouncementPublishMode;
  publish_at?: string | null;
  target_chat_ids?: number[];
  created_at: string;
}

export function fetchCommunityAnnouncements(
  communityId: string,
  token: string,
): Promise<AnnouncementResponse[]> {
  return apiRequest<AnnouncementResponse[]>(
    `/announcements/community/${communityId}`,
    {
      method: 'GET',
      token,
    },
  );
}

export function createAnnouncement(
  payload: AnnouncementCreateRequest,
  token: string,
): Promise<AnnouncementResponse> {
  return apiRequest<AnnouncementResponse>('/announcements', {
    method: 'POST',
    body: payload,
    token,
  });
}