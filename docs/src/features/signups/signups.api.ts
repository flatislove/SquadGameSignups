import { getSelectedCommunityId, getSessionToken } from "../auth/session-store";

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
  is_paid: boolean;
  created_at: string;
}

export interface SignupGamePagePayload {
  game: SignupGroupGame;
  signups: SignupParticipant[];
  current_tg_user_id: number;
}

function resolveApiBaseUrl(apiBaseUrl?: string): string {
  return (apiBaseUrl ?? import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
}

function getAuthHeaders(explicitToken?: string): HeadersInit {
  const token = (explicitToken && explicitToken.trim()) || getSessionToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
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
  const activeCommunityId = (communityId ?? getSelectedCommunityId())?.trim() || null;

  const url = new URL(`${baseUrl}/signups/games`);
  if (activeCommunityId) {
    url.searchParams.set("community_id", activeCommunityId);
  }

  const response = await fetch(url.toString(), {
    headers: getAuthHeaders(token),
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
    headers: getAuthHeaders(token),
  });
  if (!response.ok) {
    throw new Error("Не удалось загрузить данные выбранной игры");
  }
  return response.json();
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
    headers: getAuthHeaders(token),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || "Ошибка при отмене записи");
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