export function isAuthenticated(user) {
  const id = Number(user?.id);
  return Number.isInteger(id) && id > 0;
}

export function canManageGroup(user) {
  if (!user) return false;
  return Boolean(
    user.is_superuser ||
      ["owner", "admin"].includes(String(user.role || "").toLowerCase())
  );
}

export function canEditGame(user, game) {
  if (!user || !game) return false;
  const hasRole = Boolean(
    user.is_superuser ||
      ["owner", "admin", "stats"].includes(String(user.role || "").toLowerCase())
  );
  if (!hasRole) return false;
  if (game.status === "cancelled") return false;
  if (game.status === "closed" && !game.is_editing_closed) return false;
  return true;
}

export function canManageMatches(user, game = null) {
  if (game) return canEditGame(user, game);
  if (!user) return false;
  return Boolean(
    user.is_superuser ||
      ["owner", "admin", "stats"].includes(String(user.role || "").toLowerCase())
  );
}

export function canManageScoreboard(user, game = null) {
  return canManageMatches(user, game);
}

export function canVerifyPayments(user) {
  return canManageGroup(user);
}

export function canSubmitReceipt(user) {
  return isAuthenticated(user);
}