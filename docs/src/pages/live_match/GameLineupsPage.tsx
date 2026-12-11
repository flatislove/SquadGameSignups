import React, { useEffect, useState } from "react";
import { getSessionToken } from "../../features/auth/session-store";
import {
  fetchMatchWorkspace,
  saveGameRosters,
} from "../../features/match-tracker/match-tracker.api";
import { LineupPlayerPickerModal } from "./LineupPlayerPickerModal";
import { apiRequest } from "../../shared/api/http-client";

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

interface BalanceVariant {
  teams: string[][];
  team_ratings: number[];
  rating_spread: number;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

const DEFAULT_LINEUP_TEAMS: LineupTeam[] = [
  { id: "draft-team-1", name: "K1", playerIds: [] },
  { id: "draft-team-2", name: "K2", playerIds: [] },
];

function extractRows(raw: unknown, keys: string[]): Record<string, unknown>[] {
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

function buildFallbackBalanceVariants(
  playerIds: string[],
  teamCount: number
): BalanceVariant[] {
  if (playerIds.length === 0 || teamCount < 2) return [];

  const variants: BalanceVariant[] = [];
  const seenSignatures = new Set<string>();

  for (let shift = 0; shift < playerIds.length && variants.length < 5; shift++) {
    const rotated = [
      ...playerIds.slice(shift),
      ...playerIds.slice(0, shift),
    ];
    const buckets: string[][] = Array.from({ length: teamCount }, () => []);
    rotated.forEach((pid, index) => {
      buckets[index % teamCount].push(pid);
    });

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

  const [balanceVariants, setBalanceVariants] = useState<BalanceVariant[]>([]);
  const [selectedBalanceVariant, setSelectedBalanceVariant] = useState<number>(0);
  const [isBalanceModalOpen, setIsBalanceModalOpen] = useState<boolean>(false);
  const [isBalancing, setIsBalancing] = useState<boolean>(false);
  const [balanceError, setBalanceError] = useState<string | null>(null);

  const [pickerTeamId, setPickerTeamId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const effectiveToken = token?.trim() || getSessionToken() || undefined;

  useEffect(() => {
    if (!isBalanceModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsBalanceModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isBalanceModalOpen]);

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
  const activePickerTeam = teams.find((t) => t.id === pickerTeamId) ?? null;
  const colClass = teams.length === 2 ? "col-6" : "col-12 col-sm-6";

  return (
    <div data-bs-theme="dark" className="container py-3 text-light">
      <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
        <button
          type="button"
          className="btn btn-outline-secondary btn-sm text-light"
          onClick={onBack}
        >
          ← К матчу
        </button>
        <span className="badge text-bg-secondary">{communityId.slice(0, 8)}</span>
      </div>

      <h1 className="h5 fw-bold mb-3">Составы</h1>

      {statusMessage && (
        <div className="alert alert-success py-2 small mb-3">{statusMessage}</div>
      )}
      {errorMessage && (
        <div className="alert alert-danger py-2 small mb-3">{errorMessage}</div>
      )}

      {/* Список записавшихся на игру */}
      <div className="card bg-dark text-light border border-secondary p-3 mb-3">
        <div className="fw-semibold mb-2">
          Записавшиеся на игру ({signedUpPlayers.length})
        </div>
        {signedUpPlayers.length === 0 ? (
          <div className="small text-secondary">Список записавшихся пуст</div>
        ) : (
          <div className="d-grid gap-2">
            {signedUpPlayers.map((player) => (
              <div
                key={player.id}
                className="border border-secondary rounded px-3 py-2 d-flex justify-content-between align-items-center"
              >
                <div>
                  <div className="fw-semibold">{player.name}</div>
                  {player.username && (
                    <div className="small text-secondary">{player.username}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Блок команд: автоделение, добавление команды, смена названия, выбор игроков */}
      <div className="card bg-dark text-light border border-secondary p-3 mb-3">
        <div className="d-flex justify-content-between align-items-center gap-2 mb-2">
          <div className="fw-semibold">Команды</div>
          <button
            type="button"
            className="btn btn-sm btn-info fw-semibold"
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
            className="btn btn-outline-info fw-semibold"
            onClick={handleAddTeam}
          >
            + Команда
          </button>
        </div>

        <div className="d-grid gap-3">
          {teams.map((team) => (
            <div key={team.id} className="border border-secondary rounded p-3">
              <div className="d-flex gap-2 mb-2">
                <input
                  type="text"
                  aria-label="Название команды"
                  className="form-control form-control-sm bg-dark text-light border-secondary fw-semibold"
                  value={team.name}
                  onChange={(e) => handleRenameTeam(team.id, e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-primary text-nowrap"
                  onClick={() => openAddPlayersModal(team)}
                >
                  Добавить игроков
                </button>
              </div>

              {team.playerIds.length === 0 ? (
                <div className="small text-secondary">Игроки не выбраны</div>
              ) : (
                <div className="d-grid gap-1">
                  {team.playerIds.map((pid) => {
                    const p = playerMap.get(pid);
                    return (
                      <div
                        key={pid}
                        className="d-flex justify-content-between align-items-center border border-secondary rounded px-2 py-1 small"
                      >
                        <span>{p ? p.name : pid}</span>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger py-0 px-2"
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
          className="btn btn-outline-info w-100 py-2 fw-semibold mt-3"
          disabled={isSaving}
          onClick={() => void persistRosters(teams)}
        >
          {isSaving ? "Сохранение составов..." : "Сохранить составы в БД"}
        </button>
      </div>

      <button
        type="button"
        className="btn btn-success w-100 py-2 fw-semibold"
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

      {/* Попап с вариантами автоделения по TrueSkill */}
      {isBalanceModalOpen && balanceVariants.length > 0 && (
        <>
          <div className="modal-backdrop show" />
          <div
            className="modal show d-block"
            tabIndex={-1}
            role="dialog"
            onClick={() => setIsBalanceModalOpen(false)}
          >
            <div
              className="modal-dialog modal-dialog-centered modal-lg"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-content bg-dark text-light border-secondary">
                <div className="modal-header border-secondary">
                  <h5 className="modal-title">Варианты составов</h5>
                  <button
                    type="button"
                    className="btn-close btn-close-white"
                    aria-label="Закрыть"
                    onClick={() => setIsBalanceModalOpen(false)}
                  />
                </div>
                <div className="modal-body">
                  {balanceVariants.map((variant, idx) => {
                    const isSelected = selectedBalanceVariant === idx;
                    return (
                      <div
                        key={idx}
                        role="button"
                        tabIndex={0}
                        className={`p-3 mb-3 rounded border ${
                          isSelected
                            ? "border-info bg-body-tertiary"
                            : "border-secondary"
                        }`}
                        onClick={() => void applyBalanceVariant(idx)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            void applyBalanceVariant(idx);
                          }
                        }}
                      >
                        <div className="d-flex justify-content-between align-items-center mb-2">
                          <span className="fw-semibold">Вариант {idx + 1}</span>
                          <span className="badge text-bg-info text-dark">
                            Разброс: {variant.rating_spread.toFixed(1)}
                          </span>
                        </div>
                        <div className="row">
                          {variant.teams.map((group, tIdx) => {
                            const teamLabel =
                              teams[tIdx]?.name?.trim() ||
                              `Команда ${tIdx + 1}`;
                            const ratingLabel =
                              variant.team_ratings[tIdx] !== undefined
                                ? ` · ${variant.team_ratings[tIdx].toFixed(1)}`
                                : "";
                            return (
                              <div key={tIdx} className={`${colClass} mb-2`}>
                                <div className="small text-secondary mb-1">
                                  {teamLabel}
                                  {ratingLabel}
                                </div>
                                <div className="d-flex flex-wrap gap-1">
                                  {group.map((pid) => {
                                    const p = playerMap.get(pid);
                                    return (
                                      <span
                                        key={pid}
                                        className="badge bg-secondary"
                                      >
                                        {p ? p.name : pid}
                                      </span>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="modal-footer border-secondary">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() =>
                      void applyBalanceVariant(selectedBalanceVariant)
                    }
                    disabled={isBalancing || isSaving}
                  >
                    Применить выбранный вариант
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setIsBalanceModalOpen(false)}
                    disabled={isBalancing || isSaving}
                  >
                    Отмена
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
