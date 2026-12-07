const TOKEN_KEY = 'squad_session_token';
const COMMUNITY_ID_KEY = 'squad_active_community_id';

let memoryToken: string | null = null;

export function getSessionToken(): string | null {
  if (memoryToken) {
    return memoryToken;
  }
  const saved = sessionStorage.getItem(TOKEN_KEY);
  memoryToken = saved;
  return saved;
}

export function setSessionToken(token: string | null): void {
  memoryToken = token;
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_KEY);
  }
}

export function getSelectedCommunityId(): string | null {
  const raw = sessionStorage.getItem(COMMUNITY_ID_KEY);
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function setSelectedCommunityId(communityId: string | null): void {
  if (communityId && communityId.trim().length > 0) {
    sessionStorage.setItem(COMMUNITY_ID_KEY, communityId.trim());
  } else {
    sessionStorage.removeItem(COMMUNITY_ID_KEY);
  }
}