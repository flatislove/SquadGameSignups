import { apiRequest } from '../../shared/api/http-client';

export interface Venue {
  id: number;
  community_id: number;
  name: string;
  address: string | null;
}

export interface VenueCreateInput {
  name: string;
  address?: string | null;
}

export interface VenueUpdateInput {
  name: string;
  address?: string | null;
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
  venueId: number,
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
  venueId: number,
  token: string,
): Promise<void> {
  return apiRequest<void>(`/communities/${communityId}/venues/${venueId}`, {
    method: 'DELETE',
    token,
  });
}