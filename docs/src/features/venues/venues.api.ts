import { ensureSessionToken } from '../auth/session-store';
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

function venuesCollectionPath(communityId: string): string {
  return `/communities/${encodeURIComponent(communityId.trim())}/venues`;
}

function venueItemPath(communityId: string, venueId: string): string {
  return `${venuesCollectionPath(communityId)}/${encodeURIComponent(venueId.trim())}`;
}

async function resolveToken(explicitToken?: string): Promise<string | null> {
  return ensureSessionToken(explicitToken);
}

export async function fetchVenues(
  communityId: string,
  token?: string,
): Promise<Venue[]> {
  return apiRequest<Venue[]>(venuesCollectionPath(communityId), {
    method: 'GET',
    token: await resolveToken(token),
  });
}

export async function createVenue(
  communityId: string,
  payload: VenueCreateInput,
  token?: string,
): Promise<Venue> {
  return apiRequest<Venue>(venuesCollectionPath(communityId), {
    method: 'POST',
    body: payload,
    token: await resolveToken(token),
  });
}

export async function updateVenue(
  communityId: string,
  venueId: string,
  payload: VenueUpdateInput,
  token?: string,
): Promise<Venue> {
  return apiRequest<Venue>(venueItemPath(communityId, venueId), {
    method: 'PATCH',
    body: payload,
    token: await resolveToken(token),
  });
}

export async function deleteVenue(
  communityId: string,
  venueId: string,
  token?: string,
): Promise<void> {
  return apiRequest<void>(venueItemPath(communityId, venueId), {
    method: 'DELETE',
    token: await resolveToken(token),
  });
}
