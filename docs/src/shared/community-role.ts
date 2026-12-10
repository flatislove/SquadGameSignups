export type CommunityRole = 'creator' | 'administrator' | 'member';

export const COMMUNITY_ROLES: readonly CommunityRole[] = [
  'creator',
  'administrator',
  'member',
];

export const COMMUNITY_ROLE_LABELS: Record<CommunityRole, string> = {
  creator: 'Создатель',
  administrator: 'Администратор',
  member: 'Участник',
};

export function normalizeCommunityRole(
  role: string | null | undefined,
): CommunityRole | null {
  if (!role) return null;
  const normalized = role.trim().toLowerCase() as CommunityRole;
  return COMMUNITY_ROLES.includes(normalized) ? normalized : null;
}

export function isManagerRole(role: string | null | undefined): boolean {
  const normalized = normalizeCommunityRole(role);
  return normalized === 'creator' || normalized === 'administrator';
}

export function formatCommunityRole(role: string | null | undefined): string {
  const normalized = normalizeCommunityRole(role);
  if (normalized) return COMMUNITY_ROLE_LABELS[normalized];
  return role ? String(role) : '';
}
