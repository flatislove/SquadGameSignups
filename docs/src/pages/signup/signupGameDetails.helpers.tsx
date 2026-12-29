import React from "react";
import type { PaymentStatus } from "../../features/signups/signups.api";
import { DARK_INK_COLOR } from "../live_match/matchPage.types";

export const STARTED_GAME_STATUSES = new Set(["live", "started", "in_progress"]);
export const CLOSED_GAME_STATUSES = new Set(["closed", "cancelled", "canceled", "finished"]);

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: "Не оплачено",
  pending: "На проверке",
  approved: "Оплачено",
  deposit: "Оплачено с депозита",
  waived: "Без дедлайна",
  refunded: "Возврат",
  rejected: "Отклонено",
};

export const BackChevronIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <polyline points="15 18 9 12 15 6" />
  </svg>
);

export const UserPlusIcon: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <line x1="19" y1="8" x2="19" y2="14" />
    <line x1="22" y1="11" x2="16" y2="11" />
  </svg>
);

export function formatTimeSlice(value?: string | null): string {
  if (!value || typeof value !== "string") return "--:--";
  return value.trim().slice(0, 5) || "--:--";
}

export function isWithinThreeHours(gameDate?: string, startTime?: string): boolean {
  if (!gameDate || !startTime) return false;
  const cleanTime = startTime.trim().slice(0, 8);
  const parts = cleanTime.split(":").map((n) => Number(n));
  if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) return false;
  const [hours, minutes, seconds = 0] = parts;
  const candidate = new Date(`${gameDate}T00:00:00`);
  if (Number.isNaN(candidate.getTime())) return false;
  candidate.setHours(hours, minutes, seconds, 0);
  return candidate.getTime() - Date.now() <= 3 * 60 * 60 * 1000;
}

export function formatApiErrorMessage(err: unknown, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === "string") return err.trim() || fallback;
  if (err instanceof Error) {
    const raw = err.message.trim();
    if (!raw) return fallback;
    try {
      const parsed = JSON.parse(raw) as { detail?: unknown; message?: unknown };
      if (typeof parsed.detail === "string" && parsed.detail.trim()) return parsed.detail.trim();
      if (typeof parsed.message === "string" && parsed.message.trim()) return parsed.message.trim();
    } catch {
      // plain text message
    }
    return raw;
  }
  return fallback;
}

export function buildAuthHeaders(token?: string, initData?: string): HeadersInit {
  const headers: Record<string, string> = {};
  if (token && token.trim()) headers.Authorization = `Bearer ${token.trim()}`;
  if (initData && initData.trim()) headers["X-Telegram-Init-Data"] = initData.trim();
  return headers;
}

export function joinApiUrl(baseUrl: string | undefined, path: string): string {
  const cleanBase = (baseUrl || "").replace(/\/+$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return cleanBase ? `${cleanBase}${cleanPath}` : cleanPath;
}
