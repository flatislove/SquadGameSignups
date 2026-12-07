import { apiRequest } from '../../shared/api/http-client';

export interface Venue {
  id: string;
  community_id: number;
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
  name: string;
  map_link?: string | null;
}

export function fetchVenues(communityId: number, token: string): Promise<Venue[]> {
  return apiRequest<Venue[]>(`/communities/${communityId}/venues`, {
    method: 'GET',
    token,
  });
}

export function createVenue(
  communityId: number,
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
  communityId: number,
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
  communityId: number,
  venueId: string,
  token: string,
): Promise<void> {
  return apiRequest<void>(`/communities/${communityId}/venues/${venueId}`, {
    method: 'DELETE',
    token,
  });
}