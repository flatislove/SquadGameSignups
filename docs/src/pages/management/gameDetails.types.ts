export type Scores = Record<string, { a: number; b: number }>;
export type ActionDraft = { title: string; points: number };

export const timeValue = (value?: string | null): string => {
  if (!value) return "";
  const trimmed = value.trim();
  const match = /\b([01]\d|2[0-3]):([0-5]\d)\b/.exec(trimmed);
  if (match) {
    return `${match[1]}:${match[2]}`;
  }
  return "";
};
