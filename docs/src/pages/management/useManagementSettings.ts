import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  updateCommunitySettings,
  type UserCommunity,
} from "../../features/communities/communities.api";
import {
  DEFAULT_CUSTOM_STRATEGY,
  type CustomStrategySettings,
  type PaymentEnforcementMode,
  type ReserveSkipBehavior,
  type SettingsFormState,
  type SignupStrategyPreset,
} from "./ManagementSettingsPage.types";
import type { PresetSavePayload } from "./ManagementPresetsCard";
import {
  getInitialUseScoreboard,
  parseCustomStrategy,
  parseStrategy,
  resolveAuthToken,
  resolveDefaultPresetUrl,
  syncScoreboardLocalStorage,
} from "./managementSettings.storage";

export interface SavedGroupStrategy {
  id: string;
  name: string;
  customStrategy: CustomStrategySettings;
  memberPriorityEnabled: boolean;
  memberPriorityWindowHours: number;
  signupDeadlineHours: number;
}

interface UseManagementSettingsParams {
  community: UserCommunity;
  communityId: string;
  effectiveBaseUrl?: string;
  token?: string | null;
  isManager: boolean;
}

async function parseJsonSafe(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function parseNonNegativeNumber(raw: unknown, fallback: number): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.max(0, raw);
  }
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return Math.max(0, parsed);
    }
  }
  return fallback;
}

function parsePaymentEnforcement(raw: unknown): PaymentEnforcementMode {
  if (
    raw === "none" ||
    raw === "soft_priority" ||
    raw === "move_to_reserve" ||
    raw === "remove_and_promote"
  ) {
    return raw;
  }
  return "none";
}

function parseReserveSkipBehavior(raw: unknown): ReserveSkipBehavior {
  if (raw === "stay_first" || raw === "move_to_end" || raw === "drop") {
    return raw;
  }
  return "move_to_end";
}

function resolvePresetsCollectionUrl(
  effectiveBaseUrl: string | undefined,
  communityId: string
): string {
  return resolveDefaultPresetUrl(effectiveBaseUrl, communityId).replace(
    /\/default\/?$/,
    ""
  );
}

function resolvePresetItemUrl(
  effectiveBaseUrl: string | undefined,
  communityId: string,
  presetId: string
): string {
  return `${resolvePresetsCollectionUrl(effectiveBaseUrl, communityId)}/${encodeURIComponent(presetId)}`;
}

function getSavedStrategiesStorageKey(communityId: string): string {
  return `squadgame_saved_strategies_${communityId}`;
}

function parseSavedStrategies(raw: unknown): SavedGroupStrategy[] {
  if (!Array.isArray(raw)) return [];
  const result: SavedGroupStrategy[] = [];
  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = typeof rec.id === "string" && rec.id.trim() ? rec.id : null;
    const name =
      typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : null;
    if (!id || !name) continue;
    const customStrategy = parseCustomStrategy(
      rec.customStrategy ?? rec.custom_strategy
    );
    result.push({
      id,
      name,
      customStrategy,
      memberPriorityEnabled:
        typeof (rec.memberPriorityEnabled ?? rec.member_priority_enabled) ===
        "boolean"
          ? Boolean(rec.memberPriorityEnabled ?? rec.member_priority_enabled)
          : customStrategy.prioritize_members,
      memberPriorityWindowHours: parseNonNegativeNumber(
        rec.memberPriorityWindowHours ?? rec.member_priority_window_hours,
        24
      ),
      signupDeadlineHours: parseNonNegativeNumber(
        rec.signupDeadlineHours ?? rec.signup_deadline_hours,
        2
      ),
    });
  }
  return result;
}

function readSavedStrategiesLocalStorage(
  communityId: string
): SavedGroupStrategy[] {
  if (!communityId || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(
      getSavedStrategiesStorageKey(communityId)
    );
    if (!raw) return [];
    return parseSavedStrategies(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

function writeSavedStrategiesLocalStorage(
  communityId: string,
  strategies: SavedGroupStrategy[]
): void {
  if (!communityId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      getSavedStrategiesStorageKey(communityId),
      JSON.stringify(strategies)
    );
  } catch {
    // Игнорируем ошибки квоты/приватного режима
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
    wildcardSlotsDefault: 0,
    wildcardReleaseHours: 6,
    paymentEnforcement: "none",
    paymentDeadlineHours: 12,
    reserveSkipBehavior: "move_to_end",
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
  const [presets, setPresets] = useState<Array<Record<string, unknown>>>([]);
  const [presetsLoading, setPresetsLoading] = useState<boolean>(false);
  const [presetsSaving, setPresetsSaving] = useState<boolean>(false);
  const [savedStrategies, setSavedStrategies] = useState<SavedGroupStrategy[]>(
    () => readSavedStrategiesLocalStorage(communityId)
  );
  const [activeSavedStrategyId, setActiveSavedStrategyId] = useState<
    string | null
  >(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const applyPresetData = (
    data: Record<string, unknown>,
    currentCommunity: UserCommunity
  ) => {
    setPresetRaw(data);
    setPresetId(
      data.id !== undefined && data.id !== null ? String(data.id) : null
    );

    const settingsObj = asRecord(data.settings) ?? {};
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
          : getInitialUseScoreboard(currentCommunity);

    const loadedStrategy = parseStrategy(settingsObj.signup_strategy);
    const loadedCustom = parseCustomStrategy(settingsObj.custom_strategy);

    const remoteStrategies = parseSavedStrategies(settingsObj.saved_strategies);
    const localStrategies = readSavedStrategiesLocalStorage(communityId);
    const mergedStrategies =
      remoteStrategies.length > 0 ? remoteStrategies : localStrategies;
    setSavedStrategies(mergedStrategies);
    writeSavedStrategiesLocalStorage(communityId, mergedStrategies);

    const activeId =
      typeof settingsObj.active_strategy_id === "string"
        ? settingsObj.active_strategy_id
        : null;
    setActiveSavedStrategyId(activeId);

    syncScoreboardLocalStorage(
      communityId,
      loadedUseScoreboard,
      loadedStrategy,
      loadedCustom,
      false,
      activeId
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
      memberPriorityWindowHours: parseNonNegativeNumber(
        settingsObj.member_priority_window_hours,
        24
      ),
      signupDeadlineHours: parseNonNegativeNumber(
        settingsObj.signup_deadline_hours,
        2
      ),
      wildcardSlotsDefault: parseNonNegativeNumber(
        settingsObj.wildcard_slots_default,
        0
      ),
      wildcardReleaseHours: parseNonNegativeNumber(
        settingsObj.wildcard_release_hours,
        6
      ),
      paymentEnforcement: parsePaymentEnforcement(
        settingsObj.payment_enforcement
      ),
      paymentDeadlineHours: parseNonNegativeNumber(
        settingsObj.payment_deadline_hours,
        12
      ),
      reserveSkipBehavior: parseReserveSkipBehavior(
        settingsObj.reserve_skip_behavior
      ),
      auto_reserve: loadedAutoReserve,
      auto_promote_from_reserve: loadedAutoReserve ? loadedAutoPromote : false,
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
  };

  useEffect(() => {
    setPresetId(null);
    setPresetRaw(null);
    setPresets([]);
    setActiveSavedStrategyId(null);
    setSavedStrategies(readSavedStrategiesLocalStorage(communityId));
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
      setPresetsLoading(true);
      setError(null);
      const authToken = resolveAuthToken(token);
      const headers: Record<string, string> = authToken
        ? { Authorization: `Bearer ${authToken}` }
        : {};

      try {
        const [defaultRes, listRes] = await Promise.all([
          fetch(resolveDefaultPresetUrl(effectiveBaseUrl, communityId), {
            headers,
          }),
          fetch(resolvePresetsCollectionUrl(effectiveBaseUrl, communityId), {
            headers,
          }).catch(() => null),
        ]);

        if (cancelled) return;

        let loadedPresets: Array<Record<string, unknown>> = [];
        if (listRes && listRes.ok) {
          const parsedList = await parseJsonSafe(listRes);
          if (Array.isArray(parsedList)) {
            loadedPresets = parsedList
              .map(asRecord)
              .filter((item): item is Record<string, unknown> => item !== null);
          } else {
            const obj = asRecord(parsedList);
            const rawItems = obj?.items ?? obj?.presets;
            if (Array.isArray(rawItems)) {
              loadedPresets = rawItems
                .map(asRecord)
                .filter(
                  (item): item is Record<string, unknown> => item !== null
                );
            }
          }
          setPresets(loadedPresets);
        }

        if (!defaultRes.ok) {
          if (defaultRes.status === 404) {
            const fallbackPreset =
              loadedPresets.find((item) => Boolean(item.is_default)) ??
              loadedPresets[0];
            if (fallbackPreset) {
              applyPresetData(fallbackPreset, community);
            }
            return;
          }
          throw new Error(`Ошибка загрузки настроек (${defaultRes.status})`);
        }

        const data = asRecord(await parseJsonSafe(defaultRes)) ?? {};
        applyPresetData(data, community);
        if (loadedPresets.length === 0 && Object.keys(data).length > 0) {
          setPresets([data]);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Не удалось загрузить настройки"
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setPresetsLoading(false);
        }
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

  const saveStrategyToGroup = (name: string): SavedGroupStrategy | null => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Введите название стратегии");
      return null;
    }
    setError(null);
    const id = `strategy_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const entry: SavedGroupStrategy = {
      id,
      name: trimmed,
      customStrategy: { ...form.customStrategy },
      memberPriorityEnabled: form.customStrategy.prioritize_members,
      memberPriorityWindowHours: form.memberPriorityWindowHours,
      signupDeadlineHours: form.signupDeadlineHours,
    };
    const next = [...savedStrategies, entry];
    setSavedStrategies(next);
    setActiveSavedStrategyId(id);
    writeSavedStrategiesLocalStorage(communityId, next);
    setForm((prev) => ({
      ...prev,
      signupStrategy: "custom",
      memberPriorityEnabled: prev.customStrategy.prioritize_members,
    }));
    setSavedMessage(`Стратегия «${trimmed}» сохранена`);
    return entry;
  };

  const applySavedStrategy = (strategyId: string) => {
    const found = savedStrategies.find((item) => item.id === strategyId);
    if (!found) return;
    setError(null);
    setActiveSavedStrategyId(found.id);
    setForm((prev) => ({
      ...prev,
      signupStrategy: "custom",
      customStrategy: { ...found.customStrategy },
      memberPriorityEnabled: found.customStrategy.prioritize_members,
      memberPriorityWindowHours: found.memberPriorityWindowHours,
      signupDeadlineHours: found.signupDeadlineHours,
    }));
    setSavedMessage(`Применена стратегия «${found.name}»`);
  };

  const selectPreset = (preset: Record<string, unknown>) => {
    setError(null);
    setSavedMessage(null);
    applyPresetData(preset, community);
  };

  const buildMergedSettings = (basePreset: Record<string, unknown>) => {
    const effectiveAutoPromote =
      form.auto_reserve && form.auto_promote_from_reserve;
    const effectiveMemberPriority =
      form.signupStrategy === "fifo"
        ? false
        : form.signupStrategy === "members_first"
          ? true
          : form.customStrategy.prioritize_members;

    return {
      ...(asRecord(basePreset.settings) ?? {}),
      signup_strategy: form.signupStrategy,
      custom_strategy: form.customStrategy,
      saved_strategies: savedStrategies,
      active_strategy_id: activeSavedStrategyId,
      member_priority_enabled: effectiveMemberPriority,
      member_priority_window_hours: form.memberPriorityWindowHours,
      signup_deadline_hours: form.signupDeadlineHours,
      wildcard_slots_default: form.wildcardSlotsDefault,
      wildcard_release_hours: form.wildcardReleaseHours,
      payment_enforcement: form.paymentEnforcement,
      payment_deadline_hours: form.paymentDeadlineHours,
      reserve_skip_behavior: form.reserveSkipBehavior,
      auto_reserve: form.auto_reserve,
      auto_promote_from_reserve: effectiveAutoPromote,
      use_scoreboard: form.use_scoreboard,
      update_score_from_actions: form.update_score_from_actions,
      trueskill_include_substitutes: form.trueskill_include_substitutes,
      restrict_visibility_to_members: form.restrict_visibility_to_members,
    };
  };

  const savePreset = async (payload: PresetSavePayload) => {
    if (!communityId || presetsSaving || !isManager) return;

    const authToken = resolveAuthToken(token);
    if (!authToken) {
      setError("Отсутствует токен авторизации для сохранения предустановки");
      return;
    }

    setPresetsSaving(true);
    setError(null);
    setSavedMessage(null);

    try {
      const existing =
        presets.find(
          (item) => payload.id && String(item.id) === String(payload.id)
        ) ??
        (presetRaw && payload.id && String(presetRaw.id) === String(payload.id)
          ? presetRaw
          : {});

      const presetBody = {
        ...existing,
        id: payload.id,
        community_id: communityId,
        name: payload.name,
        venue_id: payload.venue_id,
        default_venue_id: payload.venue_id,
        game_day_weekday: payload.game_day_weekday,
        default_player_limit: payload.default_player_limit,
        default_entry_fee: payload.default_entry_fee,
        default_start_time: payload.default_start_time,
        default_end_time: payload.default_end_time,
        organizer_name: payload.organizer_name,
        payment_details: payload.payment_details,
        use_scoreboard: form.use_scoreboard,
        settings: buildMergedSettings(existing),
        is_default: payload.is_default,
      };

      const isUpdate = Boolean(payload.id);
      const url = isUpdate
        ? resolvePresetItemUrl(effectiveBaseUrl, communityId, String(payload.id))
        : resolvePresetsCollectionUrl(effectiveBaseUrl, communityId);

      const res = await fetch(url, {
        method: isUpdate ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(presetBody),
      });
      if (!res.ok) {
        throw new Error(`Ошибка сохранения предустановки (${res.status})`);
      }

      const saved = asRecord(await parseJsonSafe(res)) ?? presetBody;
      const savedId =
        saved.id !== undefined && saved.id !== null
          ? String(saved.id)
          : payload.id;
      const normalizedSaved = {
        ...saved,
        id: savedId ?? saved.id,
        venue_id: saved.venue_id ?? saved.default_venue_id ?? payload.venue_id,
        default_venue_id:
          saved.default_venue_id ?? saved.venue_id ?? payload.venue_id,
      };

      setPresets((prev) => {
        const mapped = prev.map((item) => {
          if (savedId && String(item.id) === String(savedId)) {
            return normalizedSaved;
          }
          if (payload.is_default) {
            return { ...item, is_default: false };
          }
          return item;
        });
        const exists = savedId
          ? prev.some((item) => String(item.id) === String(savedId))
          : false;
        return exists ? mapped : [...mapped, normalizedSaved];
      });

      setPresetRaw(normalizedSaved);
      setPresetId(savedId ?? null);
      syncScoreboardLocalStorage(
        communityId,
        form.use_scoreboard,
        form.signupStrategy,
        form.customStrategy,
        true,
        activeSavedStrategyId
      );

      try {
        await queryClient.invalidateQueries({ queryKey: ["communities"] });
      } catch {
        // Предустановка уже сохранена
      }
      setSavedMessage("Предустановка сохранена");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Не удалось сохранить предустановку"
      );
    } finally {
      setPresetsSaving(false);
    }
  };

  const deletePreset = async (targetPresetId: string) => {
    if (!communityId || presetsSaving || !isManager || !targetPresetId) return;

    const authToken = resolveAuthToken(token);
    if (!authToken) {
      setError("Отсутствует токен авторизации для удаления предустановки");
      return;
    }

    setPresetsSaving(true);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch(
        resolvePresetItemUrl(effectiveBaseUrl, communityId, targetPresetId),
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
        }
      );
      if (!res.ok) {
        throw new Error(`Ошибка удаления предустановки (${res.status})`);
      }

      const remaining = presets.filter(
        (item) => String(item.id) !== String(targetPresetId)
      );
      setPresets(remaining);

      if (presetId !== null && String(presetId) === String(targetPresetId)) {
        const nextPreset =
          remaining.find((item) => Boolean(item.is_default)) ??
          remaining[0] ??
          null;
        if (nextPreset) {
          applyPresetData(nextPreset, community);
        } else {
          setPresetRaw(null);
          setPresetId(null);
        }
      }

      try {
        await queryClient.invalidateQueries({ queryKey: ["communities"] });
      } catch {
        // Предустановка уже удалена
      }
      setSavedMessage("Предустановка удалена");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не удалось удалить предустановку"
      );
    } finally {
      setPresetsSaving(false);
    }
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
        presetId ??
        (basePreset.id !== undefined && basePreset.id !== null
          ? String(basePreset.id)
          : null);
      const mergedSettings = buildMergedSettings(basePreset);
      const resolvedVenueId =
        basePreset.venue_id ?? basePreset.default_venue_id ?? null;

      const presetPayload = {
        id: resolvedPresetId,
        community_id: communityId,
        name:
          typeof basePreset.name === "string"
            ? basePreset.name
            : "Основной пресет",
        venue_id: resolvedVenueId,
        default_venue_id: resolvedVenueId,
        default_player_limit: Number(basePreset.default_player_limit ?? 18),
        default_entry_fee: Number(basePreset.default_entry_fee ?? 0),
        default_start_time: String(basePreset.default_start_time ?? "19:00"),
        default_end_time: String(basePreset.default_end_time ?? "22:00"),
        game_day_weekday: basePreset.game_day_weekday ?? null,
        organizer_name: String(basePreset.organizer_name ?? ""),
        payment_details: String(basePreset.payment_details ?? ""),
        use_scoreboard: form.use_scoreboard,
        settings: mergedSettings,
        is_default:
          typeof basePreset.is_default === "boolean"
            ? basePreset.is_default
            : true,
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

      const savedPreset = asRecord(await parseJsonSafe(presetRes)) ?? {};
      const resolvedSavedId =
        savedPreset.id !== undefined && savedPreset.id !== null
          ? String(savedPreset.id)
          : resolvedPresetId;
      if (resolvedSavedId) {
        setPresetId(resolvedSavedId);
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
          ...(asRecord(savedPreset.settings) ?? {}),
          use_scoreboard: form.use_scoreboard,
        },
      };

      setPresetRaw(mergedSaved);
      setPresets((prev) => {
        if (!resolvedSavedId) return prev;
        const exists = prev.some(
          (item) => String(item.id) === String(resolvedSavedId)
        );
        if (!exists) return [...prev, mergedSaved];
        return prev.map((item) =>
          String(item.id) === String(resolvedSavedId) ? mergedSaved : item
        );
      });

      syncScoreboardLocalStorage(
        communityId,
        form.use_scoreboard,
        form.signupStrategy,
        form.customStrategy,
        true,
        activeSavedStrategyId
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
    presetId,
    presetRaw,
    presets,
    presetsLoading,
    presetsSaving,
    savedStrategies,
    activeSavedStrategyId,
    loading,
    saving,
    error,
    savedMessage,
    handleStrategySelect,
    handleAutoReserveChange,
    selectPreset,
    savePreset,
    deletePreset,
    saveStrategyToGroup,
    applySavedStrategy,
    saveSettings,
  };
}
