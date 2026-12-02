export function canManageGroup(user) {
  if (!user) return false;
  return Boolean(user.is_superuser || ["owner", "admin"].includes(String(user.role || "").toLowerCase()));
}

export function canEditGame(user, game) {
  if (!user || !game) return false;
  const hasRole = Boolean(
    user.is_superuser || ["owner", "admin", "stats"].includes(String(user.role || "").toLowerCase())
  );
  if (!hasRole) return false;
  if (game.status === "cancelled") return false;
  if (game.status === "closed" && !game.is_editing_closed) return false;
  return true;
}