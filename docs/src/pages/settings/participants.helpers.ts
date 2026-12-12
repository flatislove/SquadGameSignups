import type { TelegramGroupRole } from '../../features/participants/participants.api';
import {
  COMMUNITY_ROLES,
  COMMUNITY_ROLE_LABELS,
  formatCommunityRole,
} from '../../shared/community-role';

export type ParticipantGender = 'male' | 'female' | 'unknown';

export const ROLE_OPTIONS: { value: TelegramGroupRole; label: string }[] =
  COMMUNITY_ROLES.map((roleValue) => ({
    value: roleValue,
    label: COMMUNITY_ROLE_LABELS[roleValue],
  }));

export const GENDER_OPTIONS: { value: ParticipantGender; label: string }[] = [
  { value: 'unknown', label: 'Не указан' },
  { value: 'male', label: 'Мужской' },
  { value: 'female', label: 'Женский' },
];

export function formatRole(role?: TelegramGroupRole | string | null): string {
  return formatCommunityRole(role);
}

export function formatGender(gender?: ParticipantGender | string | null): string {
  switch (gender) {
    case 'male':
      return 'Мужской';
    case 'female':
      return 'Женский';
    case 'unknown':
    case undefined:
    case null:
    case '':
      return 'Не указан';
    default:
      return String(gender);
  }
}

export function normalizeGender(gender?: ParticipantGender | string | null): ParticipantGender {
  if (gender === 'male' || gender === 'female') {
    return gender;
  }
  return 'unknown';
}

export function normalizeUsername(raw: string): string | null {
  const cleaned = raw.trim().replace(/^@+/, '');
  return cleaned ? cleaned : null;
}

export function parseTelegramId(raw: string): number | null {
  const digitsOnly = raw.trim();
  if (!digitsOnly) {
    return null;
  }
  if (!/^\d+$/.test(digitsOnly)) {
    return null;
  }
  const parsed = Number(digitsOnly);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}
