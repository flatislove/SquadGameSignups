export type Scores = Record<string, { a: number; b: number }>;
export type ActionDraft = { title: string; points: number };

export const timeValue = (value?: string | null): string =>
  value ? value.slice(0, 5) : "";
