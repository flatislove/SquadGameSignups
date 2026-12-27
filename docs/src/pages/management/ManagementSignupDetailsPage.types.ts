import type { UserCommunity } from "../../features/communities/communities.api";

export interface ManagementSignupDetailsPageProps {
  community: UserCommunity;
  gameId: string;
  token?: string;
  apiBaseUrl?: string;
  onBack: () => void;
}

export type AdminPlacementMode = "auto" | "confirmed_tail" | "reserve";

export const STARTED_GAME_STATUSES = new Set([
  "live",
  "started",
  "in_progress",
]);

export const CLOSED_GAME_STATUSES = new Set([
  "closed",
  "cancelled",
  "canceled",
  "finished",
]);
