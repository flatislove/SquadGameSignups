import { store } from "../../app/store.js";

function resolveUser(user) {
  if (user !== undefined) return user;
  const alpineUser =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.user : undefined;
  if (alpineUser !== undefined && alpineUser !== null) return alpineUser;
  return store?.getState?.()?.user ?? null;
}

export function isAuthenticated(user = undefined) {
  const resolved = resolveUser(user);
  const id = Number(resolved?.id);
  return Number.isInteger(id) && id > 0;
}

export function canManageGroup(user = undefined) {
  const resolved = resolveUser(user);
  if (!resolved) return false;
  return Boolean(
    resolved.is_superuser ||
      ["owner", "admin"].includes(String(resolved.role || "").toLowerCase())
  );
}

export function canEditGame(user = undefined, game = null) {
  const resolved = resolveUser(user);
  if (!resolved || !game) return false;
  const hasRole = Boolean(
    resolved.is_superuser ||
      ["owner", "admin", "stats"].includes(String(resolved.role || "").toLowerCase())
  );
  if (!hasRole) return false;
  if (game.status === "cancelled") return false;
  if (game.status === "closed" && !game.is_editing_closed) return false;
  return true;
}

export function canManageMatches(user = undefined, game = null) {
  const resolved = resolveUser(user);
  if (game) return canEditGame(resolved, game);
  if (!resolved) return false;
  return Boolean(
    resolved.is_superuser ||
      ["owner", "admin", "stats"].includes(String(resolved.role || "").toLowerCase())
  );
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

export const vbPermissions = {
  isAuthenticated,
  canManageGroup,
  canEditGame,
  canManageMatches,
  canManageScoreboard,
  canVerifyPayments,
  canSubmitReceipt,
};

if (typeof window !== "undefined") {
  window.VbPermissions = vbPermissions;
  window.VbApi = window.VbApi || {};
  window.VbApi.permissions = vbPermissions;
}