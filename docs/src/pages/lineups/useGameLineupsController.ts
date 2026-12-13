import { useCallback, useEffect, useMemo, useState } from "react";
import type React from "react";
import { getSessionToken } from "../../features/auth/session-store";
import {
  fetchMatchWorkspace,
  saveGameRosters,
} from "../../features/match-tracker/match-tracker.api";
import { apiRequest } from "../../shared/api/http-client";
import {
  DEFAULT_LINEUP_TEAMS,
  buildFallbackBalanceVariants,
  extractRows,
  isUuid,
  type BalanceVariant,
  type LineupTeam,
  type MatchLineupPlayer,
  type MatchLineupTeam,
  type SignupPlayer,
} from "./lineups.utils";

export interface UseGameLineupsControllerParams {
  gameId: string;
  communityId: string;
  apiBaseUrl?: string;
  token?: string;
  initialTeams?: LineupTeam[];
  onLineupsChange?: (payload: {
    teams: LineupTeam[];
    matchTeams: MatchLineupTeam[];
    matchPlayers: MatchLineupPlayer[];
  }) => void;
}

const EXCLUDED_SIGNUP_STATUSES = new Set([
  "reserve",
  "резерв",
  "cancelled",
  "canceled",
  "отменён",
  "отменен",
]);

function isExcludedSignupStatus(rawStatus: unknown): boolean {
  const normalized = String(rawStatus ?? "").trim().toLowerCase();
  return normalized ? EXCLUDED_SIGNUP_STATUSES.has(normalized) : false;
}

function sortPlayersAlphabetically(players: SignupPlayer[]): SignupPlayer[] {
  return [...players].sort((a, b) =>
    a.name.localeCompare(b.name, "ru", { sensitivity: "base" })
  );
}

function limitBalanceVariantsPerTeam(
  variants: BalanceVariant[],
  maxPerTeam: number
): BalanceVariant[] {
  if (!Number.isFinite(maxPerTeam) || maxPerTeam <= 0) return variants;
  return variants.map((variant) => ({
    ...variant,
    teams: variant.teams.map((teamIds) => teamIds.slice(0, maxPerTeam)),
  }));
}

export function useGameLineupsController({
  gameId,
  communityId,
  apiBaseUrl = "",
  token,
  initialTeams,
  onLineupsChange,
}: UseGameLineupsControllerParams) {
  const [signedUpPlayers, setSignedUpPlayers] = useState<SignupPlayer[]>([]);
  const [teams, setTeams] = useState<LineupTeam[]>(() =>
    initialTeams && initialTeams.length > 0 ? initialTeams : DEFAULT_LINEUP_TEAMS
  );
  const [newTeamName, setNewTeamName] = useState<string>("");
  const [isNewTeamOpen, setIsNewTeamOpen] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [isParticipantsModalOpen, setIsParticipantsModalOpen] =
    useState<boolean>(false);
  const [participantSearch, setParticipantSearch] = useState<string>("");
  const [targetTeamForQuickAdd, setTargetTeamForQuickAdd] =
    useState<string>("");

  const [isAutoSplitConfigOpen, setIsAutoSplitConfigOpen] =
    useState<boolean>(false);
  const [autoTeamCountInput, setAutoTeamCountInput] = useState<string>("2");
  const [autoPlayersPerTeamInput, setAutoPlayersPerTeamInput] =
    useState<string>("6");

  const [balanceVariants, setBalanceVariants] = useState<BalanceVariant[]>([]);
  const [selectedBalanceVariant, setSelectedBalanceVariant] = useState<number>(0);
  const [isBalanceModalOpen, setIsBalanceModalOpen] = useState<boolean>(false);
  const [isBalancing, setIsBalancing] = useState<boolean>(false);
  const [balanceError, setBalanceError] = useState<string | null>(null);

  const [pickerTeamId, setPickerTeamId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const effectiveToken = token?.trim() || getSessionToken() || undefined;

  useEffect(() => {
    if (!targetTeamForQuickAdd && teams.length > 0) {
      setTargetTeamForQuickAdd(teams[0].id);
    } else if (
      targetTeamForQuickAdd &&
      !teams.some((t) => t.id === targetTeamForQuickAdd)
    ) {
      setTargetTeamForQuickAdd(teams[0]?.id ?? "");
    }
  }, [teams, targetTeamForQuickAdd]);

  useEffect(() => {
    if (
      !isBalanceModalOpen &&
      !isParticipantsModalOpen &&
      !isAutoSplitConfigOpen
    ) {
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsBalanceModalOpen(false);
        setIsParticipantsModalOpen(false);
        setIsAutoSplitConfigOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isBalanceModalOpen, isParticipantsModalOpen, isAutoSplitConfigOpen]);

  useEffect(() => {
    let cancelled = false;
    const loadSignupsAndWorkspace = async () => {
      try {
        const [signupsRes, rosterRes, wsRes] = await Promise.allSettled([
          apiRequest<unknown>(`/games/${gameId}/signups`, {
            method: "GET",
            apiBaseUrl,
            token: effectiveToken,
          }),
          communityId
            ? apiRequest<unknown>(`/communities/${communityId}/participants`, {
                method: "GET",
                apiBaseUrl,
                token: effectiveToken,
              })
            : Promise.resolve(null),
          fetchMatchWorkspace(gameId, { apiBaseUrl, token: effectiveToken }),
        ]);

        if (cancelled) return;

        const rosterMap = new Map<
          string,
          { name: string; username?: string | null }
        >();
        if (rosterRes.status === "fulfilled" && rosterRes.value) {
          const rosterRows = extractRows(rosterRes.value, [
            "items",
            "participants",
            "players",
          ]);
          for (const row of rosterRows) {
            const pid = String(row.player_id ?? row.id ?? "");
            if (!pid) continue;
            const name = String(
              row.player_name ??
                row.name ??
                row.display_name ??
                row.first_name ??
                ""
            ).trim();
            const username = (row.telegram_username ?? row.username ?? null) as
              | string
              | null;
            if (name || username) {
              rosterMap.set(pid, {
                name: name || username || pid.slice(0, 8),
                username,
              });
            }
          }
        }

        const ws = wsRes.status === "fulfilled" ? wsRes.value : null;
        if (ws) {
          for (const s of ws.signups ?? []) {
            if (!s.player_id || isExcludedSignupStatus(s.signup_status)) {
              continue;
            }
            if (!rosterMap.has(s.player_id)) {
              rosterMap.set(s.player_id, {
                name: s.name || s.telegram_username || s.player_id.slice(0, 8),
                username: s.telegram_username ?? null,
              });
            }
          }
        }

        if (signupsRes.status === "fulfilled") {
          const signupRows = extractRows(signupsRes.value, ["items", "signups"]);
          const activeSignups = signupRows.filter(
            (raw) =>
              !isExcludedSignupStatus(
                raw.signup_status ?? raw.status ?? raw.entry_status
              )
          );
          const mappedPlayers = activeSignups.map((raw, idx) => {
            const pid = String(raw.player_id ?? raw.playerId ?? raw.id ?? idx);
            const fromRoster = rosterMap.get(pid);
            const directName = String(
              raw.player_name ?? raw.name ?? ""
            ).trim();
            const directUsername = (raw.telegram_username ??
              raw.username ??
              fromRoster?.username ??
              null) as string | null;

            return {
              id: pid,
              name:
                directName ||
                fromRoster?.name ||
                directUsername ||
                `Игрок ${idx + 1}`,
              username: directUsername,
            };
          });
          setSignedUpPlayers(sortPlayersAlphabetically(mappedPlayers));
        } else if (ws && (ws.signups ?? []).length > 0) {
          const activeWsSignups = ws.signups.filter(
            (s) => !isExcludedSignupStatus(s.signup_status)
          );
          setSignedUpPlayers(
            sortPlayersAlphabetically(
              activeWsSignups.map((s) => ({
                id: s.player_id,
                name: s.name,
                username: s.telegram_username ?? null,
              }))
            )
          );
        }

        if (ws && ws.teams.length > 0) {
          setTeams(
            ws.teams.map((t) => ({
              id: t.id,
              name: t.name,
              playerIds: t.player_ids,
            }))
          );
        }
      } catch {
        // Ошибка загрузки данных
      }
    };
    void loadSignupsAndWorkspace();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, communityId, effectiveToken, gameId]);

  const notifyLineupsChange = useCallback(
    (nextTeams: LineupTeam[], roster: SignupPlayer[]) => {
      if (!onLineupsChange) return;
      const playerById = new Map(roster.map((p) => [p.id, p]));
      const matchTeams: MatchLineupTeam[] = nextTeams.map((t) => ({
        id: t.id,
        name: t.name.trim() || "Команда",
      }));
      const matchPlayers: MatchLineupPlayer[] = [];
      for (const team of nextTeams) {
        for (const pid of team.playerIds) {
          const found = playerById.get(pid);
          matchPlayers.push({
            id: pid,
            name: found?.name ?? pid,
            username: found?.username ?? null,
            teamId: team.id,
          });
        }
      }
      onLineupsChange({
        teams: nextTeams,
        matchTeams,
        matchPlayers,
      });
    },
    [onLineupsChange]
  );

  const persistRosters = useCallback(
    async (nextTeams: LineupTeam[]): Promise<boolean> => {
      setIsSaving(true);
      setErrorMessage(null);
      setStatusMessage(null);
      try {
        const saved = await saveGameRosters(
          gameId,
          nextTeams.map((t) => ({
            id: isUuid(t.id) ? t.id : undefined,
            name: t.name.trim() || "Команда",
            player_ids: t.playerIds.filter((pid) => isUuid(pid)),
          })),
          { apiBaseUrl, token: effectiveToken }
        );
        const normalized: LineupTeam[] = saved.map((s) => ({
          id: s.id,
          name: s.name,
          playerIds: s.player_ids,
        }));
        setTeams(normalized);
        notifyLineupsChange(normalized, signedUpPlayers);
        setStatusMessage("Составы сохранены");
        return true;
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : "Не удалось сохранить составы"
        );
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [apiBaseUrl, effectiveToken, gameId, notifyLineupsChange, signedUpPlayers]
  );

  const openAutoSplitModal = useCallback(() => {
    if (signedUpPlayers.length < 2) {
      setBalanceError("Нужно минимум 2 игрока (без учёта резерва)");
      return;
    }
    setBalanceError(null);
    const defaultTeamsCount = Math.max(2, teams.length || 2);
    const defaultPerTeam = Math.max(
      1,
      Math.ceil(signedUpPlayers.length / defaultTeamsCount)
    );
    setAutoTeamCountInput(String(defaultTeamsCount));
    setAutoPlayersPerTeamInput(String(defaultPerTeam));
    setIsAutoSplitConfigOpen(true);
  }, [signedUpPlayers.length, teams.length]);

  const runBalanceWithConfig = useCallback(
    async (targetTeamCount: number, playersPerTeam: number) => {
      if (
        signedUpPlayers.length < 2 ||
        targetTeamCount < 2 ||
        playersPerTeam < 1
      ) {
        setBalanceError(
          "Укажите корректные значения: минимум 2 команды и от 1 игрока в команде"
        );
        return;
      }

      const resizedTeams: LineupTeam[] = Array.from(
        { length: targetTeamCount },
        (_, idx) => {
          const existing = teams[idx];
          if (existing) {
            return {
              ...existing,
              playerIds: existing.playerIds.slice(0, playersPerTeam),
            };
          }
          return {
            id: `draft-${crypto.randomUUID()}`,
            name: `Команда ${idx + 1}`,
            playerIds: [],
          };
        }
      );

      setTeams(resizedTeams);
      notifyLineupsChange(resizedTeams, signedUpPlayers);
      setIsAutoSplitConfigOpen(false);
      setIsBalancing(true);
      setBalanceError(null);

      const candidatePool = signedUpPlayers
        .slice(0, targetTeamCount * playersPerTeam)
        .map((p) => p.id);

      try {
        const res = await apiRequest<{ variants?: BalanceVariant[] }>(
          `/games/${gameId}/lineups/balance`,
          {
            method: "POST",
            apiBaseUrl,
            token: effectiveToken,
            body: {
              player_ids: candidatePool,
              team_count: targetTeamCount,
              players_per_team: playersPerTeam,
              max_variants: 5,
            },
          }
        );

        const rawCandidates =
          Array.isArray(res?.variants) && res.variants.length > 0
            ? res.variants.slice(0, 5)
            : buildFallbackBalanceVariants(
                candidatePool,
                targetTeamCount,
                playersPerTeam
              );

        const candidates = limitBalanceVariantsPerTeam(
          rawCandidates,
          playersPerTeam
        );

        if (candidates.length === 0) {
          setBalanceError("Не удалось сформировать варианты деления");
          return;
        }

        setBalanceVariants(candidates);
        setSelectedBalanceVariant(0);
        setIsBalanceModalOpen(true);
      } catch {
        const fallback = limitBalanceVariantsPerTeam(
          buildFallbackBalanceVariants(
            candidatePool,
            targetTeamCount,
            playersPerTeam
          ),
          playersPerTeam
        );
        if (fallback.length > 0) {
          setBalanceVariants(fallback);
          setSelectedBalanceVariant(0);
          setIsBalanceModalOpen(true);
        } else {
          setBalanceError("Ошибка при автоделении составов");
        }
      } finally {
        setIsBalancing(false);
      }
    },
    [
      apiBaseUrl,
      effectiveToken,
      gameId,
      notifyLineupsChange,
      signedUpPlayers,
      teams,
    ]
  );

  const applyBalanceVariant = useCallback(
    async (variantIndex: number) => {
      const chosen = balanceVariants[variantIndex];
      if (!chosen) return;

      const assigned = new Set<string>();
      const nextTeams = teams.map((team, idx) => {
        const uniqueForTeam: string[] = [];
        for (const pid of chosen.teams[idx] ?? []) {
          if (!assigned.has(pid)) {
            assigned.add(pid);
            uniqueForTeam.push(pid);
          }
        }
        return {
          ...team,
          playerIds: uniqueForTeam,
        };
      });

      setSelectedBalanceVariant(variantIndex);
      setTeams(nextTeams);
      setIsBalanceModalOpen(false);
      notifyLineupsChange(nextTeams, signedUpPlayers);
      await persistRosters(nextTeams);
    },
    [balanceVariants, notifyLineupsChange, persistRosters, signedUpPlayers, teams]
  );

  const toggleNewTeamForm = useCallback(() => {
    setIsNewTeamOpen((prev) => !prev);
  }, []);

  const handleAddTeam = useCallback(() => {
    const trimmed = newTeamName.trim() || `Команда ${teams.length + 1}`;
    const created: LineupTeam = {
      id: `draft-${crypto.randomUUID()}`,
      name: trimmed,
      playerIds: [],
    };
    const next = [...teams, created];
    setTeams(next);
    setNewTeamName("");
    setIsNewTeamOpen(false);
    notifyLineupsChange(next, signedUpPlayers);
  }, [newTeamName, notifyLineupsChange, signedUpPlayers, teams]);

  const handleNewTeamKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleAddTeam();
      }
    },
    [handleAddTeam]
  );

  const handleRenameTeam = useCallback(
    (teamId: string, nextName: string) => {
      const next = teams.map((t) =>
        t.id === teamId ? { ...t, name: nextName } : t
      );
      setTeams(next);
      notifyLineupsChange(next, signedUpPlayers);
    },
    [notifyLineupsChange, signedUpPlayers, teams]
  );

  const handleRemoveTeam = useCallback(
    (teamId: string) => {
      if (teams.length <= 1) return;
      const next = teams.filter((t) => t.id !== teamId);
      setTeams(next);
      if (pickerTeamId === teamId) {
        setPickerTeamId(null);
        setSelectedIds([]);
      }
      notifyLineupsChange(next, signedUpPlayers);
    },
    [notifyLineupsChange, pickerTeamId, signedUpPlayers, teams]
  );

  const openAddPlayersModal = useCallback((team: LineupTeam) => {
    setPickerTeamId(team.id);
    setSelectedIds([...team.playerIds]);
  }, []);

  const closeAddPlayersModal = useCallback(() => {
    setPickerTeamId(null);
  }, []);

  const togglePlayerSelection = useCallback((playerId: string) => {
    setSelectedIds((prev) =>
      prev.includes(playerId)
        ? prev.filter((id) => id !== playerId)
        : [...prev, playerId]
    );
  }, []);

  const confirmAddPlayers = useCallback(async () => {
    if (!pickerTeamId) return;
    const uniqueSelected = Array.from(new Set(selectedIds));
    const selectedSet = new Set(uniqueSelected);
    const next = teams.map((t) => {
      if (t.id === pickerTeamId) {
        return { ...t, playerIds: uniqueSelected };
      }
      return {
        ...t,
        playerIds: t.playerIds.filter((pid) => !selectedSet.has(pid)),
      };
    });
    setTeams(next);
    setPickerTeamId(null);
    setSelectedIds([]);
    notifyLineupsChange(next, signedUpPlayers);
    await persistRosters(next);
  }, [
    notifyLineupsChange,
    persistRosters,
    pickerTeamId,
    selectedIds,
    signedUpPlayers,
    teams,
  ]);

  const handleQuickAssignPlayer = useCallback(
    async (playerId: string, teamId: string) => {
      if (!teamId) return;
      const next = teams.map((t) => {
        const withoutPlayer = t.playerIds.filter((id) => id !== playerId);
        if (t.id === teamId) {
          return { ...t, playerIds: [...withoutPlayer, playerId] };
        }
        return { ...t, playerIds: withoutPlayer };
      });
      setTeams(next);
      notifyLineupsChange(next, signedUpPlayers);
      await persistRosters(next);
    },
    [notifyLineupsChange, persistRosters, signedUpPlayers, teams]
  );

  const removePlayerFromTeam = useCallback(
    async (teamId: string, playerId: string) => {
      const next = teams.map((t) =>
        t.id === teamId
          ? { ...t, playerIds: t.playerIds.filter((id) => id !== playerId) }
          : t
      );
      setTeams(next);
      notifyLineupsChange(next, signedUpPlayers);
      await persistRosters(next);
    },
    [notifyLineupsChange, persistRosters, signedUpPlayers, teams]
  );

  const playerMap = useMemo(
    () => new Map(signedUpPlayers.map((p) => [p.id, p])),
    [signedUpPlayers]
  );

  const teamByPlayerId = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of teams) {
      for (const pid of t.playerIds) {
        map.set(pid, t.name);
      }
    }
    return map;
  }, [teams]);

  const filteredParticipants = useMemo(() => {
    const normalizedQuery = participantSearch.trim().toLowerCase();
    const base = normalizedQuery
      ? signedUpPlayers.filter(
          (p) =>
            p.name.toLowerCase().includes(normalizedQuery) ||
            (p.username ?? "").toLowerCase().includes(normalizedQuery)
        )
      : signedUpPlayers;
    return sortPlayersAlphabetically(base);
  }, [participantSearch, signedUpPlayers]);

  const activePickerTeam = useMemo(
    () => teams.find((t) => t.id === pickerTeamId) ?? null,
    [pickerTeamId, teams]
  );

  const parsedTeamCount = Number.parseInt(autoTeamCountInput, 10);
  const parsedPlayersPerTeam = Number.parseInt(autoPlayersPerTeamInput, 10);
  const isAutoSplitConfigValid =
    Number.isFinite(parsedTeamCount) &&
    parsedTeamCount >= 2 &&
    Number.isFinite(parsedPlayersPerTeam) &&
    parsedPlayersPerTeam >= 1;

  return {
    signedUpPlayers,
    teams,
    newTeamName,
    setNewTeamName,
    isNewTeamOpen,
    isSaving,
    statusMessage,
    errorMessage,
    isParticipantsModalOpen,
    setIsParticipantsModalOpen,
    participantSearch,
    setParticipantSearch,
    targetTeamForQuickAdd,
    setTargetTeamForQuickAdd,
    isAutoSplitConfigOpen,
    setIsAutoSplitConfigOpen,
    autoTeamCountInput,
    setAutoTeamCountInput,
    autoPlayersPerTeamInput,
    setAutoPlayersPerTeamInput,
    balanceVariants,
    selectedBalanceVariant,
    setSelectedBalanceVariant,
    isBalanceModalOpen,
    setIsBalanceModalOpen,
    isBalancing,
    balanceError,
    selectedIds,
    playerMap,
    teamByPlayerId,
    filteredParticipants,
    activePickerTeam,
    parsedTeamCount,
    parsedPlayersPerTeam,
    isAutoSplitConfigValid,
    persistRosters,
    openAutoSplitModal,
    runBalanceWithConfig,
    applyBalanceVariant,
    toggleNewTeamForm,
    handleAddTeam,
    handleNewTeamKeyDown,
    handleRenameTeam,
    handleRemoveTeam,
    openAddPlayersModal,
    closeAddPlayersModal,
    togglePlayerSelection,
    confirmAddPlayers,
    handleQuickAssignPlayer,
    removePlayerFromTeam,
  };
}
