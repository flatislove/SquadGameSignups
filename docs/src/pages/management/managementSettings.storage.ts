import { buildApiUrl } from "../../app/providers";
import type { UserCommunity } from "../../features/communities/communities.api";
import { getSessionToken } from "../../features/auth/session-store";
import { COMMUNITY_SETTINGS_UPDATED_EVENT } from "../../shared/scoreboard-settings";
import {
  DEFAULT_CUSTOM_STRATEGY,
  type CustomStrategyConfig,
  type SignupStrategyPreset,
} from "./ManagementSettingsPage.types";

export function resolveAuthToken(explicitToken?: string | null): string {
  if (explicitToken && explicitToken.trim()) {
    return explicitToken.trim();
  }
  const sessionToken = getSessionToken();
  if (sessionToken && sessionToken.trim()) {
    return sessionToken.trim();
  }
  if (typeof window === "undefined") {
    return "";
  }
  for (const storage of [window.sessionStorage, window.localStorage]) {
    if (!storage) continue;
    for (const key of [
      "squad_session_token",
      "auth_token",
      "access_token",
      "token",
      "initData",
    ]) {
      try {
        const val = storage.getItem(key);
        if (val && val.trim()) {
          return val.trim();
        }
      } catch {
        // Ignore storage errors
      }
    }
  }
  const tgInitData = (
    window as unknown as { Telegram?: { WebApp?: { initData?: string } } }
  ).Telegram?.WebApp?.initData;
  return tgInitData && tgInitData.trim() ? tgInitData.trim() : "";
}

export function resolveDefaultPresetUrl(
  baseUrl: string | undefined,
  communityId: string
): string {
  const cleanBase = (baseUrl ?? "").trim().replace(/\/+$/, "");
  const cleanId = communityId.trim();
  const encodedId = encodeURIComponent(cleanId);
  const path = `/communities/${encodedId}/presets/default`;
  const hasApiInBase = /\/api$/i.test(cleanBase);
  const normalizedPath = hasApiInBase ? path : `/api${path}`;
  return buildApiUrl(cleanBase, normalizedPath);
}

export function syncScoreboardLocalStorage(
  targetCommunityId: string,
  useScoreboard: boolean,
  strategy: SignupStrategyPreset,
  customStrategy: CustomStrategyConfig,
  notify = true,
  activeStrategyId: string | null = null
): void {
  if (typeof window === "undefined" || !targetCommunityId) return;
  const storageKey = `community_settings_${targetCommunityId}`;
  try {
    const raw = window.localStorage.getItem(storageKey);
    let prev: Record<string, unknown> = {};
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        prev = parsed as Record<string, unknown>;
      }
    }
    const prevCustom = JSON.stringify(prev.customStrategy ?? null);
    const nextCustom = JSON.stringify(customStrategy);
    const prevActiveId =
      typeof prev.activeStrategyId === "string" ? prev.activeStrategyId : null;
    const changed =
      prev.scoreboardEnabled !== useScoreboard ||
      prev.signupStrategy !== strategy ||
      prevCustom !== nextCustom ||
      prevActiveId !== activeStrategyId;
    const next = {
      ...prev,
      scoreboardEnabled: useScoreboard,
      signupStrategy: strategy,
      customStrategy,
      activeStrategyId,
    };
    window.localStorage.setItem(storageKey, JSON.stringify(next));
    if (notify && changed) {
      window.dispatchEvent(
        new CustomEvent(COMMUNITY_SETTINGS_UPDATED_EVENT, {
          detail: { communityId: targetCommunityId },
        })
      );
    }
  } catch {
    // Ignore storage errors
  }
}

export function parseStrategy(raw: unknown): SignupStrategyPreset {
  if (raw === "fifo" || raw === "members_first" || raw === "custom") {
    return raw;
  }
  return "members_first";
}

export function parseCustomStrategy(raw: unknown): CustomStrategyConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_CUSTOM_STRATEGY };
  }
  const obj = raw as Record<string, unknown>;
  return {
    prioritize_members:
      typeof obj.prioritize_members === "boolean"
        ? obj.prioritize_members
        : DEFAULT_CUSTOM_STRATEGY.prioritize_members,
    prioritize_paid_or_deposit:
      typeof obj.prioritize_paid_or_deposit === "boolean"
        ? obj.prioritize_paid_or_deposit
        : DEFAULT_CUSTOM_STRATEGY.prioritize_paid_or_deposit,
    suggested_enter_main_if_earlier:
      typeof obj.suggested_enter_main_if_earlier === "boolean"
        ? obj.suggested_enter_main_if_earlier
        : DEFAULT_CUSTOM_STRATEGY.suggested_enter_main_if_earlier,
    require_guest_approval:
      typeof obj.require_guest_approval === "boolean"
        ? obj.require_guest_approval
        : DEFAULT_CUSTOM_STRATEGY.require_guest_approval,
    independent_plus_one:
      typeof obj.independent_plus_one === "boolean"
        ? obj.independent_plus_one
        : DEFAULT_CUSTOM_STRATEGY.independent_plus_one,
    wildcard_slots_enabled:
      typeof obj.wildcard_slots_enabled === "boolean"
        ? obj.wildcard_slots_enabled
        : DEFAULT_CUSTOM_STRATEGY.wildcard_slots_enabled,
    promote_order:
      obj.promote_order === "priority" ? "priority" : "fifo",
    overflow_target:
      obj.overflow_target === "suggested" ? "suggested" : "reserve",
  };
}

export function getInitialUseScoreboard(community: UserCommunity): boolean {
  if (typeof community.use_scoreboard === "boolean") {
    return community.use_scoreboard;
  }
  if (
    community.settings &&
    typeof community.settings.use_scoreboard === "boolean"
  ) {
    return community.settings.use_scoreboard;
  }
  return false;
}
