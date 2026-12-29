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
  | "remove_and_promote";
export type ReserveSkipBehavior = "stay_first" | "move_to_end" | "drop";

export interface CustomStrategyConfig {
  prioritize_members: boolean;
  prioritize_paid_or_deposit: boolean;
  penalize_late_cancels: boolean;
  suggested_enter_main_if_earlier: boolean;
  require_guest_approval: boolean;
  promote_order: PromoteOrder;
  overflow_target: OverflowTarget;
  enforce_role_balance: boolean;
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

export const DEFAULT_CUSTOM_STRATEGY: Readonly<CustomStrategyConfig> =
  Object.freeze({
    prioritize_members: true,
    prioritize_paid_or_deposit: true,
    penalize_late_cancels: true,
    suggested_enter_main_if_earlier: false,
    require_guest_approval: false,
    promote_order: "fifo",
    overflow_target: "reserve",
    enforce_role_balance: false,
  });
