const TOKEN_KEY = 'squad_session_token';
const COMMUNITY_ID_KEY = 'squad_active_community_id';

let memoryToken: string | null = null;
let memoryCommunityId: string | null = null;

function readStorage(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value) {
      window.sessionStorage.setItem(key, value);
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Fallback to in-memory cache when sessionStorage is unavailable
  }
}

export function getSessionToken(): string | null {
  if (memoryToken) {
    return memoryToken;
  }
  const saved = readStorage(TOKEN_KEY);
  if (saved && saved.trim().length > 0) {
    memoryToken = saved.trim();
    return memoryToken;
  }
  return null;
}

export function setSessionToken(token: string | null): void {
  const normalized = token && token.trim().length > 0 ? token.trim() : null;
  memoryToken = normalized;
  writeStorage(TOKEN_KEY, normalized);
}

export function getSelectedCommunityId(): string | null {
  const saved = readStorage(COMMUNITY_ID_KEY);
  if (saved && saved.trim().length > 0) {
    memoryCommunityId = saved.trim();
    return memoryCommunityId;
  }
  return memoryCommunityId;
}

export function setSelectedCommunityId(communityId: string | null): void {
  const normalized =
    communityId && communityId.trim().length > 0 ? communityId.trim() : null;
  memoryCommunityId = normalized;
  writeStorage(COMMUNITY_ID_KEY, normalized);
}