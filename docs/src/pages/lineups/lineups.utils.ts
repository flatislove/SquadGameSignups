export interface SignupPlayer {
  id: string;
  name: string;
  username?: string | null;
}

export interface LineupTeam {
  id: string;
  name: string;
  playerIds: string[];
}

export interface MatchLineupTeam {
  id: string;
  name: string;
}

export interface MatchLineupPlayer {
  id: string;
  name: string;
  username?: string | null;
  teamId: string;
}

export interface BalanceVariant {
  teams: string[][];
  team_ratings: number[];
  rating_spread: number;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value.trim());
}

export const DEFAULT_LINEUP_TEAMS: LineupTeam[] = [
  { id: "draft-team-1", name: "K1", playerIds: [] },
  { id: "draft-team-2", name: "K2", playerIds: [] },
];

export function extractRows(
  raw: unknown,
  keys: string[]
): Record<string, unknown>[] {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is Record<string, unknown> =>
      Boolean(item && typeof item === "object")
    );
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    for (const key of keys) {
      if (Array.isArray(obj[key])) {
        return (obj[key] as unknown[]).filter(
          (item): item is Record<string, unknown> =>
            Boolean(item && typeof item === "object")
        );
      }
    }
  }
  return [];
}

export function buildFallbackBalanceVariants(
  playerIds: string[],
  teamCount: number,
  maxPlayersPerTeam?: number
): BalanceVariant[] {
  if (playerIds.length === 0 || teamCount < 2) return [];

  const uniquePlayerIds = Array.from(new Set(playerIds));
  if (uniquePlayerIds.length === 0) return [];

  const perTeamCap =
    typeof maxPlayersPerTeam === "number" &&
    Number.isFinite(maxPlayersPerTeam) &&
    maxPlayersPerTeam > 0
      ? Math.floor(maxPlayersPerTeam)
      : Number.POSITIVE_INFINITY;

  const variants: BalanceVariant[] = [];
  const seenSignatures = new Set<string>();

  for (
    let shift = 0;
    shift < uniquePlayerIds.length && variants.length < 5;
    shift++
  ) {
    const rotated = [
      ...uniquePlayerIds.slice(shift),
      ...uniquePlayerIds.slice(0, shift),
    ];
    const buckets: string[][] = Array.from({ length: teamCount }, () => []);
    for (const pid of rotated) {
      const targetIdx = buckets.findIndex((b) => b.length < perTeamCap);
      if (targetIdx === -1) break;
      const bucketIndex =
        buckets[rotated.indexOf(pid) % teamCount].length < perTeamCap
          ? rotated.indexOf(pid) % teamCount
          : targetIdx;
      buckets[bucketIndex].push(pid);
    }

    const signature = buckets
      .map((group) => [...group].sort().join(","))
      .join("|");
    if (seenSignatures.has(signature)) continue;
    seenSignatures.add(signature);

    const teamRatings = buckets.map(
      (group) => Math.round(group.length * 250) / 10
    );
    const maxR = Math.max(...teamRatings);
    const minR = Math.min(...teamRatings);
    variants.push({
      teams: buckets,
      team_ratings: teamRatings,
      rating_spread: Math.round((maxR - minR) * 10) / 10,
    });
  }

  return variants;
}
