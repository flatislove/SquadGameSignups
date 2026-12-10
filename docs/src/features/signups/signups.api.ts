import { getSelectedCommunityId, getSessionToken } from "../auth/session-store";

export type TelegramGroupRole = "creator" | "administrator" | "member";

export interface SignupGroupGame {
  id: string;
  title: string;
  community_name: string;
  venue_name: string;
  game_date: string;
  start_time: string;
  end_time: string;
  entry_fee: string | number;
  organizer_name: string;
  payment_details: string;
  player_limit: number;
  signups_count: number;
}

export interface SignupParticipant {
  id: string;
  player_id: string;
  tg_user_id: number;
  player_name: string;
  role?: TelegramGroupRole;
  is_paid: boolean;
  created_at: string;
}

export interface SignupGamePagePayload {
  game: SignupGroupGame;
  signups: SignupParticipant[];
  current_tg_user_id: number;
  current_player_role?: TelegramGroupRole | null;
}

export interface CommunityPlayerOption {
  id: string;
  name: string;
  username?: string | null;
}

export function isManagerRole(role?: TelegramGroupRole | null): boolean {
  return role === "creator" || role === "administrator";
}

export function isCurrentUserSignedUp(payload: SignupGamePagePayload): boolean {
  return payload.signups.some((entry) => entry.tg_user_id === payload.current_tg_user_id);
}

function resolveApiBaseUrl(apiBaseUrl?: string): string {
  return (apiBaseUrl ?? import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
}

function buildUrl(
  baseUrl: string,
  path: string,
  params?: Record<string, string | null | undefined>
): string {
  const query = new URLSearchParams();
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value && value.trim().length > 0) {
        query.set(key, value.trim());
      }
    }
  }
  const qs = query.toString();
  return qs ? `${baseUrl}${path}?${qs}` : `${baseUrl}${path}`;
}

function getAuthHeaders(explicitToken?: string, includeJson = true): HeadersInit {
  const token = (explicitToken && explicitToken.trim()) || getSessionToken();
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function getAvailableSignupGames(
  apiBaseUrl?: string,
  communityId?: string | null,
  token?: string
): Promise<SignupGroupGame[]> {
  const baseUrl = resolveApiBaseUrl(apiBaseUrl);
  const activeCommunityId = communityId !== undefined ? communityId : getSelectedCommunityId();
  const url = buildUrl(baseUrl, "/signups/games", {
    community_id: activeCommunityId,
  });

  const response = await fetch(url, {
    headers: getAuthHeaders(token, false),
  });
  if (!response.ok) {
    throw new Error("Не удалось загрузить игры группы, доступные для записи");
  }
  return response.json();
}

export async function getSignupGameDetails(
  gameId: string,
  apiBaseUrl?: string,
  token?: string
): Promise<SignupGamePagePayload> {
  const baseUrl = resolveApiBaseUrl(apiBaseUrl);
  const response = await fetch(`${baseUrl}/signups/${gameId}`, {
    headers: getAuthHeaders(token, false),
  });
  if (!response.ok) {
    throw new Error("Не удалось загрузить данные выбранной игры");
  }
  return response.json();
}

export async function getCommunityPlayers(
  communityId: string,
  apiBaseUrl?: string,
  token?: string
): Promise<CommunityPlayerOption[]> {
  const baseUrl = resolveApiBaseUrl(apiBaseUrl);
  const response = await fetch(`${baseUrl}/communities/${communityId}/players`, {
    headers: getAuthHeaders(token, false),
  });
  if (!response.ok) {
    throw new Error("Не удалось загрузить список игроков сообщества");
  }

  const json: unknown = await response.json();
  const rawItems = Array.isArray(json)
    ? json
    : Array.isArray((json as { items?: unknown })?.items)
      ? (json as { items: unknown[] }).items
      : Array.isArray((json as { players?: unknown })?.players)
        ? (json as { players: unknown[] }).players
        : [];

  return rawItems.map((raw, idx) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const fullName =
      typeof item.full_name === "string" && item.full_name.trim()
        ? item.full_name.trim()
        : typeof item.player_name === "string" && item.player_name.trim()
          ? item.player_name.trim()
          : typeof item.name === "string" && item.name.trim()
            ? item.name.trim()
            : `Игрок ${idx + 1}`;
    const rawUsername = item.username ?? item.telegram_username;
    const username =
      typeof rawUsername === "string" && rawUsername.trim() ? rawUsername.trim() : null;

    return {
      id: String(item.id ?? item.player_id ?? idx),
      name: fullName,
      username,
    };
  });
}

export async function postGameSignup(
  gameId: string,
  apiBaseUrl?: string,
  token?: string
): Promise<void> {
  const baseUrl = resolveApiBaseUrl(apiBaseUrl);
  const response = await fetch(`${baseUrl}/signups/${gameId}`, {
    method: "POST",
    headers: getAuthHeaders(token),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || "Ошибка при записи на игру");
  }
}

export async function deleteGameSignup(
  gameId: string,
  apiBaseUrl?: string,
  token?: string
): Promise<void> {
  const baseUrl = resolveApiBaseUrl(apiBaseUrl);
  const response = await fetch(`${baseUrl}/signups/${gameId}`, {
    method: "DELETE",
    headers: getAuthHeaders(token, false),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || "Ошибка при отмене записи");
  }
}

export async function postAdminAddSignupEntry(
  gameId: string,
  playerId: string,
  apiBaseUrl?: string,
  token?: string
): Promise<void> {
  const baseUrl = resolveApiBaseUrl(apiBaseUrl);
  const response = await fetch(`${baseUrl}/signups/${gameId}/entries`, {
    method: "POST",
    headers: getAuthHeaders(token),
    body: JSON.stringify({ player_id: playerId }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || "Не удалось добавить игрока на игру");
  }
}

export async function deleteAdminSignupEntry(
  gameId: string,
  signupId: string,
  apiBaseUrl?: string,
  token?: string
): Promise<void> {
  const baseUrl = resolveApiBaseUrl(apiBaseUrl);
  const response = await fetch(`${baseUrl}/signups/${gameId}/entries/${signupId}`, {
    method: "DELETE",
    headers: getAuthHeaders(token, false),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || "Не удалось удалить игрока из списка");
  }
}

export async function postMarkSignupPaid(
  gameId: string,
  signupId: string,
  apiBaseUrl?: string,
  token?: string
): Promise<void> {
  const baseUrl = resolveApiBaseUrl(apiBaseUrl);
  const response = await fetch(`${baseUrl}/signups/${gameId}/entries/${signupId}/pay`, {
    method: "POST",
    headers: getAuthHeaders(token),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || "Не удалось отметить оплату");
  }
}
