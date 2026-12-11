import React, { useEffect, useState } from "react";
import { getSessionToken } from "../../features/auth/session-store";
import {
  fetchMatchWorkspace,
  saveGameRosters,
} from "../../features/match-tracker/match-tracker.api";
import { apiRequest } from "../../shared/api/http-client";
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

const ACCENT_COLOR = "#d98a00";
const DARK_INK_COLOR = "#1e2024";
const RUSSO_ONE_STYLE: React.CSSProperties = {
  fontFamily: '"Russo One", sans-serif',
  fontWeight: 400,
};

const PRIMARY_BTN_STYLE: React.CSSProperties = {
  ...RUSSO_ONE_STYLE,
  backgroundColor: ACCENT_COLOR,
  borderColor: ACCENT_COLOR,
  color: DARK_INK_COLOR,
};

function ensureRussoOneFontLoaded(): void {
  if (typeof document === "undefined") {
    return;
  }
  const linkId = "google-font-russo-one";
  if (document.getElementById(linkId)) {
    return;
  }
  const link = document.createElement("link");
  link.id = linkId;
  link.rel = "stylesheet";
  link.href =
    "https://fonts.googleapis.com/css2?family=Russo+One&subset=cyrillic&display=swap";
  document.head.appendChild(link);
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
    if (!isBalanceModalOpen && !isParticipantsModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsBalanceModalOpen(false);
        setIsParticipantsModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isBalanceModalOpen, isParticipantsModalOpen]);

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
            if (!s.player_id) continue;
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
          setSignedUpPlayers(
            signupRows.map((raw, idx) => {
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
            })
          );
        } else if (ws && (ws.signups ?? []).length > 0) {
          setSignedUpPlayers(
            ws.signups.map((s) => ({
              id: s.player_id,
              name: s.name,
              username: s.telegram_username ?? null,
            }))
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

  const handleBalanceTeams = async () => {
    if (signedUpPlayers.length < 2 || teams.length < 2) {
      setBalanceError("Нужно минимум 2 записавшихся игрока и 2 команды");
      return;
    }

    setIsBalancing(true);
    setBalanceError(null);
    try {
      const res = await apiRequest<{ variants?: BalanceVariant[] }>(
        `/games/${gameId}/lineups/balance`,
        {
          method: "POST",
          apiBaseUrl,
          token: effectiveToken,
          body: {
            player_ids: signedUpPlayers.map((p) => p.id),
            team_count: teams.length,
            max_variants: 5,
          },
        }
      );

      const candidates =
        Array.isArray(res?.variants) && res.variants.length > 0
          ? res.variants.slice(0, 5)
          : buildFallbackBalanceVariants(
              signedUpPlayers.map((p) => p.id),
              teams.length
            );

      if (candidates.length === 0) {
        setBalanceError("Не удалось сформировать варианты деления");
        return;
      }

      setBalanceVariants(candidates);
      setSelectedBalanceVariant(0);
      setIsBalanceModalOpen(true);
    } catch {
      const fallback = buildFallbackBalanceVariants(
        signedUpPlayers.map((p) => p.id),
        teams.length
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

  const playerMap = new Map(signedUpPlayers.map((p) => [p.id, p]));
  const teamByPlayerId = new Map<string, string>();
  for (const t of teams) {
    for (const pid of t.playerIds) {
      teamByPlayerId.set(pid, t.name);
    }
  }

  const normalizedQuery = participantSearch.trim().toLowerCase();
  const filteredParticipants = normalizedQuery
    ? signedUpPlayers.filter(
        (p) =>
          p.name.toLowerCase().includes(normalizedQuery) ||
          (p.username ?? "").toLowerCase().includes(normalizedQuery)
      )
    : signedUpPlayers;

  const activePickerTeam = teams.find((t) => t.id === pickerTeamId) ?? null;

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
            onClick={() => void handleBalanceTeams()}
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
          {teams.map((team) => (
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

              {team.playerIds.length === 0 ? (
                <div className="small text-body-secondary">Игроки не выбраны</div>
              ) : (
                <div className="d-grid gap-1">
                  {team.playerIds.map((pid) => {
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
                          onClick={() => void removePlayerFromTeam(team.id, pid)}
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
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
