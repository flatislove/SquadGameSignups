const SETTINGS_STORAGE_PREFIX = "community_settings_";
export const COMMUNITY_SETTINGS_UPDATED_EVENT =
  "community-settings-updated";

export interface CommunityScoreboardConfig {
  scoreboardEnabled: boolean;
  scoreboardEndpoint: string;
  scoreboardDeviceId: string;
}

export function getScoreboardConfig(
  communityId: string | number,
): CommunityScoreboardConfig {
  const key = `${SETTINGS_STORAGE_PREFIX}${String(communityId)}`;
  if (typeof window === "undefined") {
    return {
      scoreboardEnabled: false,
      scoreboardEndpoint: "",
      scoreboardDeviceId: "",
    };
  }
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return {
        scoreboardEnabled: false,
        scoreboardEndpoint: "",
        scoreboardDeviceId: "",
      };
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      scoreboardEnabled: Boolean(parsed.scoreboardEnabled),
      scoreboardEndpoint:
        typeof parsed.scoreboardEndpoint === "string"
          ? parsed.scoreboardEndpoint
          : "",
      scoreboardDeviceId:
        typeof parsed.scoreboardDeviceId === "string"
          ? parsed.scoreboardDeviceId
          : "",
    };
  } catch {
    return {
      scoreboardEnabled: false,
      scoreboardEndpoint: "",
      scoreboardDeviceId: "",
    };
  }
}

export function notifyCommunitySettingsUpdated(communityId: string | number): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(COMMUNITY_SETTINGS_UPDATED_EVENT, {
      detail: { communityId: String(communityId) },
    }),
  );
}
