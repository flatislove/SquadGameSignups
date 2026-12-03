import { store } from "../../app/store.js";

function resolveUser(user) {
  if (user !== undefined) return user;
  const alpineUser =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.user : undefined;
  if (alpineUser !== undefined && alpineUser !== null) return alpineUser;
  return store?.getState?.()?.user ?? null;
}

function getNormalizedRole(user) {
  return String(user?.role || "").trim().toLowerCase();
}

function hasElevatedStaffRole(user) {
  if (!user) return false;
  if (user.is_superuser) return true;
  return ["owner", "admin", "stats"].includes(getNormalizedRole(user));
}

export function isAuthenticated(user = undefined) {
  const resolved = resolveUser(user);
  const rawId = resolved?.id ?? resolved?.telegram_id ?? resolved?.telegramId;
  const id = Number(rawId);
  return Number.isSafeInteger(id) && id > 0;
}

export function canManageGroup(user = undefined) {
  const resolved = resolveUser(user);
  if (!resolved) return false;
  if (resolved.is_superuser) return true;
  return ["owner", "admin"].includes(getNormalizedRole(resolved));
}

export function canEditGame(user = undefined, game = null) {
  const resolved = resolveUser(user);
  if (!resolved || !game) return false;
  if (!hasElevatedStaffRole(resolved)) return false;

  const status = String(game.status || "").trim().toLowerCase();
  if (status === "cancelled") return false;
  if (status === "closed" && !game.is_editing_closed) return false;
  return true;
}

export function canManageMatches(user = undefined, game = null) {
  const resolved = resolveUser(user);
  if (game) return canEditGame(resolved, game);
  return hasElevatedStaffRole(resolved);
}

export function canManageScoreboard(user = undefined, game = null) {
  return canManageMatches(resolveUser(user), game);
}

export function canVerifyPayments(user = undefined) {
  return canManageGroup(resolveUser(user));
}

export function canSubmitReceipt(user = undefined) {
  return isAuthenticated(resolveUser(user));
}

export const vbPermissions = Object.freeze({
  isAuthenticated,
  canManageGroup,
  canEditGame,
  canManageMatches,
  canManageScoreboard,
  canVerifyPayments,
  canSubmitReceipt,
});

if (typeof window !== "undefined") {
  window.VbPermissions = vbPermissions;
  window.VbApi = window.VbApi || {};
  window.VbApi.permissions = vbPermissions;
}