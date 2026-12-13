import React, { useEffect, useMemo, useState } from "react";
import { getSessionToken } from "../../features/auth/session-store";
import {
  fetchMatchWorkspace,
  saveGameRosters,
} from "../../features/match-tracker/match-tracker.api";
import { apiRequest } from "../../shared/api/http-client";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../live_match/matchPage.types";
import { LineupPlayerPickerModal } from "../live_match/LineupPlayerPickerModal";
import { LineupParticipantsModal } from "./LineupParticipantsModal";
import { LineupBalanceModal } from "./LineupBalanceModal";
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

export type {
  LineupTeam,
  MatchLineupPlayer,
  MatchLineupTeam,
  SignupPlayer,
} from "./lineups.utils";

export interface GameLineupsPageProps {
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
  onBack: () => void;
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

export const GameLineupsPage: React.FC<GameLineupsPageProps> = ({
  gameId,
  communityId,
  apiBaseUrl = "",
  token,
  initialTeams,
  onLineupsChange,
  onBack,
}) => {
  const [signedUpPlayers, setSignedUpPlayers] = useState<SignupPlayer[]>([]);
  const [teams, setTeams] = useState<LineupTeam[]>(() =>
    initialTeams && initialTeams.length > 0 ? initialTeams : DEFAULT_LINEUP_TEAMS
  );
  const [newTeamName, setNewTeamName] = useState<string>("");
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
    ensureRussoOneFontLoaded();
  }, []);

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

  const notifyLineupsChange = (
    nextTeams: LineupTeam[],
    roster: SignupPlayer[]
  ) => {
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
  };

  const persistRosters = async (nextTeams: LineupTeam[]): Promise<boolean> => {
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
  };

  const openAutoSplitModal = () => {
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
  };

  const runBalanceWithConfig = async (
    targetTeamCount: number,
    playersPerTeam: number
  ) => {
    if (signedUpPlayers.length < 2 || targetTeamCount < 2 || playersPerTeam < 1) {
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
  };

  const applyBalanceVariant = async (variantIndex: number) => {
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
  };

  const handleAddTeam = () => {
    const trimmed = newTeamName.trim() || `Команда ${teams.length + 1}`;
    const created: LineupTeam = {
      id: `draft-${crypto.randomUUID()}`,
      name: trimmed,
      playerIds: [],
    };
    const next = [...teams, created];
    setTeams(next);
    setNewTeamName("");
    notifyLineupsChange(next, signedUpPlayers);
  };

  const handleRenameTeam = (teamId: string, nextName: string) => {
    const next = teams.map((t) =>
      t.id === teamId ? { ...t, name: nextName } : t
    );
    setTeams(next);
    notifyLineupsChange(next, signedUpPlayers);
  };

  const openAddPlayersModal = (team: LineupTeam) => {
    setPickerTeamId(team.id);
    setSelectedIds([...team.playerIds]);
  };

  const togglePlayerSelection = (playerId: string) => {
    setSelectedIds((prev) =>
      prev.includes(playerId)
        ? prev.filter((id) => id !== playerId)
        : [...prev, playerId]
    );
  };

  const confirmAddPlayers = async () => {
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
  };

  const handleQuickAssignPlayer = async (playerId: string, teamId: string) => {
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
  };

  const removePlayerFromTeam = async (teamId: string, playerId: string) => {
    const next = teams.map((t) =>
      t.id === teamId
        ? { ...t, playerIds: t.playerIds.filter((id) => id !== playerId) }
        : t
    );
    setTeams(next);
    notifyLineupsChange(next, signedUpPlayers);
    await persistRosters(next);
  };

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

  const activePickerTeam = teams.find((t) => t.id === pickerTeamId) ?? null;

  const parsedTeamCount = Number.parseInt(autoTeamCountInput, 10);
  const parsedPlayersPerTeam = Number.parseInt(autoPlayersPerTeamInput, 10);
  const isAutoSplitConfigValid =
    Number.isFinite(parsedTeamCount) &&
    parsedTeamCount >= 2 &&
    Number.isFinite(parsedPlayersPerTeam) &&
    parsedPlayersPerTeam >= 1;

  return (
    <div
      data-bs-theme="dark"
      className="container py-3 bg-body-tertiary border border-secondary-subtle text-light rounded-3"
    >
      <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
        <button
          type="button"
          className="btn btn-sm text-uppercase fw-normal"
          style={PRIMARY_BTN_STYLE}
          onClick={onBack}
        >
          ← К матчу
        </button>
        <span
          className="badge border text-uppercase"
          style={{
            ...RUSSO_ONE_STYLE,
            backgroundColor: ACCENT_COLOR,
            borderColor: DARK_INK_COLOR,
            color: DARK_INK_COLOR,
          }}
        >
          {signedUpPlayers.length} чел. · {teams.length} ком.
        </span>
      </div>

      <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
        <h1 className="h5 text-uppercase mb-0" style={RUSSO_ONE_STYLE}>
          Составы
        </h1>
        <button
          type="button"
          className="btn btn-sm text-uppercase"
          style={PRIMARY_BTN_STYLE}
          onClick={() => setIsParticipantsModalOpen(true)}
        >
          Участники ({signedUpPlayers.length})
        </button>
      </div>

      {statusMessage && (
        <div className="alert alert-success py-2 small mb-3">{statusMessage}</div>
      )}
      {errorMessage && (
        <div className="alert alert-danger py-2 small mb-3">{errorMessage}</div>
      )}

      <div className="card bg-dark text-light border border-secondary p-3 mb-3 rounded-3">
        <div className="d-flex justify-content-between align-items-center gap-2 mb-2">
          <div className="text-uppercase" style={RUSSO_ONE_STYLE}>
            Команды
          </div>
          <button
            type="button"
            className="btn btn-sm text-uppercase"
            style={PRIMARY_BTN_STYLE}
            onClick={openAutoSplitModal}
            disabled={isBalancing || isSaving || signedUpPlayers.length < 2}
          >
            {isBalancing ? "Подбор..." : "Автоделение составов"}
          </button>
        </div>

        {balanceError && (
          <div className="alert alert-danger py-1 px-2 small mb-2">
            {balanceError}
          </div>
        )}

        <div className="input-group mb-3">
          <input
            type="text"
            className="form-control bg-dark text-light border-secondary"
            placeholder="Название новой команды"
            value={newTeamName}
            onChange={(e) => setNewTeamName(e.target.value)}
          />
          <button
            type="button"
            className="btn text-uppercase"
            style={PRIMARY_BTN_STYLE}
            onClick={handleAddTeam}
          >
            + Команда
          </button>
        </div>

        <div className="d-grid gap-3">
          {teams.map((team) => {
            const sortedTeamPlayerIds = [...team.playerIds].sort((a, b) => {
              const nameA = playerMap.get(a)?.name ?? a;
              const nameB = playerMap.get(b)?.name ?? b;
              return nameA.localeCompare(nameB, "ru", { sensitivity: "base" });
            });

            return (
              <div
                key={team.id}
                className="bg-body-tertiary border border-secondary-subtle rounded-3 p-3"
              >
                <div className="d-flex gap-2 mb-2">
                  <input
                    type="text"
                    aria-label="Название команды"
                    className="form-control form-control-sm bg-dark text-light border-secondary"
                    style={RUSSO_ONE_STYLE}
                    value={team.name}
                    onChange={(e) => handleRenameTeam(team.id, e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-sm text-nowrap text-uppercase"
                    style={PRIMARY_BTN_STYLE}
                    onClick={() => openAddPlayersModal(team)}
                  >
                    Добавить игроков
                  </button>
                </div>

                {sortedTeamPlayerIds.length === 0 ? (
                  <div className="small text-body-secondary">
                    Игроки не выбраны
                  </div>
                ) : (
                  <div className="d-grid gap-1">
                    {sortedTeamPlayerIds.map((pid) => {
                      const p = playerMap.get(pid);
                      return (
                        <div
                          key={pid}
                          className="d-flex justify-content-between align-items-center bg-dark border border-secondary rounded px-2 py-1 small"
                        >
                          <span>{p ? p.name : pid}</span>
                          <button
                            type="button"
                            className="btn btn-sm py-0 px-2"
                            style={PRIMARY_BTN_STYLE}
                            onClick={() =>
                              void removePlayerFromTeam(team.id, pid)
                            }
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <button
          type="button"
          className="btn w-100 py-2 text-uppercase mt-3"
          style={PRIMARY_BTN_STYLE}
          disabled={isSaving}
          onClick={() => void persistRosters(teams)}
        >
          {isSaving ? "Сохранение составов..." : "Сохранить составы в БД"}
        </button>
      </div>

      <button
        type="button"
        className="btn w-100 py-2 text-uppercase"
        style={PRIMARY_BTN_STYLE}
        disabled={isSaving}
        onClick={async () => {
          const ok = await persistRosters(teams);
          if (ok) {
            onBack();
          }
        }}
      >
        Вернуться к матчу
      </button>

      {isAutoSplitConfigOpen && (
        <div
          className="modal d-block"
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          style={{ backgroundColor: "rgba(0, 0, 0, 0.72)" }}
          onClick={() => setIsAutoSplitConfigOpen(false)}
        >
          <div
            className="modal-dialog modal-dialog-centered"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-content bg-dark text-light border border-secondary">
              <div className="modal-header border-secondary">
                <h5 className="modal-title text-uppercase" style={RUSSO_ONE_STYLE}>
                  Параметры автоделения
                </h5>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  aria-label="Закрыть"
                  onClick={() => setIsAutoSplitConfigOpen(false)}
                />
              </div>
              <div className="modal-body d-grid gap-3">
                <div>
                  <label
                    htmlFor="auto-split-team-count"
                    className="form-label small text-body-secondary"
                  >
                    Количество команд
                  </label>
                  <input
                    id="auto-split-team-count"
                    type="number"
                    min={2}
                    max={20}
                    className="form-control bg-body-tertiary text-light border-secondary"
                    value={autoTeamCountInput}
                    onChange={(e) => setAutoTeamCountInput(e.target.value)}
                  />
                </div>
                <div>
                  <label
                    htmlFor="auto-split-players-per-team"
                    className="form-label small text-body-secondary"
                  >
                    Количество игроков в одной команде
                  </label>
                  <input
                    id="auto-split-players-per-team"
                    type="number"
                    min={1}
                    max={30}
                    className="form-control bg-body-tertiary text-light border-secondary"
                    value={autoPlayersPerTeamInput}
                    onChange={(e) => setAutoPlayersPerTeamInput(e.target.value)}
                  />
                </div>
                <div className="small text-body-secondary">
                  Доступно игроков (без резерва): {signedUpPlayers.length}
                </div>
              </div>
              <div className="modal-footer border-secondary">
                <button
                  type="button"
                  className="btn btn-outline-secondary text-uppercase"
                  onClick={() => setIsAutoSplitConfigOpen(false)}
                >
                  Отмена
                </button>
                <button
                  type="button"
                  className="btn text-uppercase"
                  style={PRIMARY_BTN_STYLE}
                  disabled={!isAutoSplitConfigValid || isBalancing}
                  onClick={() =>
                    void runBalanceWithConfig(
                      parsedTeamCount,
                      parsedPlayersPerTeam
                    )
                  }
                >
                  {isBalancing ? "Подбор..." : "Подобрать составы"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isParticipantsModalOpen && (
        <LineupParticipantsModal
          participants={filteredParticipants}
          teams={teams}
          teamByPlayerId={teamByPlayerId}
          searchQuery={participantSearch}
          targetTeamId={targetTeamForQuickAdd}
          isSaving={isSaving}
          onSearchChange={setParticipantSearch}
          onTargetTeamChange={setTargetTeamForQuickAdd}
          onQuickAssign={(playerId, teamId) =>
            void handleQuickAssignPlayer(playerId, teamId)
          }
          onClose={() => setIsParticipantsModalOpen(false)}
        />
      )}

      {activePickerTeam && (
        <LineupPlayerPickerModal
          team={activePickerTeam}
          signedUpPlayers={signedUpPlayers}
          selectedIds={selectedIds}
          onTogglePlayer={togglePlayerSelection}
          onClose={() => setPickerTeamId(null)}
          onConfirm={() => void confirmAddPlayers()}
        />
      )}

      {isBalanceModalOpen && balanceVariants.length > 0 && (
        <LineupBalanceModal
          variants={balanceVariants}
          selectedVariantIndex={selectedBalanceVariant}
          teams={teams}
          playerMap={playerMap}
          isBusy={isBalancing || isSaving}
          onSelectVariant={setSelectedBalanceVariant}
          onApplyVariant={(idx) => void applyBalanceVariant(idx)}
          onClose={() => setIsBalanceModalOpen(false)}
        />
      )}
    </div>
  );
};
