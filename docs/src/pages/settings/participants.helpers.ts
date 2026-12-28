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

const GENDER_LABEL_BY_VALUE: Record<ParticipantGender, string> =
  GENDER_OPTIONS.reduce(
    (acc, opt) => {
      acc[opt.value] = opt.label;
      return acc;
    },
    {} as Record<ParticipantGender, string>,
  );

export function formatRole(role?: TelegramGroupRole | string | null): string {
  return formatCommunityRole(role);
}

export function normalizeGender(
  gender?: ParticipantGender | string | null,
): ParticipantGender {
  if (typeof gender !== 'string') {
    return 'unknown';
  }
  const normalized = gender.trim().toLowerCase();
  if (normalized === 'male' || normalized === 'm' || normalized === 'man') {
    return 'male';
  }
  if (normalized === 'female' || normalized === 'f' || normalized === 'woman') {
    return 'female';
  }
  return 'unknown';
}

export function formatGender(
  gender?: ParticipantGender | string | null,
): string {
  if (typeof gender === 'string' && gender.trim()) {
    const normalized = gender.trim().toLowerCase();
    if (normalized === 'male' || normalized === 'm' || normalized === 'man') {
      return GENDER_LABEL_BY_VALUE.male;
    }
    if (normalized === 'female' || normalized === 'f' || normalized === 'woman') {
      return GENDER_LABEL_BY_VALUE.female;
    }
    if (normalized === 'unknown') {
      return GENDER_LABEL_BY_VALUE.unknown;
    }
    return gender.trim();
  }
  return GENDER_LABEL_BY_VALUE.unknown;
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
