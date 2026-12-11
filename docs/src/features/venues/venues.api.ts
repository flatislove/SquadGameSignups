import { apiRequest } from '../../shared/api/http-client';

export interface Venue {
  id: string;
  community_id: string;
  name: string;
  map_link: string | null;
  is_active?: boolean;
  created_at?: string;
}

export interface VenueCreateInput {
  name: string;
  map_link?: string | null;
}

export interface VenueUpdateInput {
  name?: string;
  map_link?: string | null;
}

export function fetchVenues(communityId: string, token: string): Promise<Venue[]> {
  return apiRequest<Venue[]>(`/communities/${communityId}/venues`, {
    method: 'GET',
    token,
  });
}

export function createVenue(
  communityId: string,
  payload: VenueCreateInput,
  token: string,
): Promise<Venue> {
  return apiRequest<Venue>(`/communities/${communityId}/venues`, {
    method: 'POST',
    body: payload,
    token,
  });
}

export function updateVenue(
  communityId: string,
  venueId: string,
  payload: VenueUpdateInput,
  token: string,
): Promise<Venue> {
  return apiRequest<Venue>(`/communities/${communityId}/venues/${venueId}`, {
    method: 'PATCH',
    body: payload,
    token,
  });
}

export function deleteVenue(
  communityId: string,
  venueId: string,
  token: string,
): Promise<void> {
  return apiRequest<void>(`/communities/${communityId}/venues/${venueId}`, {
    method: 'DELETE',
    token,
  });
}
