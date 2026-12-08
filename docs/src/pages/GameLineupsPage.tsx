import React, { useEffect, useMemo, useState } from "react";
import { getSessionToken } from "../features/auth/session-store";
import {
  fetchMatchWorkspace,
  saveGameRosters,
} from "../features/match-tracker/match-tracker.api";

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

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

const DEFAULT_LINEUP_TEAMS: LineupTeam[] = [
  { id: "draft-team-1", name: "K1", playerIds: [] },
  { id: "draft-team-2", name: "K2", playerIds: [] },
];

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

  const [pickerTeamId, setPickerTeamId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const effectiveToken = token?.trim() || getSessionToken() || undefined;

  const authHeaders = useMemo<Record<string, string>>(() => {
    const headers: Record<string, string> = {};
    if (effectiveToken) {
      headers.Authorization = `Bearer ${effectiveToken}`;
    }
    return headers;
  }, [effectiveToken]);

  useEffect(() => {
    let cancelled = false;
    const loadSignupsAndWorkspace = async () => {
      try {
        const base = apiBaseUrl.replace(/\/+$/, "");

        const [signupsRes, rosterRes] = await Promise.all([
          fetch(`${base}/games/${gameId}/signups`, { headers: authHeaders }),
          communityId
            ? fetch(`${base}/communities/${communityId}/participants`, {
                headers: authHeaders,
              })
            : Promise.resolve(null),
        ]);

        const rosterMap = new Map<string, { name: string; username?: string | null }>();
        if (rosterRes && rosterRes.ok) {
          const rosterData = await rosterRes.json();
          const rosterRows = Array.isArray(rosterData)
            ? rosterData
            : rosterData?.items ?? rosterData?.participants ?? rosterData?.players ?? [];
          for (const item of rosterRows) {
            const row = item as Record<string, unknown>;
            const pid = String(row.player_id ?? row.id ?? "");
            if (!pid) continue;
            const name = String(
              row.player_name ?? row.name ?? row.display_name ?? row.first_name ?? ""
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

        if (signupsRes.ok && !cancelled) {
          const signupsData = await signupsRes.json();
          const signupRows = Array.isArray(signupsData)
            ? signupsData
            : signupsData?.items ?? [];
          setSignedUpPlayers(
            signupRows.map((raw: Record<string, unknown>, idx: number) => {
              const pid = String(raw.player_id ?? raw.playerId ?? raw.id ?? idx);
              const fromRoster = rosterMap.get(pid);
              const directName = String(raw.player_name ?? raw.name ?? "").trim();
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
        }

        const ws = await fetchMatchWorkspace(gameId, { apiBaseUrl: base });
        if (!cancelled && ws.teams.length > 0) {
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
  }, [apiBaseUrl, authHeaders, communityId, gameId]);

  const notifyLineupsChange = (nextTeams: LineupTeam[], roster: SignupPlayer[]) => {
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

  const persistRosters = async (nextTeams: LineupTeam[]) => {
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
        { apiBaseUrl }
      );
      const normalized: LineupTeam[] = saved.map((s) => ({
        id: s.id,
        name: s.name,
        playerIds: s.player_ids,
      }));
      setTeams(normalized);
      notifyLineupsChange(normalized, signedUpPlayers);
      setStatusMessage("Составы сохранены");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Не удалось сохранить составы"
      );
    } finally {
      setIsSaving(false);
    }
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
    const next = teams.map((t) => (t.id === teamId ? { ...t, name: nextName } : t));
    setTeams(next);
    notifyLineupsChange(next, signedUpPlayers);
  };

  const openAddPlayersModal = (team: LineupTeam) => {
    setPickerTeamId(team.id);
    setSelectedIds([...team.playerIds]);
  };

  const togglePlayerSelection = (playerId: string) => {
    setSelectedIds((prev) =>
      prev.includes(playerId) ? prev.filter((id) => id !== playerId) : [...prev, playerId]
    );
  };

  const confirmAddPlayers = async () => {
    if (!pickerTeamId) return;
    const uniqueSelected = Array.from(new Set(selectedIds));
    const next = teams.map((t) =>
      t.id === pickerTeamId ? { ...t, playerIds: uniqueSelected } : t
    );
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

  return (
    <div className="container py-3 text-light" style={{ maxWidth: 540 }}>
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

      {/* Блок команд: добавление команды, смена названия, множественный выбор игроков */}
      <div className="card bg-dark text-light border border-secondary p-3 mb-3">
        <div className="fw-semibold mb-2">Команды</div>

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
          await persistRosters(teams);
          onBack();
        }}
      >
        Вернуться к матчу
      </button>

      {/* Попап выбора сразу нескольких игроков */}
      {activePickerTeam && (
        <div
          className="modal fade show d-block bg-dark bg-opacity-75"
          role="dialog"
          aria-modal="true"
          onClick={() => setPickerTeamId(null)}
        >
          <div
            className="modal-dialog modal-dialog-centered px-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-content bg-dark text-light border border-secondary">
              <div className="modal-header border-secondary">
                <h5 className="modal-title fs-6 fw-bold mb-0">
                  Игроки для «{activePickerTeam.name}» ({selectedIds.length})
                </h5>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  aria-label="Закрыть"
                  onClick={() => setPickerTeamId(null)}
                />
              </div>

              <div className="modal-body">
                {signedUpPlayers.length === 0 ? (
                  <div className="small text-secondary mb-3">
                    Нет записавшихся игроков для выбора.
                  </div>
                ) : (
                  <div
                    className="d-grid gap-2 mb-3 overflow-auto"
                    style={{ maxHeight: 280 }}
                  >
                    {signedUpPlayers.map((player) => {
                      const checked = selectedIds.includes(player.id);
                      return (
                        <label
                          key={player.id}
                          className="d-flex align-items-center gap-2 border border-secondary rounded px-3 py-2 user-select-none"
                        >
                          <input
                            type="checkbox"
                            className="form-check-input mt-0"
                            checked={checked}
                            onChange={() => togglePlayerSelection(player.id)}
                          />
                          <div>
                            <div className="fw-semibold">{player.name}</div>
                            {player.username && (
                              <div className="small text-secondary">{player.username}</div>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}

                <div className="d-flex gap-2">
                  <button
                    type="button"
                    className="btn btn-outline-secondary text-light flex-fill py-2"
                    onClick={() => setPickerTeamId(null)}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary flex-fill py-2 fw-semibold"
                    onClick={() => void confirmAddPlayers()}
                  >
                    Сохранить ({selectedIds.length})
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};