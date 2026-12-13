import type { GameSummaryItem } from "../features/match-tracker/match-tracker.api";
import { isManagerRole } from "../shared/community-role";

const STARTED_STATUSES = new Set(["live", "started", "in_progress"]);
const FINISHED_STATUSES = new Set([
  "finished",
  "completed",
  "closed",
  "cancelled",
  "canceled",
  "ended",
]);
const READY_TO_START_STATUSES = new Set([
  "scheduled",
  "ready",
  "ready_to_start",
  "open",
  "announced",
  "pending",
  "draft",
]);

export function formatTimeRange(startTime: string, endTime: string): string {
  const start = startTime ? startTime.slice(0, 5) : "--:--";
  const end = endTime ? endTime.slice(0, 5) : "--:--";
  return `${start}–${end}`;
}

export function getGameVenueName(game: GameSummaryItem): string | null {
  const raw = game as unknown as Record<string, unknown>;
  const candidates = [
    raw.venue_name,
    raw.venue,
    raw.court_name,
    raw.court,
    raw.hall_name,
    raw.location_name,
    raw.location,
    raw.place_name,
    raw.address,
  ];

  for (const val of candidates) {
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
    if (val && typeof val === "object") {
      const obj = val as Record<string, unknown>;
      const nested = obj.name ?? obj.title ?? obj.label;
      if (typeof nested === "string" && nested.trim()) {
        return nested.trim();
      }
    }
  }
  return null;
}

export function isGameStarted(status?: string | null): boolean {
  const normalized = String(status ?? "").trim().toLowerCase();
  return STARTED_STATUSES.has(normalized);
}

export function isGameFinished(status?: string | null): boolean {
  const normalized = String(status ?? "").trim().toLowerCase();
  return FINISHED_STATUSES.has(normalized);
}

export function isGameReadyToStart(status?: string | null): boolean {
  const normalized = String(status ?? "").trim().toLowerCase();
  if (!normalized) return true;
  if (isGameStarted(normalized) || isGameFinished(normalized)) return false;
  return READY_TO_START_STATUSES.has(normalized) || true;
}

function readRoleFromStorage(communityId: string | null): string | null {
  if (typeof window === "undefined") return null;
  const candidateKeys = [
    "selected_community",
    "active_community",
    "community",
    "user_community",
    "communities",
  ];

  for (const key of candidateKeys) {
    try {
      const raw =
        window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as unknown;

      if (Array.isArray(parsed)) {
        const match = parsed.find((item) => {
          if (!item || typeof item !== "object") return false;
          const obj = item as Record<string, unknown>;
          const idVal = String(obj.id ?? obj.community_id ?? "");
          return !communityId || idVal === String(communityId);
        }) as Record<string, unknown> | undefined;
        if (match) {
          const r = match.role ?? match.user_role ?? match.member_role;
          if (typeof r === "string" && r.trim()) return r.trim();
        }
      } else if (parsed && typeof parsed === "object") {
        const obj = parsed as Record<string, unknown>;
        const idVal = String(obj.id ?? obj.community_id ?? "");
        if (!communityId || !idVal || idVal === String(communityId)) {
          const r = obj.role ?? obj.user_role ?? obj.member_role;
          if (typeof r === "string" && r.trim()) return r.trim();
        }
      }
    } catch {
      // игнорируем некорректный JSON в хранилище
    }
  }
  return null;
}

export function resolveRoleAndPermissions(params: {
  communityId: string | null;
  userRole?: string | null;
  isAdmin?: boolean;
  isOwner?: boolean;
}): { roleLabel: string; canManage: boolean } {
  const rawRole =
    (params.userRole && params.userRole.trim()) ||
    readRoleFromStorage(params.communityId) ||
    (params.isOwner ? "owner" : params.isAdmin ? "admin" : null);

  const normalized = String(rawRole ?? "").trim().toLowerCase();
  const isOwnerFlag =
    Boolean(params.isOwner) ||
    normalized === "owner" ||
    normalized === "владелец";
  const isAdminFlag =
    Boolean(params.isAdmin) ||
    isManagerRole(normalized) ||
    normalized === "admin" ||
    normalized === "administrator" ||
    normalized === "organizer";

  const canManage = isOwnerFlag || isAdminFlag;

  let roleLabel = "Участник";
  if (isOwnerFlag) {
    roleLabel = "Владелец (Owner)";
  } else if (normalized === "administrator" || normalized === "admin") {
    roleLabel = "Администратор (Admin)";
  } else if (normalized === "organizer") {
    roleLabel = "Организатор";
  } else if (isAdminFlag) {
    roleLabel = rawRole || "Администратор";
  } else if (rawRole) {
    roleLabel = rawRole;
  }

  return { roleLabel, canManage };
}
