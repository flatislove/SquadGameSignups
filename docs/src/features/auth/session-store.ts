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

export function getSelectedCommunityId(): number | null {
  const raw = sessionStorage.getItem(COMMUNITY_ID_KEY);
  if (!raw) {
    return null;
  }
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function setSelectedCommunityId(communityId: number): void {
  sessionStorage.setItem(COMMUNITY_ID_KEY, String(communityId));
}