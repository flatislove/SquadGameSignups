import type { UserCommunity } from "../../features/communities/communities.api";

export interface ManagementSettingsPageProps {
  readonly community: UserCommunity;
  readonly token?: string | null;
  readonly apiBaseUrl?: string;
  readonly onBack: () => void;
}

export type SignupStrategyPreset = "fifo" | "members_first" | "custom";
export type OverflowTarget = "reserve" | "suggested";
export type PromoteOrder = "fifo" | "priority";
export type PaymentEnforcementMode =
  | "none"
  | "soft_priority"
  | "move_to_reserve"
  | "remove_and_promote"
  | "prepay_only";
export type ReserveSkipBehavior = "stay_first" | "move_to_end" | "skip_once" | "drop";

export type SignupEntryKind = "member" | "guest_plus_one" | "invited";
export type SignupEntryStatus =
  | "confirmed"
  | "reserve"
  | "pending_approval"
  | "pending_payment"
  | "wildcard"
  | "suggested"
  | "cancelled";
export type SignupPaymentStatus =
  | "unpaid"
  | "pending"
  | "deposit"
  | "approved"
  | "waived"
  | "refund_pending"
  | "refunded"
  | "rejected";

export interface CustomStrategyConfig {
  prioritize_members: boolean;
  prioritize_paid_or_deposit: boolean;
  suggested_enter_main_if_earlier: boolean;
  require_guest_approval: boolean;
  independent_plus_one: boolean;
  wildcard_slots_enabled: boolean;
  promote_order: PromoteOrder;
  overflow_target: OverflowTarget;
}

export type CustomStrategySettings = CustomStrategyConfig;

export interface SettingsFormState {
  signupStrategy: SignupStrategyPreset;
  customStrategy: CustomStrategyConfig;
  memberPriorityEnabled: boolean;
  memberPriorityWindowHours: number;
  signupDeadlineHours: number;
  wildcardSlotsDefault: number;
  wildcardReleaseHours: number;
  paymentEnforcement: PaymentEnforcementMode;
  paymentDeadlineHours: number;
  reserveSkipBehavior: ReserveSkipBehavior;
  auto_reserve: boolean;
  auto_promote_from_reserve: boolean;
  use_scoreboard: boolean;
  update_score_from_actions: boolean;
  trueskill_include_substitutes: boolean;
  restrict_visibility_to_members: boolean;
}

export interface SignupEntryItem {
  readonly id: string;
  readonly player_id: string;
  readonly tg_user_id: number;
  readonly player_name: string;
  readonly signup_kind: SignupEntryKind;
  readonly signup_status: SignupEntryStatus;
  readonly payment_status: SignupPaymentStatus;
  readonly is_paid: boolean;
  readonly is_voluntary_reserve?: boolean;
  readonly skip_next_promotion?: boolean;
  readonly suggested_by_player_id?: string | null;
  readonly payment_due_at?: string | null;
  readonly promo_response_due_at?: string | null;
  readonly queued_at?: string;
  readonly promoted_at?: string | null;
  readonly created_at: string;
}

export interface GameSignupPolicySummary {
  readonly player_limit: number;
  readonly wildcard_slots: number;
  readonly open_main_slots: number;
  readonly payment_policy_mode: "none" | "deadline" | "prepay_only" | string;
  readonly allow_voluntary_reserve: boolean;
  readonly max_suggested_players: number;
}

export const DEFAULT_CUSTOM_STRATEGY: Readonly<CustomStrategyConfig> =
  Object.freeze({
    prioritize_members: true,
    prioritize_paid_or_deposit: true,
    suggested_enter_main_if_earlier: false,
    require_guest_approval: false,
    independent_plus_one: true,
    wildcard_slots_enabled: true,
    promote_order: "fifo",
    overflow_target: "reserve",
  });
