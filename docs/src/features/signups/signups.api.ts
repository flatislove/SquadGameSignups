import { ensureSessionToken, getSelectedCommunityId } from "../auth/session-store";
import { apiRequest } from "../../shared/api/http-client";
import {
  isManagerRole,
  type CommunityRole,
} from "../../shared/community-role";

export type TelegramGroupRole = CommunityRole;
export { isManagerRole };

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
  allow_voluntary_reserve?: boolean;
  wildcard_slots?: number;
  payment_policy_mode?: "none" | "deadline" | "prepay_only" | string;
}

export type SignupStatus =
  | "confirmed"
  | "reserve"
  | "pending_payment"
  | "suggested"
  | "cancelled";

export type PaymentStatus =
  | "unpaid"
  | "pending"
  | "deposit"
  | "approved"
  | "waived"
  | "refunded"
  | "rejected";

export type SignupKind = "player" | "plus_one" | "wildcard" | "suggested";

export interface PaymentStatusUpdateResult {
  signup_id?: string;
  signup_status?: SignupStatus | string;
  payment_status?: PaymentStatus | string;
  paid_via_deposit?: boolean;
  new_balance?: number;
  refunded_amount?: number;
  transaction?: PlayerTransaction | null;
}

export interface SignupParticipant {
  id: string;
  player_id: string;
  tg_user_id: number;
  player_name: string;
  role?: TelegramGroupRole;
  signup_kind?: SignupKind;
  is_wildcard?: boolean;
  signup_status: SignupStatus;
  payment_status: PaymentStatus;
  payment_due_at?: string | null;
  skip_next_promotion?: boolean;
  invited_by_player_id?: string | null;
  is_paid: boolean;
  suggested_by_player_id?: string | null;
  is_suggested?: boolean;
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

export type PlayerDepositType = "deposit" | "game_charge" | "refund" | "adjustment";

export interface PlayerBalance {
  balance: number;
  currency?: string;
}

export interface PlayerTransaction {
  id: string;
  txn_type: PlayerDepositType;
  amount: number;
  game_id?: string | null;
  game_signup_id?: string | null;
  receipt_id?: string | null;
  receipt_number?: string | null;
  paid_at?: string | null;
  notes?: string | null;
  created_at?: string | null;
}

export interface PlayerDepositResponse {
  status?: "pending" | "approved" | "rejected" | string;
  balance_unchanged?: boolean;
  new_balance: number;
  transaction: PlayerTransaction;
}

export interface CheckDepositResponse {
  success?: boolean;
  duplicate?: boolean;
  balance_updated?: boolean;
  status?: PaymentStatus | string;
  payment_status?: PaymentStatus | string;
  auto_approved?: boolean;
  reason?: string;
  message?: string;
  warning?: string | null;
  ocr_warning?: string | null;
  receipt_id?: string | null;
  receipt_number?: string | null;
  extracted_amount?: number | string | null;
  recognized_amount?: number | string | null;
  expected_amount?: number | string | null;
  new_balance?: number | null;
  raw_text?: string | null;
  transaction?: PlayerTransaction | null;
  existing_transaction?: Partial<PlayerTransaction> | null;
}

export interface SuggestSignupPlayerRequest {
  player_id?: string | null;
  player_name?: string | null;
}

function encodeSegment(value: string): string {
  return encodeURIComponent(value.trim());
}

export function isCurrentUserSignedUp(payload: SignupGamePagePayload): boolean {
  return (payload.signups ?? []).some(
    (entry) => entry.tg_user_id === payload.current_tg_user_id
  );
}

async function resolveToken(explicitToken?: string): Promise<string | null> {
  return ensureSessionToken(explicitToken);
}

function buildQueryPath(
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
  return qs ? `${path}?${qs}` : path;
}

export async function getAvailableSignupGames(
  apiBaseUrl?: string,
  communityId?: string | null,
  token?: string
): Promise<SignupGroupGame[]> {
  const activeCommunityId =
    communityId !== undefined ? communityId : getSelectedCommunityId();
  const path = buildQueryPath("/signups/games", {
    community_id: activeCommunityId,
  });

  return apiRequest<SignupGroupGame[]>(path, {
    method: "GET",
    apiBaseUrl,
    token: await resolveToken(token),
  });
}

export async function getSignupGameDetails(
  gameId: string,
  apiBaseUrl?: string,
  token?: string
): Promise<SignupGamePagePayload> {
  return apiRequest<SignupGamePagePayload>(`/signups/${encodeSegment(gameId)}`, {
    method: "GET",
    apiBaseUrl,
    token: await resolveToken(token),
  });
}

export async function getCommunityPlayers(
  communityId: string,
  apiBaseUrl?: string,
  token?: string
): Promise<CommunityPlayerOption[]> {
  const json = await apiRequest<unknown>(
    `/communities/${encodeSegment(communityId)}/players`,
    {
      method: "GET",
      apiBaseUrl,
      token: await resolveToken(token),
    }
  );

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
      typeof rawUsername === "string" && rawUsername.trim()
        ? rawUsername.trim()
        : null;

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
  token?: string,
  options?: { voluntaryReserve?: boolean }
): Promise<void> {
  return apiRequest<void>(`/signups/${encodeSegment(gameId)}`, {
    method: "POST",
    apiBaseUrl,
    token: await resolveToken(token),
    body: options?.voluntaryReserve ? { voluntary_reserve: true } : undefined,
  });
}

export async function postSuggestSignupPlayer(
  gameId: string,
  params: { playerId?: string | null; playerName?: string | null },
  apiBaseUrl?: string,
  token?: string
): Promise<void> {
  const body: SuggestSignupPlayerRequest = {};
  const trimmedId = params.playerId?.trim();
  const trimmedName = params.playerName?.trim();

  if (trimmedId) {
    body.player_id = trimmedId;
  }
  if (trimmedName) {
    body.player_name = trimmedName;
  }

  return apiRequest<void>(`/signups/${encodeSegment(gameId)}/suggestions`, {
    method: "POST",
    apiBaseUrl,
    token: await resolveToken(token),
    body,
  });
}

export async function deleteGameSignup(
  gameId: string,
  apiBaseUrl?: string,
  token?: string
): Promise<void> {
  return apiRequest<void>(`/signups/${encodeSegment(gameId)}`, {
    method: "DELETE",
    apiBaseUrl,
    token: await resolveToken(token),
  });
}

export async function postAdminAddSignupEntry(
  gameId: string,
  playerId: string,
  apiBaseUrl?: string,
  token?: string,
  options?: {
    signupKind?: SignupKind;
    signupStatus?: SignupStatus;
    assignWildcard?: boolean;
  }
): Promise<void> {
  return apiRequest<void>(`/signups/${encodeSegment(gameId)}/entries`, {
    method: "POST",
    apiBaseUrl,
    token: await resolveToken(token),
    body: {
      player_id: playerId,
      ...(options?.signupKind ? { signup_kind: options.signupKind } : {}),
      ...(options?.signupStatus ? { signup_status: options.signupStatus } : {}),
      ...(options?.assignWildcard !== undefined
        ? { assign_wildcard: options.assignWildcard }
        : {}),
    },
  });
}

export async function deleteAdminSignupEntry(
  gameId: string,
  signupId: string,
  apiBaseUrl?: string,
  token?: string,
  options?: { rejectPlusOne?: boolean }
): Promise<void> {
  const path = buildQueryPath(
    `/signups/${encodeSegment(gameId)}/entries/${encodeSegment(signupId)}`,
    options?.rejectPlusOne ? { reject_plus_one: "true" } : undefined
  );
  return apiRequest<void>(path, {
    method: "DELETE",
    apiBaseUrl,
    token: await resolveToken(token),
  });
}

export async function postMarkSignupPaid(
  gameId: string,
  signupId: string,
  apiBaseUrl?: string,
  token?: string
): Promise<PaymentStatusUpdateResult> {
  return apiRequest<PaymentStatusUpdateResult>(
    `/signups/${encodeSegment(gameId)}/entries/${encodeSegment(signupId)}/pay`,
    {
      method: "POST",
      apiBaseUrl,
      token: await resolveToken(token),
    }
  );
}

export async function patchSignupStatus(
  gameId: string,
  signupId: string,
  signupStatus: SignupStatus,
  apiBaseUrl?: string,
  token?: string
): Promise<void> {
  return apiRequest<void>(
    `/signups/${encodeSegment(gameId)}/entries/${encodeSegment(signupId)}/status`,
    {
      method: "PATCH",
      apiBaseUrl,
      token: await resolveToken(token),
      body: { signup_status: signupStatus },
    }
  );
}

export async function patchSkipPromotion(
  gameId: string,
  signupId: string,
  skipNextPromotion: boolean,
  apiBaseUrl?: string,
  token?: string
): Promise<void> {
  return apiRequest<void>(
    `/signups/${encodeSegment(gameId)}/entries/${encodeSegment(signupId)}/skip-promotion`,
    {
      method: "PATCH",
      apiBaseUrl,
      token: await resolveToken(token),
      body: { skip_next_promotion: skipNextPromotion },
    }
  );
}

export async function patchPaymentStatus(
  gameId: string,
  signupId: string,
  paymentStatus: PaymentStatus,
  apiBaseUrl?: string,
  token?: string,
  options?: { paymentDueAt?: string | null; clearDueAt?: boolean }
): Promise<PaymentStatusUpdateResult> {
  return apiRequest<PaymentStatusUpdateResult>(
    `/signups/${encodeSegment(gameId)}/entries/${encodeSegment(signupId)}/payment`,
    {
      method: "PATCH",
      apiBaseUrl,
      token: await resolveToken(token),
      body: {
        payment_status: paymentStatus,
        ...(options?.paymentDueAt !== undefined
          ? { payment_due_at: options.paymentDueAt }
          : {}),
        ...(options?.clearDueAt ? { clear_due_at: true } : {}),
      },
    }
  );
}

export async function postCheckDeposit(
  params: {
    communityId: string;
    playerId: string;
    gameId?: string | null;
    gameSignupId?: string | null;
    file: File;
  },
  apiBaseUrl?: string,
  token?: string,
  initData?: string
): Promise<CheckDepositResponse> {
  const formData = new FormData();
  formData.append("file", params.file);

  const path = buildQueryPath("/finance/check-deposit", {
    community_id: params.communityId,
    player_id: params.playerId,
    game_id: params.gameId ?? null,
    game_signup_id: params.gameSignupId ?? null,
  });

  return apiRequest<CheckDepositResponse>(path, {
    method: "POST",
    apiBaseUrl,
    token: await resolveToken(token),
    initData,
    body: formData,
  });
}

export async function postPlayerDeposit(
  communityId: string,
  playerId: string,
  amount: number,
  apiBaseUrl?: string,
  token?: string,
  receipt?: { receiptNumber?: string | null; receiptId?: string | null }
): Promise<PlayerDepositResponse> {
  const path = buildQueryPath(
    `/finance/player/${encodeSegment(playerId)}/deposit`,
    {
      community_id: communityId,
      amount: String(amount),
      receipt_number: receipt?.receiptNumber ?? null,
      receipt_id: receipt?.receiptId ?? null,
    }
  );
  return apiRequest<PlayerDepositResponse>(path, {
    method: "POST",
    apiBaseUrl,
    token: await resolveToken(token),
  });
}

export async function fetchPlayerBalance(
  playerId: string,
  communityId: string,
  apiBaseUrl?: string,
  token?: string
): Promise<PlayerBalance> {
  const path = buildQueryPath(
    `/finance/player/${encodeSegment(playerId)}/balance`,
    {
      community_id: communityId,
    }
  );
  const raw = await apiRequest<number | PlayerBalance>(path, {
    method: "GET",
    apiBaseUrl,
    token: await resolveToken(token),
  });
  return typeof raw === "number" ? { balance: raw } : raw;
}

export async function fetchPlayerTransactions(
  playerId: string,
  communityId: string,
  apiBaseUrl?: string,
  token?: string
): Promise<PlayerTransaction[]> {
  const path = buildQueryPath(
    `/finance/player/${encodeSegment(playerId)}/transactions`,
    {
      community_id: communityId,
    }
  );
  const raw = await apiRequest<
    PlayerTransaction[] | { items?: PlayerTransaction[]; transactions?: PlayerTransaction[] }
  >(path, {
    method: "GET",
    apiBaseUrl,
    token: await resolveToken(token),
  });
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object") {
    if (Array.isArray(raw.items)) return raw.items;
    if (Array.isArray(raw.transactions)) return raw.transactions;
  }
  return [];
}
