import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  updateCommunitySettings,
  type UserCommunity,
} from "../../features/communities/communities.api";
import {
  DEFAULT_CUSTOM_STRATEGY,
  type SettingsFormState,
  type SignupStrategyPreset,
} from "./ManagementSettingsPage.types";
import {
  getInitialUseScoreboard,
  parseCustomStrategy,
  parseStrategy,
  resolveAuthToken,
  resolveDefaultPresetUrl,
  syncScoreboardLocalStorage,
} from "./managementSettings.storage";

interface UseManagementSettingsParams {
  community: UserCommunity;
  communityId: string;
  effectiveBaseUrl?: string;
  token?: string | null;
  isManager: boolean;
}

async function parseJsonObjectSafe(
  res: Response
): Promise<Record<string, unknown>> {
  const text = await res.text();
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

export function useManagementSettings({
  community,
  communityId,
  effectiveBaseUrl,
  token,
  isManager,
}: UseManagementSettingsParams) {
  const queryClient = useQueryClient();

  const [form, setForm] = useState<SettingsFormState>(() => ({
    signupStrategy: "members_first",
    customStrategy: { ...DEFAULT_CUSTOM_STRATEGY },
    memberPriorityEnabled: true,
    memberPriorityWindowHours: 24,
    signupDeadlineHours: 2,
    auto_reserve: true,
    auto_promote_from_reserve: true,
    use_scoreboard: getInitialUseScoreboard(community),
    update_score_from_actions: false,
    trueskill_include_substitutes: true,
    restrict_visibility_to_members: false,
  }));

  const [presetId, setPresetId] = useState<string | null>(null);
  const [presetRaw, setPresetRaw] = useState<Record<string, unknown> | null>(
    null
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    setPresetId(null);
    setPresetRaw(null);
    setError(null);
    setSavedMessage(null);
    setForm((prev) => ({
      ...prev,
      use_scoreboard: getInitialUseScoreboard(community),
    }));
  }, [communityId, community.use_scoreboard, community.settings?.use_scoreboard]);

  useEffect(() => {
    if (!communityId) return;
    let cancelled = false;

    const loadSettings = async () => {
      setLoading(true);
      setError(null);
      try {
        const authToken = resolveAuthToken(token);
        const res = await fetch(
          resolveDefaultPresetUrl(effectiveBaseUrl, communityId),
          {
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
          }
        );
        if (!res.ok) {
          if (res.status === 404) return;
          throw new Error(`Ошибка загрузки настроек (${res.status})`);
        }
        const data = await parseJsonObjectSafe(res);
        if (cancelled) return;

        setPresetRaw(data);
        setPresetId(typeof data.id === "string" ? data.id : null);
        const settingsObj =
          data.settings && typeof data.settings === "object"
            ? (data.settings as Record<string, unknown>)
            : {};

        const loadedAutoReserve =
          typeof settingsObj.auto_reserve === "boolean"
            ? settingsObj.auto_reserve
            : true;
        const loadedAutoPromote =
          typeof settingsObj.auto_promote_from_reserve === "boolean"
            ? settingsObj.auto_promote_from_reserve
            : true;
        const loadedUseScoreboard =
          typeof data.use_scoreboard === "boolean"
            ? data.use_scoreboard
            : typeof settingsObj.use_scoreboard === "boolean"
              ? settingsObj.use_scoreboard
              : getInitialUseScoreboard(community);

        const loadedStrategy = parseStrategy(settingsObj.signup_strategy);
        const loadedCustom = parseCustomStrategy(settingsObj.custom_strategy);

        syncScoreboardLocalStorage(
          communityId,
          loadedUseScoreboard,
          loadedStrategy,
          loadedCustom,
          false
        );

        setForm({
          signupStrategy: loadedStrategy,
          customStrategy: loadedCustom,
          memberPriorityEnabled:
            loadedStrategy === "fifo"
              ? false
              : typeof settingsObj.member_priority_enabled === "boolean"
                ? settingsObj.member_priority_enabled
                : true,
          memberPriorityWindowHours:
            typeof settingsObj.member_priority_window_hours === "number" &&
            Number.isFinite(settingsObj.member_priority_window_hours)
              ? settingsObj.member_priority_window_hours
              : 24,
          signupDeadlineHours:
            typeof settingsObj.signup_deadline_hours === "number" &&
            Number.isFinite(settingsObj.signup_deadline_hours)
              ? settingsObj.signup_deadline_hours
              : 2,
          auto_reserve: loadedAutoReserve,
          auto_promote_from_reserve: loadedAutoReserve
            ? loadedAutoPromote
            : false,
          use_scoreboard: loadedUseScoreboard,
          update_score_from_actions:
            typeof settingsObj.update_score_from_actions === "boolean"
              ? settingsObj.update_score_from_actions
              : false,
          trueskill_include_substitutes:
            typeof settingsObj.trueskill_include_substitutes === "boolean"
              ? settingsObj.trueskill_include_substitutes
              : true,
          restrict_visibility_to_members:
            typeof settingsObj.restrict_visibility_to_members === "boolean"
              ? settingsObj.restrict_visibility_to_members
              : false,
        });
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Не удалось загрузить настройки"
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadSettings();
    return () => {
      cancelled = true;
    };
  }, [effectiveBaseUrl, communityId, token]);

  const handleStrategySelect = (strategy: SignupStrategyPreset) => {
    setForm((prev) => ({
      ...prev,
      signupStrategy: strategy,
      memberPriorityEnabled:
        strategy === "fifo"
          ? false
          : strategy === "members_first"
            ? true
            : prev.customStrategy.prioritize_members,
      customStrategy:
        strategy === "fifo"
          ? {
              ...prev.customStrategy,
              prioritize_members: false,
              suggested_enter_main_if_earlier: true,
            }
          : strategy === "members_first"
            ? {
                ...prev.customStrategy,
                prioritize_members: true,
                suggested_enter_main_if_earlier: false,
              }
            : prev.customStrategy,
    }));
  };

  const handleAutoReserveChange = (enabled: boolean) => {
    setForm((prev) => ({
      ...prev,
      auto_reserve: enabled,
      auto_promote_from_reserve: enabled ? prev.auto_promote_from_reserve : false,
    }));
  };

  const saveSettings = async () => {
    if (!communityId || saving || !isManager) return;

    setSaving(true);
    setError(null);
    setSavedMessage(null);

    const authToken = resolveAuthToken(token);
    if (!authToken) {
      setSaving(false);
      setError("Отсутствует токен авторизации для сохранения настроек");
      return;
    }

    try {
      const basePreset = presetRaw ?? {};
      const resolvedPresetId =
        presetId ?? (typeof basePreset.id === "string" ? basePreset.id : null);
      const effectiveAutoPromote =
        form.auto_reserve && form.auto_promote_from_reserve;
      const effectiveMemberPriority =
        form.signupStrategy === "fifo"
          ? false
          : form.signupStrategy === "members_first"
            ? true
            : form.customStrategy.prioritize_members;

      const mergedSettings = {
        ...(typeof basePreset.settings === "object" &&
        basePreset.settings !== null
          ? (basePreset.settings as Record<string, unknown>)
          : {}),
        signup_strategy: form.signupStrategy,
        custom_strategy: form.customStrategy,
        member_priority_enabled: effectiveMemberPriority,
        member_priority_window_hours: form.memberPriorityWindowHours,
        signup_deadline_hours: form.signupDeadlineHours,
        auto_reserve: form.auto_reserve,
        auto_promote_from_reserve: effectiveAutoPromote,
        use_scoreboard: form.use_scoreboard,
        update_score_from_actions: form.update_score_from_actions,
        trueskill_include_substitutes: form.trueskill_include_substitutes,
        restrict_visibility_to_members: form.restrict_visibility_to_members,
      };

      const presetPayload = {
        id: resolvedPresetId,
        community_id: communityId,
        name:
          typeof basePreset.name === "string"
            ? basePreset.name
            : "Основной пресет",
        default_player_limit: Number(basePreset.default_player_limit ?? 18),
        default_entry_fee: Number(basePreset.default_entry_fee ?? 0),
        default_start_time: String(basePreset.default_start_time ?? "19:00"),
        default_end_time: String(basePreset.default_end_time ?? "22:00"),
        game_day_weekday: basePreset.game_day_weekday ?? null,
        organizer_name: String(basePreset.organizer_name ?? ""),
        payment_details: String(basePreset.payment_details ?? ""),
        use_scoreboard: form.use_scoreboard,
        settings: mergedSettings,
        is_default: true,
      };

      const presetRes = await fetch(
        resolveDefaultPresetUrl(effectiveBaseUrl, communityId),
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify(presetPayload),
        }
      );
      if (!presetRes.ok) {
        throw new Error(`Ошибка сохранения настроек (${presetRes.status})`);
      }

      const savedPreset = await parseJsonObjectSafe(presetRes);
      if (typeof savedPreset.id === "string") {
        setPresetId(savedPreset.id);
      }

      await updateCommunitySettings(
        communityId,
        { use_scoreboard: form.use_scoreboard },
        authToken,
        { apiBaseUrl: effectiveBaseUrl }
      ).catch((err: unknown) => {
        const status =
          err && typeof err === "object" && "status" in err
            ? (err as { status?: unknown }).status
            : undefined;
        if (status !== 404 && status !== 405) {
          throw err;
        }
      });

      const mergedSaved = {
        ...presetPayload,
        ...savedPreset,
        use_scoreboard: form.use_scoreboard,
        settings: {
          ...mergedSettings,
          ...(typeof savedPreset.settings === "object" &&
          savedPreset.settings !== null
            ? (savedPreset.settings as Record<string, unknown>)
            : {}),
          use_scoreboard: form.use_scoreboard,
        },
      };

      setPresetRaw(mergedSaved);
      syncScoreboardLocalStorage(
        communityId,
        form.use_scoreboard,
        form.signupStrategy,
        form.customStrategy,
        true
      );
      try {
        await queryClient.invalidateQueries({ queryKey: ["communities"] });
      } catch {
        // Настройки уже сохранены
      }
      setSavedMessage("Настройки успешно сохранены");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не удалось сохранить настройки"
      );
    } finally {
      setSaving(false);
    }
  };

  return {
    form,
    setForm,
    loading,
    saving,
    error,
    savedMessage,
    handleStrategySelect,
    handleAutoReserveChange,
    saveSettings,
  };
}
