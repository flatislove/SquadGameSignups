import type { UserCommunity } from "../../features/communities/communities.api";

export interface ManagementSignupDetailsPageProps {
  readonly community: UserCommunity;
  readonly gameId: string;
  readonly token?: string | null;
  readonly apiBaseUrl?: string;
  readonly onBack: () => void;
}

export type AdminPlacementMode = "auto" | "confirmed_tail" | "reserve";

export const STARTED_GAME_STATUSES: ReadonlySet<string> = new Set([
  "live",
  "started",
  "in_progress",
]);

export const CLOSED_GAME_STATUSES: ReadonlySet<string> = new Set([
  "closed",
  "cancelled",
  "canceled",
  "finished",
]);
