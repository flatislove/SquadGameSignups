import { store } from "../../app/store.js";

function resolveUser(user) {
  if (user !== undefined) return user;
  const alpineUser =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.user : undefined;
  if (alpineUser !== undefined && alpineUser !== null) return alpineUser;
  return store?.getState?.()?.user ?? null;
}

function resolveChatId(chatId) {
  if (chatId !== undefined && chatId !== null && chatId !== "") return Number(chatId);
  const alpineChat =
    typeof window !== "undefined" ? window.Alpine?.store?.("app")?.chatId : undefined;
  if (alpineChat !== undefined && alpineChat !== null && alpineChat !== "") return Number(alpineChat);
  const stateChat = store?.getState?.()?.chatId;
  if (stateChat !== undefined && stateChat !== null && stateChat !== "") return Number(stateChat);
  return null;
}

function getUserId(user) {
  const rawId = user?.id ?? user?.telegram_id ?? user?.telegramId;
  const num = Number(rawId);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function hasGroupAdminAccess(user, chatId) {
  const userId = getUserId(user);
  if (!userId) return false;

  const state = store?.getState?.() || {};
  const candidates = [];
  if (state.group && typeof state.group === "object") {
    candidates.push(state.group);
  }
  if (Array.isArray(state.groups)) {
    candidates.push(...state.groups);
  }

  const targetGroup =
    chatId != null
      ? candidates.find((g) => Number(g?.chat_id ?? g?.id) === Number(chatId))
      : candidates[0];

  if (!targetGroup || typeof targetGroup !== "object") return false;

  if (Number(targetGroup.owner_id) === userId) return true;

  const adminCollections = [
    targetGroup.admin_ids,
    targetGroup.admins,
    targetGroup.moderator_ids,
    user?.admin_chat_ids,
    user?.managed_chats,
  ];

  for (const col of adminCollections) {
    if (!Array.isArray(col)) continue;
    for (const item of col) {
      const candidateId = typeof item === "object" ? (item?.id ?? item?.telegram_id ?? item?.chat_id) : item;
      if (Number(candidateId) === userId) return true;
      if (chatId != null && Number(candidateId) === Number(chatId)) return true;
    }
  }

  return false;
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
  return getUserId(resolved) !== null;
}

export function canManageGroup(user = undefined, chatId = undefined) {
  const resolved = resolveUser(user);
  if (!resolved) return false;
  if (resolved.is_superuser) return true;
  if (["owner", "admin"].includes(getNormalizedRole(resolved))) return true;
  return hasGroupAdminAccess(resolved, resolveChatId(chatId));
}

export function canEditGame(user = undefined, game = null) {
  const resolved = resolveUser(user);
  if (!resolved || !game) return false;
  if (!hasElevatedStaffRole(resolved) && !hasGroupAdminAccess(resolved, game?.chat_id)) {
    return false;
  }

  const status = String(game.status || "").trim().toLowerCase();
  if (status === "cancelled") return false;
  if (status === "closed" && !game.is_editing_closed) return false;
  return true;
}

export function canManageMatches(user = undefined, game = null) {
  const resolved = resolveUser(user);
  if (game) return canEditGame(resolved, game);
  return hasElevatedStaffRole(resolved) || hasGroupAdminAccess(resolved, resolveChatId(undefined));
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