export type Scores = Record<string, { a: number; b: number }>;
export type ActionDraft = { title: string; points: number };

export const timeValue = (value?: string | null): string => {
  if (!value) return "";
  const match = value.match(/(\d{2}:\d{2})/);
  return match ? match[1] : value.slice(0, 5);
};
